// Krok 8.5: embeddingy úseků a nahrání indexu do D1 a Vectorize (npm run index:nahrat). Od 26. 12. 2026 nic nemaže
// předem: každý dokument se vymění najednou a stránka Ucha má po celou dobu úplný index. Zapíše i výchozí stav pro
// hlídání webu v Cloudflare. Vektory se ukládají i do složky dat, takže se znovu platí jen za změněné úseky.
import { createHash } from 'node:crypto';
import path from 'node:path';
import { MODEL_VEKTORU, vytvorCloudflareAi } from '../../src/lib/ai/cloudflare';
import { vytvorIndexCloudflare } from '../../src/lib/odpovedi/cloudflare';
import type { Usek, ZdrojovyDokument } from '../../src/lib/odpovedi/typy';
import { pripojitCloudflare } from './cloudflare';
import { SLOZKA_DAT } from './slozka';
import { nacistJson, souborStavu, ulozitJson, type StavStazeni, type ZaznamSeznamu } from './spolecne';
import { sestavitZaklad, ulozitZaklad } from './zaklad';

const DAVKA_EMBEDDINGU = 50;
const STRANKA_D1 = 1000;

const dokumenty = await nacistJson<ZdrojovyDokument[]>(path.join(SLOZKA_DAT, 'dokumenty.json'), []);
const useky = await nacistJson<Usek[]>(path.join(SLOZKA_DAT, 'useky.json'), []);
const stav = await nacistJson<StavStazeni>(souborStavu(), { html: {}, pdf: {}, karty: null });
const seznam = await nacistJson<ZaznamSeznamu[]>(path.join(SLOZKA_DAT, 'seznam.json'), []);
const { duplicity } = await nacistJson<{ duplicity: { url: string; stejnyJako: string }[] }>(path.join(SLOZKA_DAT, 'zprava.json'), { duplicity: [] });
if (!useky.length) throw new Error(`V ${SLOZKA_DAT} chybí useky.json. Nejdřív spusťte npm run index:zpracovat.`);

// Text pro embedding je hlavička a text úseku, stejně jako vidí úsek model odpovědi.
const vstup = (u: Usek) => `${u.hlavicka}\n${u.text}`;
const klic = (u: Usek) => createHash('sha256').update(`${MODEL_VEKTORU}\n${vstup(u)}`).digest('hex');

const souborVektoru = path.join(SLOZKA_DAT, 'vektory.json');
const ulozene = await nacistJson<Record<string, string>>(souborVektoru, {});
const naVektor = (b64: string) => {
  const bajty = Buffer.from(b64, 'base64');
  return Array.from(new Float32Array(bajty.buffer.slice(bajty.byteOffset, bajty.byteOffset + bajty.byteLength)));
};
const naBase64 = (vektor: number[]) => Buffer.from(new Float32Array(vektor).buffer).toString('base64');

const { env, ukoncit } = await pripojitCloudflare();
try {
  // Hlídání v Cloudflare mohlo mezitím najít něco novějšího. Starší data z počítače ho nesmějí přepsat.
  const { results: [beh] } = await env.DB.prepare(`SELECT max(zacatek) AS zacatek FROM beh_hlidace`).all<{ zacatek: string | null }>();
  if (beh?.zacatek && !process.argv.includes('--obnovit')) {
    throw new Error('Databázi už aktualizuje hlídání webu v Cloudflare. Texty ze skenů a Wordu předává npm run index:predat. Úplnou obnovu z počítače spustí přepínač --obnovit.');
  }
  if (beh?.zacatek && beh.zacatek > (stav.posledniBeh ?? '')) {
    throw new Error(`Hlídání webu běželo ${beh.zacatek}, data v počítači jsou starší. Spusťte znovu index:stahnout, index:word, index:ocr a index:zpracovat.`);
  }
  // Co čeká na rozhodnutí správce, se nezveřejní ani odsud.
  const { results: zadrzene } = await env.DB.prepare(`SELECT url FROM sledovany_zdroj WHERE stav = 'zadrzeno'`).all<{ url: string }>();
  const jeZadrzeno = new Set(zadrzene.map((z) => z.url));

  const ai = vytvorCloudflareAi(env.AI);
  const chybi = useky.filter((u) => !ulozene[klic(u)]);
  console.log(`Úseků ${useky.length}, embeddingů k výpočtu ${chybi.length}.`);
  for (let i = 0; i < chybi.length; i += DAVKA_EMBEDDINGU) {
    const davka = chybi.slice(i, i + DAVKA_EMBEDDINGU);
    const vektory = await ai.vektory(davka.map(vstup));
    davka.forEach((u, j) => { ulozene[klic(u)] = naBase64(vektory[j]); });
    if ((i / DAVKA_EMBEDDINGU) % 10 === 9) {
      await ulozitJson(souborVektoru, ulozene);
      console.log(`  embeddingy ${Math.min(i + DAVKA_EMBEDDINGU, chybi.length)}/${chybi.length}`);
    }
  }
  if (chybi.length) await ulozitJson(souborVektoru, ulozene);

  const index = vytvorIndexCloudflare(env.DB, env.VECTORIZE);
  // Otisk dokumentu a hlaviček stačí k poznání změny. Bez něj by se každý dokument četl zvlášť přes síť.
  const podpis = (d: ZdrojovyDokument, hlavicky: string[]) =>
    JSON.stringify([d.url, d.nazev, d.web, d.typ, d.zverejneno, d.zmeneno, d.mesicNahrani, d.otisk, d.nadrazenyUrl, hlavicky]);
  const { results: vDb } = await env.DB
    .prepare(`SELECT id, url, nazev, web, typ, zverejneno, zmeneno, mesic_nahrani AS mesicNahrani, otisk, stazeno, nadrazeny_url AS nadrazenyUrl FROM zdrojovy_dokument`)
    .all<ZdrojovyDokument>();
  const hlavickyDb = new Map<string, string[]>();
  for (let od = 0; ; od += STRANKA_D1) {
    const { results } = await env.DB.prepare('SELECT dokument_id, hlavicka FROM usek ORDER BY dokument_id, poradi LIMIT ?1 OFFSET ?2').bind(STRANKA_D1, od).all<{ dokument_id: string; hlavicka: string }>();
    for (const r of results) hlavickyDb.set(r.dokument_id, [...(hlavickyDb.get(r.dokument_id) ?? []), r.hlavicka]);
    if (results.length < STRANKA_D1) break;
  }
  const podpisyDb = new Map(vDb.map((d) => [d.id, podpis(d, hlavickyDb.get(d.id) ?? [])]));
  const usekyDokumentu = Map.groupBy(useky, (u) => u.dokumentId);

  let vymeneno = 0;
  let vektoru = 0;
  for (const dokument of dokumenty) {
    if (jeZadrzeno.has(dokument.url)) continue;
    const jeho = usekyDokumentu.get(dokument.id) ?? [];
    if (podpisyDb.get(dokument.id) === podpis(dokument, jeho.map((u) => u.hlavicka))) continue;
    vektoru += await index.vymenitDokument(dokument, jeho, async (zmenene) => zmenene.map((u) => naVektor(ulozene[klic(u)]))) ?? 0;
    vymeneno += 1;
  }
  const platne = new Set(dokumenty.map((d) => d.id));
  const zanikle = vDb.filter((d) => !platne.has(d.id));
  for (const d of zanikle) await index.smazatDokument(d.id);
  const smazanoVektoru = await index.uklidit();
  console.log(`Vyměněno ${vymeneno} dokumentů (${vektoru} vektorů), smazáno ${zanikle.length} dokumentů a ${smazanoVektoru} vektorů.`);

  const zaklad = await sestavitZaklad({ slozka: SLOZKA_DAT, stav, seznam, dokumenty, useky, duplicity });
  await ulozitZaklad(env.DB, zaklad, new Date().toISOString());
  console.log(`Výchozí stav hlídání: ${zaklad.zdroje.length} zdrojů, ${zaklad.texty.length} textů z počítače, ${zaklad.feed.length} položek feedu, z toho zadržených ${zaklad.feed.filter((f) => f.stav === 'zadrzeno').length}.`);

  const pocty = await index.spocitat();
  console.log(`Kontrola: D1 ${pocty.dokumentu} dokumentů a ${pocty.useku} úseků, Vectorize ${pocty.vektoru ?? 'neznámo'} vektorů (počet se ve Vectorize aktualizuje se zpožděním).`);
  await ulozitJson(path.join(SLOZKA_DAT, 'nahrani.json'), { nahrano: new Date().toISOString(), ...pocty, ocekavano: { dokumentu: dokumenty.length, useku: useky.length } });
} finally {
  await ukoncit();
}
