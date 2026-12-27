// Výchozí stav pro hlídání webu (src/hlidac): co už počítač stáhl, převedl a zařadil do indexu. Díky němu první běh
// v Cloudflare nestahuje celý web znovu, zná texty ze skenů a Wordu a feed začíná s historií.
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { ZdrojovyDokument, Usek } from '../../src/lib/odpovedi/typy';
import type { VazbaD1 } from '../../src/lib/odpovedi/cloudflare';
import { znackaClanku, znackaEobec } from '../../src/hlidac/pruzkum';
import type { StavZdroje, TypZdroje } from '../../src/hlidac/typy';
import { typPolozky } from '../../src/hlidac/zpracovani';
import { WEB_EOBEC, WEB_OBCE } from './nastaveni';
import { cistObrazky } from './sestaveni';
import { posouditText, posouditZaznam } from './soukromi';
import { formatPrilohy, souborOcrObrazku, sha1, souborTextuWordu, type StavPolozky, type StavStazeni, type ZaznamSeznamu } from './spolecne';
import { rozebratClanek } from './wordpress';

export interface RadekZdroje {
  url: string; typ: TypZdroje; znacka: string | null; stav: StavZdroje; duvod: string | null; nazev: string | null; datum: string | null;
  kategorie: string; priloh: number; otisk: string | null; duplicita_url: string | null; potreba: 'ocr' | 'word' | null; stazeno: string | null;
}
export interface Zaklad {
  zdroje: RadekZdroje[];
  odkazy: { rodic: string; cil: string; druh: 'dokument' | 'obrazek'; text: string; poradi: number }[];
  texty: { url: string; druh: 'ocr' | 'word' | 'pdf'; strana: number; text: string }[];
  feed: { url: string; typ: string; nazev: string; datum: string | null; stav: 'zverejneno' | 'zadrzeno'; duvod: string | null }[];
}

export interface VstupZakladu {
  slozka: string;
  stav: StavStazeni;
  seznam: ZaznamSeznamu[];
  dokumenty: ZdrojovyDokument[];
  useky: Usek[];
  duplicity: { url: string; stejnyJako: string }[];
}

const PREVOD_STAVU: Partial<Record<StavPolozky, StavZdroje>> = {
  vypis: 'vypis', robots: 'robots', 'mimo-okno': 'mimo-okno', chyba: 'chyba', 'bez-obsahu': 'bez-obsahu', 'cizi-domena': 'cizi-domena',
  'jiny-format': 'jiny-format', vynechano: 'vynechano',
};

export async function sestavitZaklad({ slozka, stav, seznam, dokumenty, useky, duplicity }: VstupZakladu): Promise<Zaklad> {
  const vIndexu = new Set(dokumenty.map((d) => d.url));
  const kopie = new Map(duplicity.map((d) => [d.url, d.stejnyJako]));
  const idDokumentu = new Map(dokumenty.map((d) => [d.id, d.url]));
  const podezrele = new Map<string, string>();
  for (const u of useky) {
    const url = idDokumentu.get(u.dokumentId)!;
    const posudek = posouditText(u.text);
    if (posudek.vysledek !== 'v-poradku' && !podezrele.has(url)) podezrele.set(url, posudek.duvod);
  }
  const zdroje = new Map<string, RadekZdroje>();
  const zaklad: Zaklad = { zdroje: [], odkazy: [], texty: [], feed: [] };
  const stavObsahu = (url: string, jinak: StavZdroje): StavZdroje => (vIndexu.has(url) ? 'zpracovano' : kopie.has(url) ? 'duplicita' : jinak);
  const radek = (r: Partial<RadekZdroje> & Pick<RadekZdroje, 'url' | 'typ' | 'stav'>) => {
    zdroje.set(r.url, {
      znacka: 'hotovo', duvod: null, nazev: null, datum: null, kategorie: '', priloh: 0, otisk: null,
      duplicita_url: kopie.get(r.url) ?? null, potreba: null, stazeno: null, ...r,
    });
  };
  const eobec = new Map(Object.entries(stav.eobec ?? {}));

  for (const z of seznam) {
    if (z.typ === 'stranka' || z.typ === 'aktualita' || z.typ === 'uredni-deska') {
      const ulozeny = stav.html[z.url];
      const nestazeno = PREVOD_STAVU[z.stav];
      const clanek = ulozeny && z.stav !== 'chyba' ? rozebratClanek(await fs.readFile(path.join(slozka, ulozeny.soubor), 'utf8'), z.url) : null;
      const priloh = clanek?.dokumenty.filter((d) => formatPrilohy(d.url)).length ?? 0;
      radek({
        url: z.url, typ: z.typ,
        // Bez staženého souboru se datum ze sitemapy nezná. Stránka se při prvním běhu posoudí znovu.
        znacka: ulozeny ? znackaClanku(ulozeny.lastmod) : null,
        stav: nestazeno ?? stavObsahu(z.url, 'obalka'), duvod: z.duvod ?? null, nazev: z.nazev ?? null, datum: z.datum ?? null,
        kategorie: clanek?.kategorie.join(' ') ?? '', priloh, stazeno: ulozeny?.stazeno ?? null,
      });
      if (!clanek || (nestazeno && nestazeno !== 'vynechano')) continue;
      const obrazky = nestazeno ? [] : cistObrazky(clanek, z.typ, z.url) ? clanek.obrazky.filter((o) => new URL(o).hostname === new URL(WEB_OBCE).hostname) : [];
      const videne = new Set<string>();
      for (const o of [...clanek.dokumenty.map((d) => ({ cil: d.url, druh: 'dokument' as const, text: d.text })), ...obrazky.map((cil) => ({ cil, druh: 'obrazek' as const, text: '' }))]) {
        if (!videne.has(o.cil)) zaklad.odkazy.push({ rodic: z.url, ...o, poradi: videne.size });
        videne.add(o.cil);
      }
      if (z.typ === 'stranka') continue;
      const posudek = posouditZaznam({ typ: z.typ, nazev: clanek.nazev, kategorie: clanek.kategorie, text: clanek.text });
      // Řízení soukromé osoby, které starší pravidla do indexu pustila, první běh posoudí znovu a smaže.
      if (posudek.vysledek === 'soukrome' && z.stav !== 'vynechano') zdroje.get(z.url)!.znacka = null;
      const priloha = clanek.dokumenty.map((d) => podezrele.get(d.url)).find(Boolean) ?? podezrele.get(z.url);
      const duvod = posudek.vysledek !== 'v-poradku' ? posudek.duvod : priloha ? `příloha: ${priloha}` : null;
      zaklad.feed.push({ url: z.url, typ: typPolozky(z.typ, clanek.nazev, clanek.kategorie), nazev: clanek.nazev, datum: z.datum ?? null, stav: duvod ? 'zadrzeno' : 'zverejneno', duvod });
    } else if (z.typ === 'pdf' && z.rodic?.startsWith(WEB_EOBEC)) {
      // Seznam má u známého dokumentu adresu souboru, stav staré desky číslo záznamu a data.
      const d = eobec.get(z.url);
      // Dokument, který počítač nebral (třeba tabulka), založí první běh sám podle výpisu desky.
      if (!d) continue;
      const url = `${WEB_EOBEC}/urednideska.php?soubor=${d.id}`;
      const nazev = z.nazev ?? '';
      const duvod = posouditZaznam({ typ: 'uredni-deska', nazev, kategorie: [], text: '' });
      radek({ url, typ: 'eobec', stav: 'zpracovano', znacka: znackaEobec({ nazev: d.nazev, vyveseno: d.vyveseno, sejmuto: d.sejmuto, stranka: d.stranka }), nazev, datum: d.vyveseno, kategorie: d.stranka, priloh: 1 });
      zaklad.odkazy.push({ rodic: url, cil: z.url, druh: 'dokument', text: '', poradi: 0 });
      const priloha = podezrele.get(z.url);
      zaklad.feed.push({ url, typ: typPolozky('eobec', nazev, []), nazev, datum: d.vyveseno, stav: duvod.vysledek !== 'v-poradku' || priloha ? 'zadrzeno' : 'zverejneno', duvod: duvod.vysledek !== 'v-poradku' ? duvod.duvod : priloha ? `příloha: ${priloha}` : null });
      radek({ url: z.url, typ: 'priloha', stav: stavObsahu(z.url, 'bez-textu'), stazeno: stav.pdf[z.url]?.stazeno ?? null });
    } else if (z.typ === 'pdf') {
      radek({ url: z.url, typ: 'priloha', stav: PREVOD_STAVU[z.stav] ?? stavObsahu(z.url, 'bez-textu'), duvod: z.duvod ?? null, stazeno: PREVOD_STAVU[z.stav] ? null : stav.pdf[z.url]?.stazeno ?? null });
    }
  }

  // Texty z počítače. Soubor s OCR má v názvu otisk adresy a číslo strany.
  const podleOtisku = new Map([...zdroje.keys()].map((url) => [sha1(url), url]));
  const slozkaOcr = path.join(slozka, 'ocr');
  for (const soubor of existsSync(slozkaOcr) ? await fs.readdir(slozkaOcr) : []) {
    const shoda = /^([0-9a-f]{40})-(\d+)\.txt$/.exec(soubor);
    const url = shoda && podleOtisku.get(shoda[1]);
    if (url) zaklad.texty.push({ url, druh: 'ocr', strana: Number(shoda[2]), text: await fs.readFile(path.join(slozkaOcr, soubor), 'utf8') });
  }
  for (const url of zdroje.keys()) {
    const soubor = path.join(slozka, souborTextuWordu(url));
    if (formatPrilohy(url) === 'word' && existsSync(soubor)) zaklad.texty.push({ url, druh: 'word', strana: 0, text: await fs.readFile(soubor, 'utf8') });
  }
  for (const cil of new Set(zaklad.odkazy.filter((o) => o.druh === 'obrazek').map((o) => o.cil))) {
    const soubor = path.join(slozka, souborOcrObrazku(cil));
    const precteny = existsSync(soubor);
    if (precteny) zaklad.texty.push({ url: cil, druh: 'ocr', strana: 0, text: await fs.readFile(soubor, 'utf8') });
    radek({ url: cil, typ: 'obrazek', stav: precteny ? 'zpracovano' : 'ceka-na-pocitac', potreba: precteny ? null : 'ocr' });
  }
  zaklad.zdroje = [...zdroje.values()];
  return zaklad;
}

function* davky<T>(polozky: T[], nejvysB = 400_000): Generator<string> {
  let davka: string[] = [];
  let velikost = 0;
  for (const polozka of polozky) {
    const json = JSON.stringify(polozka);
    if (davka.length && velikost + json.length > nejvysB) {
      yield `[${davka.join(',')}]`;
      davka = [];
      velikost = 0;
    }
    davka.push(json);
    velikost += json.length;
  }
  if (davka.length) yield `[${davka.join(',')}]`;
}

const SLOUPCE_ZDROJE = ['url', 'typ', 'znacka', 'stav', 'duvod', 'nazev', 'datum', 'kategorie', 'priloh', 'otisk', 'duplicita_url', 'potreba', 'stazeno'] as const;
const zJson = (sloupce: readonly string[]) => sloupce.map((s) => `json_extract(value, '$.${s}')`).join(', ');

// Přepíše jen to, co počítač opravdu ví. Rozhodnutí správce a položky feedu, které už existují, zůstávají.
export async function ulozitZaklad(db: VazbaD1, zaklad: Zaklad, ted: string) {
  for (const json of davky(zaklad.zdroje)) {
    await db.prepare(`INSERT INTO sledovany_zdroj (${SLOUPCE_ZDROJE.join(', ')}) SELECT ${zJson(SLOUPCE_ZDROJE)} FROM json_each(?1) WHERE 1
      ON CONFLICT (url) DO UPDATE SET ${SLOUPCE_ZDROJE.slice(1).map((s) => `${s} = excluded.${s}`).join(', ')}, pokusu = 0 WHERE sledovany_zdroj.stav <> 'zadrzeno'`).bind(json).run();
  }
  await db.prepare(`DELETE FROM odkaz_zdroje WHERE rodic IN (SELECT value FROM json_each(?1))`).bind(JSON.stringify([...new Set(zaklad.odkazy.map((o) => o.rodic))])).run();
  for (const json of davky(zaklad.odkazy)) {
    await db.prepare(`INSERT OR REPLACE INTO odkaz_zdroje (rodic, cil, druh, text, poradi) SELECT ${zJson(['rodic', 'cil', 'druh', 'text', 'poradi'])} FROM json_each(?1)`).bind(json).run();
  }
  await ulozitTexty(db, zaklad.texty);
  for (const json of davky(zaklad.feed)) {
    await db.prepare(`INSERT OR IGNORE INTO polozka_feedu (url, typ, nazev, datum, stav, duvod, zmena, nalezeno, zmeneno, ohlaseno)
      SELECT ${zJson(['url', 'typ', 'nazev', 'datum', 'stav', 'duvod'])}, 'nova', ?2, ?2, ?2 FROM json_each(?1)`).bind(json, ted).run();
  }
}

export async function ulozitTexty(db: VazbaD1, texty: Zaklad['texty']) {
  for (const json of davky(texty)) {
    await db.prepare(`INSERT OR REPLACE INTO prevedeny_text (url, druh, strana, text) SELECT ${zJson(['url', 'druh', 'strana', 'text'])} FROM json_each(?1)`).bind(json).run();
  }
}
