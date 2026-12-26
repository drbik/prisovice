// Krok 8.4: z uložených HTML, PDF a dokumentů Word a ODT vytáhne text, rozdělí ho na úseky a sestaví
// Zdrojové dokumenty (npm run index:zpracovat). Čte jen složku dat ze stahování, nic nestahuje.
// Text z Wordu a z OCR připraví předem npm run index:word a npm run index:ocr (rozšíření z 10. 11. 2026).
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { TypDokumentu, Usek, ZdrojovyDokument } from '../../src/lib/odpovedi/typy';
import { precistKarty } from './karty';
import { WEB_NEZAVISLYCH, WEB_OBCE } from './nastaveni';
import { SLOZKA_DAT } from './slozka';
import { textPdf } from './pdf';
import { precistPodklad, precistTlampac } from './nezavisli';
import {
  formatPrilohy,
  nacistJson,
  souborOcr,
  souborOcrObrazku,
  souborStavu,
  souborTextuWordu,
  ulozitJson,
  type StavStazeni,
  type ZaznamSeznamu,
} from './spolecne';
import {
  cistObrazky,
  datumClanku,
  dokumentClanku,
  dokumentKarty,
  dokumentPdf,
  dokumentPodkladu,
  dokumentTlampace,
  dokumentUvodu,
  dokumentWordu,
  podkladPrilohy,
  sestavitDokument,
  textObrazku,
  vybratRodice,
  type NovyDokument,
  type RodicPrilohy,
} from './sestaveni';
import { castiUvodu, precistUvod, type PolozkaTextuUvodu, type PolozkaUvodu } from './uvod';
import { rozebratClanek, type Clanek, type ZaznamRest } from './wordpress';

const stav = await nacistJson<StavStazeni>(souborStavu(), { html: {}, pdf: {}, karty: null });
const seznam = await nacistJson<ZaznamSeznamu[]>(path.join(SLOZKA_DAT, 'seznam.json'), []);
const rest = await nacistJson<Record<string, ZaznamRest>>(path.join(SLOZKA_DAT, 'rest.json'), {});
if (!seznam.length) throw new Error(`V ${SLOZKA_DAT} chybí seznam.json. Nejdřív spusťte npm run index:stahnout.`);

const dokumenty: ZdrojovyDokument[] = [];
const useky: Usek[] = [];
const zprava = {
  vytvoreno: new Date().toISOString(),
  obalky: 0,
  bezTextu: [] as string[],
  skeny: [] as { url: string; nazev: string; stran: number }[],
  castecneSkeny: [] as { url: string; nazev: string; stranBezTextu: number[] }[],
  duplicity: [] as { url: string; stejnyJako: string }[],
  chyby: [] as { url: string; hlaska: string }[],
  // Rozšíření z 10. 11. 2026: dokumenty Word a ODT a strany PDF, jejichž text dodalo OCR.
  word: [] as { url: string; nazev: string; znaku: number }[],
  ocr: [] as { url: string; nazev: string; strany: number[] }[],
  ocrNecitelne: [] as { url: string; strana: number }[],
  // Rozšíření z 13. 11. 2026: aktuality a položky desky, jejichž text dodalo OCR obrázku (pozvánky, plakáty).
  obrazky: [] as { url: string; nazev: string; obrazku: number }[],
  // Příspěvky Tlampače a soubory podkladů webu Nezávislých.
  nezavisli: [] as { url: string; nazev: string; znaku: number }[],
  // Hlavní stránka obce (15. 11. 2026): pozvánky a oznámení, které se nepodařilo spojit s aktualitou v indexu.
  uvod: { pozvanek: 0, oznameni: 0, bezClanku: [] as string[] },
};
const otisky = new Map<string, string>();
const nacistText = async (soubor: string) => (existsSync(path.join(SLOZKA_DAT, soubor)) ? fs.readFile(path.join(SLOZKA_DAT, soubor), 'utf8') : null);
const jeStazeno = (z: ZaznamSeznamu) => z.stav === 'stazeno' || z.stav === 'beze-zmeny';

function pridat(novy: NovyDokument) {
  const hotovy = sestavitDokument(novy);
  const { url, otisk } = hotovy.dokument;
  const stejny = otisky.get(otisk);
  if (stejny) {
    zprava.duplicity.push({ url, stejnyJako: stejny });
    return;
  }
  otisky.set(otisk, url);
  dokumenty.push(hotovy.dokument);
  useky.push(...hotovy.useky);
}

// 1. Stránky, aktuality a úřední deska. Zároveň se sbírají stránky, které odkazují na přílohy.
const rodice = new Map<string, RodicPrilohy[]>();
const clanky = new Map<string, PolozkaTextuUvodu>();

for (const zaznam of seznam) {
  if (zaznam.typ === 'pdf' || zaznam.typ === 'karty' || zaznam.typ === 'nezavisli' || zaznam.typ === 'obrazek' || zaznam.typ === 'uvod' || !jeStazeno(zaznam)) continue;
  const ulozeny = stav.html[zaznam.url];
  const clanek: Clanek | null = rozebratClanek(await fs.readFile(path.join(SLOZKA_DAT, ulozeny.soubor), 'utf8'), zaznam.url);
  if (!clanek) continue;
  const pdf = clanek.dokumenty.filter((d) => formatPrilohy(d.url));
  for (const odkaz of pdf) {
    const seznamRodicu = rodice.get(odkaz.url) ?? [];
    seznamRodicu.push({ url: zaznam.url, typ: zaznam.typ, nazev: clanek.nazev, datum: zaznam.datum ?? null, pocetPriloh: pdf.length, textOdkazu: odkaz.text });
    rodice.set(odkaz.url, seznamRodicu);
  }
  const zObrazku: string[] = [];
  if (cistObrazky(clanek, zaznam.typ, zaznam.url)) {
    for (const obrazek of clanek.obrazky) {
      const text = textObrazku(await nacistText(souborOcrObrazku(obrazek)));
      if (text) zObrazku.push(text);
    }
  }
  const vstup = { url: zaznam.url, typ: zaznam.typ, clanek, rest: rest[zaznam.url] ?? null, lastmod: ulozeny.lastmod, stazeno: ulozeny.stazeno, zObrazku };
  // Pro hlavní stránku: pozvánky a oznámení jsou aktuality, jejich název, datum a text plakátu se berou odsud.
  clanky.set(zaznam.url, { nazev: clanek.nazev, url: zaznam.url, zverejneno: datumClanku(vstup), plakat: zObrazku.length ? zObrazku.join('\n') : null });
  const novy = dokumentClanku(vstup);
  if (!novy) {
    zprava.obalky += 1;
    if (zaznam.typ !== 'uredni-deska' && !pdf.length) zprava.bezTextu.push(zaznam.url);
    continue;
  }
  if (zObrazku.length) zprava.obrazky.push({ url: zaznam.url, nazev: novy.dokument.nazev, obrazku: zObrazku.length });
  pridat(novy);
}

// 1a. Hlavní stránka obce (15. 11. 2026, hlášení Tomáše): plakáty s pozvánkami na akce a nejnovější oznámení. Pozvánky jsou
// aktuality jen s nadpisem a obrázkem a obecný dotaz „jaké akce“ je v indexu nenašel. Nadpis, datum a text plakátu bere
// dokument z aktualit zpracovaných výše, takže stránka sama žádný vlastní text nemá.
{
  const zaznam = seznam.find((z) => z.typ === 'uvod' && jeStazeno(z));
  const html = zaznam && stav.uvod ? await nacistText('uvod.html') : null;
  if (html && stav.uvod) {
    const uvod = precistUvod(html, `${WEB_OBCE}/`);
    const spojit = (polozky: PolozkaUvodu[]) => polozky.flatMap((p) => {
      const clanek = clanky.get(p.url);
      if (!clanek) zprava.uvod.bezClanku.push(p.url);
      return clanek ? [clanek] : [];
    });
    const plakaty = spojit(uvod.pozvanky);
    const oznameni = spojit(uvod.oznameni);
    // Oznámení s plakátem (beseda, divadlo) je pozvánka. Ostatní jsou jen seznam nadpisů.
    const pozvanky = [...plakaty, ...oznameni.filter((o) => o.plakat)];
    const ostatni = oznameni.filter((o) => !o.plakat);
    zprava.uvod.pozvanek = pozvanky.length;
    zprava.uvod.oznameni = ostatni.length;
    const casti = castiUvodu(stav.uvod.stazeno, pozvanky, ostatni);
    if (casti.length) pridat(dokumentUvodu(stav.uvod.stazeno, casti));
  }
}

// 1b. Stará úřední deska na prisovice.e-obec.cz (14. 11. 2026): název a datum vyvěšení dává deska sama. Když stejný dokument
// je i na novém webu obce, zůstane kopie se stejným textem jen jednou (dřív zpracovaná je z prisovice.cz).
for (const [url, d] of Object.entries(stav.eobec ?? {})) {
  rodice.set(url, [{ url: d.stranka, typ: 'uredni-deska', nazev: d.nazev, datum: d.vyveseno, pocetPriloh: 1, textOdkazu: '' }]);
}

// 2. Přílohy: PDF, Word a ODT. Název a datum dává stránka, která na přílohu odkazuje, přednostně položka úřední desky.
// V indexu mají typ „pdf“ (přiložený soubor), aby se nemusela měnit tabulka v D1.

const prilohyKeZpracovani = seznam.filter((z) => z.typ === 'pdf' && jeStazeno(z));
for (const [poradi, zaznam] of prilohyKeZpracovani.entries()) {
  const rodic = vybratRodice(rodice.get(zaznam.url) ?? []);
  if (!rodic) {
    zprava.chyby.push({ url: zaznam.url, hlaska: 'Chybí stránka, která na přílohu odkazuje.' });
    continue;
  }
  const podklad = podkladPrilohy(zaznam.url, rodic, stav.pdf[zaznam.url].stazeno);

  if (formatPrilohy(zaznam.url) === 'word') {
    const surovy = await nacistText(souborTextuWordu(zaznam.url));
    if (surovy === null) {
      zprava.chyby.push({ url: zaznam.url, hlaska: 'Chybí text z Wordu. Spusťte npm run index:word.' });
      continue;
    }
    const novy = dokumentWordu(podklad, surovy);
    if (novy) {
      zprava.word.push({ url: zaznam.url, nazev: podklad.nazev, znaku: novy.casti[0].text.length });
      pridat(novy);
    } else zprava.bezTextu.push(zaznam.url);
    continue;
  }

  let strany;
  try {
    strany = await textPdf(new Uint8Array(await fs.readFile(path.join(SLOZKA_DAT, stav.pdf[zaznam.url].soubor))));
  } catch (chyba) {
    zprava.chyby.push({ url: zaznam.url, hlaska: chyba instanceof Error ? chyba.message.slice(0, 200) : 'neznámá chyba' });
    continue;
  }
  const ocr = new Map<number, string>();
  for (const { strana } of strany) {
    const surovy = await nacistText(souborOcr(zaznam.url, strana));
    if (surovy !== null) ocr.set(strana, surovy);
  }
  const { novy, zOcr, necitelne, bezTextu } = dokumentPdf(podklad, strany, ocr);
  for (const strana of necitelne) zprava.ocrNecitelne.push({ url: zaznam.url, strana });
  if (!novy) {
    zprava.skeny.push({ url: zaznam.url, nazev: podklad.nazev, stran: strany.length });
    continue;
  }
  if (bezTextu.length) zprava.castecneSkeny.push({ url: zaznam.url, nazev: podklad.nazev, stranBezTextu: bezTextu });
  if (zOcr.length) zprava.ocr.push({ url: zaznam.url, nazev: novy.dokument.nazev, strany: zOcr });
  pridat(novy);
  if ((poradi + 1) % 25 === 0) console.log(`Přílohy ${poradi + 1}/${prilohyKeZpracovani.length}`);
}

// 3. Karty projektů z ostrého webu Nezávislých. Jedna karta je jeden dokument.
if (stav.karty) {
  for (const karta of precistKarty(await fs.readFile(path.join(SLOZKA_DAT, 'karty.html'), 'utf8'))) {
    pridat(dokumentKarty(karta, stav.karty.stazeno));
  }
}

// 4. Tlampač a podklady webu Nezávislých (rozšíření z 10. 11. 2026). Příspěvek Tlampače je jeden dokument s adresou
// své kotvy a datem zveřejnění. Soubor podkladů je jeden dokument s adresou souboru Markdown.
for (const zaznam of seznam.filter((z) => z.typ === 'nezavisli' && jeStazeno(z))) {
  const ulozeny = stav.nezavisli?.soubory[zaznam.url];
  if (!ulozeny) continue;
  const obsah = await fs.readFile(path.join(SLOZKA_DAT, ulozeny.soubor), 'utf8');
  if (zaznam.url === `${WEB_NEZAVISLYCH}/tlampac`) {
    for (const p of precistTlampac(obsah)) {
      pridat(dokumentTlampace(p, ulozeny.stazeno));
      zprava.nezavisli.push({ url: `${WEB_NEZAVISLYCH}/tlampac/#${p.id}`, nazev: `Tlampač: ${p.nazev}`, znaku: p.text.length });
    }
  } else if (/\.md$/i.test(zaznam.url)) {
    const podklad = precistPodklad(obsah);
    if (!podklad) {
      zprava.chyby.push({ url: zaznam.url, hlaska: 'Podklad nemá nadpis nebo text.' });
      continue;
    }
    pridat(dokumentPodkladu(zaznam.url, podklad, ulozeny.stazeno));
    zprava.nezavisli.push({ url: zaznam.url, nazev: `Podklady: ${podklad.nazev}`, znaku: podklad.text.length });
  }
}

await ulozitJson(path.join(SLOZKA_DAT, 'dokumenty.json'), dokumenty);
await ulozitJson(path.join(SLOZKA_DAT, 'useky.json'), useky);

const podleTypu = (typ: TypDokumentu) => {
  const id = new Set(dokumenty.filter((d) => d.typ === typ).map((d) => d.id));
  const vybrane = useky.filter((u) => id.has(u.dokumentId));
  return { dokumentu: id.size, useku: vybrane.length, znaku: vybrane.reduce((soucet, u) => soucet + u.text.length, 0) };
};
const souhrn = Object.fromEntries((['stranka', 'aktualita', 'uredni-deska', 'pdf', 'karta'] as const).map((typ) => [typ, podleTypu(typ)]));
await ulozitJson(path.join(SLOZKA_DAT, 'zprava.json'), { ...zprava, souhrn, dokumentu: dokumenty.length, useku: useky.length });

console.log(`Dokumentů ${dokumenty.length}, úseků ${useky.length}.`);
for (const [typ, s] of Object.entries(souhrn)) console.log(`  ${typ}: ${s.dokumentu} dokumentů, ${s.useku} úseků, ${s.znaku} znaků`);
console.log(`Obálek bez vlastního textu ${zprava.obalky}, skenů ${zprava.skeny.length}, PDF se stranami bez textu ${zprava.castecneSkeny.length}, duplicit ${zprava.duplicity.length}, chyb ${zprava.chyby.length}.`);
console.log(`Web Nezávislých: Tlampač a podklady ${zprava.nezavisli.length} dokumentů.`);
console.log(`Aktuality a položky desky s textem z obrázku ${zprava.obrazky.length}.`);
console.log(`Hlavní stránka: ${zprava.uvod.pozvanek} pozvánek, ${zprava.uvod.oznameni} oznámení, bez článku v indexu ${zprava.uvod.bezClanku.length}.`);
console.log(`Word a ODT ${zprava.word.length}, PDF s textem z OCR ${zprava.ocr.length} (${zprava.ocr.reduce((s, o) => s + o.strany.length, 0)} stran), nečitelných stran OCR ${zprava.ocrNecitelne.length}.`);
