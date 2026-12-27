// Sestavení zdrojového dokumentu a jeho úseků. Jediné místo pravidel: volá ho ruční zpracování na počítači
// (zpracovat.ts) i hlídání webu v Cloudflare (src/hlidac). Stejný vstup tak dá v obou stejný index.
import { createHash } from 'node:crypto';
import type { TypDokumentu, Usek, ZdrojovyDokument } from '../../src/lib/odpovedi/typy';
import { hlavickaUseku } from '../../src/lib/odpovedi/zdroje';
import type { Karta } from './karty';
import { CLANKY_BEZ_OCR_OBRAZKU, MAX_OBRAZKU_CLANKU, WEB_NEZAVISLYCH, WEB_OBCE } from './nastaveni';
import type { Podklad, PrispevekTlampace } from './nezavisli';
import { MIN_ZNAKU_STRANY, type StranaPdf } from './pdf-text';
import { jeCitelnyObrazek, jeCitelnyOcr, textOcr, textWordu } from './prevod';
import { mesicNahrani } from './prilohy';
import { rozdelitNaUseky, type CastDokumentu } from './useky';
import type { Clanek, TypPolozky } from './wordpress';

export type PodkladDokumentu = Omit<ZdrojovyDokument, 'id' | 'otisk'>;

export interface NovyDokument {
  dokument: PodkladDokumentu;
  casti: CastDokumentu[];
}

// Stránka úřední desky bývá jen obálka s odkazy na PDF. Bez vlastního textu do indexu nejde.
// U stálé stránky stačí i seznam odkazů (třeba Formuláře ke stažení), když je dost dlouhý.
const MIN_VLASTNIHO_TEXTU = { 'uredni-deska': 80, aktualita: 30, stranka: 30 } as const;
const MIN_TEXTU_STALE_STRANKY = 80;
const OBECNE_ODKAZY = /^(zde|tady|sem|odkaz|ke stažení|stáhnout|pdf|dokument|příloha|více)$/i;

const sha = (algoritmus: string, text: string) => createHash(algoritmus).update(text).digest('hex');
export const idDokumentu = (url: string) => sha('sha1', url).slice(0, 16);
export const otiskCasti = (casti: CastDokumentu[]) => sha('sha256', casti.map((c) => c.text).join('\n\n'));
const bezMezer = (text: string) => text.replace(/\s+/g, '');
const dlouhyText = (text: string) => text.replace(/\s+/g, ' ').trim().length;

export function sestavitDokument({ dokument, casti }: NovyDokument): { dokument: ZdrojovyDokument; useky: Usek[] } {
  const hotovy: ZdrojovyDokument = { ...dokument, id: idDokumentu(dokument.url), otisk: otiskCasti(casti) };
  return {
    dokument: hotovy,
    useky: rozdelitNaUseky(casti).map((usek, poradi) => ({
      id: `${hotovy.id}-${poradi}`,
      dokumentId: hotovy.id,
      poradi,
      strana: usek.strana,
      hlavicka: hlavickaUseku(usek.nazev ? { ...hotovy, nazev: usek.nazev } : hotovy, usek.strana),
      text: usek.text,
    })),
  };
}

// Text pozvánek a plakátů se čte OCR. Fotogalerie (víc obrázků) a výsledky voleb se nečtou.
export const cistObrazky = (clanek: Clanek, typ: TypPolozky, url: string) =>
  typ !== 'stranka' && clanek.obrazky.length <= MAX_OBRAZKU_CLANKU && !CLANKY_BEZ_OCR_OBRAZKU.test(url);

// Čitelný text z OCR obrázku, jinak null.
export function textObrazku(surovy: string | null) {
  const text = surovy === null ? '' : textOcr(surovy);
  return jeCitelnyObrazek(text) ? text : null;
}

export interface VstupClanku {
  url: string;
  typ: TypPolozky;
  clanek: Clanek;
  // Data z REST API WordPressu. Úřední deska v něm není.
  rest: { date: string; modified: string } | null;
  lastmod: string | null;
  stazeno: string;
  // Čitelné texty obrázků z OCR.
  zObrazku: string[];
}

export const datumClanku = ({ typ, clanek, rest }: Pick<VstupClanku, 'typ' | 'clanek' | 'rest'>) =>
  typ === 'uredni-deska' ? clanek.datum : rest?.date.slice(0, 10) ?? clanek.datum;

// Stránka, aktualita nebo položka úřední desky. Vrací null, když je to jen obálka bez vlastního textu.
export function dokumentClanku(vstup: VstupClanku): NovyDokument | null {
  const { url, typ, clanek, rest, lastmod, stazeno, zObrazku } = vstup;
  let vlastniText = clanek.text;
  for (const odkaz of clanek.dokumenty) if (odkaz.text) vlastniText = vlastniText.replaceAll(odkaz.text, '');
  const dostVlastnihoTextu = dlouhyText(vlastniText) >= MIN_VLASTNIHO_TEXTU[typ];
  const seznamOdkazu = typ === 'stranka' && clanek.text.length >= MIN_TEXTU_STALE_STRANKY;
  if (!zObrazku.length && !dostVlastnihoTextu && !seznamOdkazu) return null;
  // Název řekne, že text pochází z OCR obrázku a může obsahovat chyby rozpoznání. Rozhoduje pozvánka sama.
  let nazev = clanek.nazev;
  if (zObrazku.length) nazev += dostVlastnihoTextu ? ' (část textu rozpoznaná z obrázku)' : ' (text rozpoznaný z obrázku)';
  return {
    dokument: {
      url,
      nazev,
      web: 'prisovice.cz',
      typ,
      zverejneno: datumClanku(vstup),
      zmeneno: rest?.modified.slice(0, 10) ?? lastmod?.slice(0, 10) ?? null,
      mesicNahrani: null,
      stazeno,
      nadrazenyUrl: null,
    },
    casti: [{ strana: null, text: [clanek.text, ...zObrazku].filter(Boolean).join('\n\n') }],
  };
}

// Stránka, která na přílohu odkazuje. Dává příloze název a datum.
export interface RodicPrilohy {
  url: string;
  typ: TypDokumentu;
  nazev: string;
  datum: string | null;
  pocetPriloh: number;
  textOdkazu: string;
}

const PORADI_RODICU: TypDokumentu[] = ['uredni-deska', 'aktualita', 'stranka'];

// Přednost má položka úřední desky, pak aktualita. Mezi stejnými rozhoduje pořadí na vstupu.
export function vybratRodice(rodice: RodicPrilohy[]): RodicPrilohy | undefined {
  return [...rodice].sort((a, b) => PORADI_RODICU.indexOf(a.typ) - PORADI_RODICU.indexOf(b.typ))[0];
}

export function nazevPrilohy(url: string, rodic: RodicPrilohy) {
  if (rodic.pocetPriloh <= 1 && rodic.nazev) return rodic.nazev;
  const soubor = decodeURIComponent(new URL(url).pathname.split('/').at(-1) ?? '');
  const popis = rodic.textOdkazu && !OBECNE_ODKAZY.test(rodic.textOdkazu) && rodic.textOdkazu !== rodic.nazev ? rodic.textOdkazu : soubor;
  return rodic.nazev ? `${rodic.nazev} – ${popis}` : popis;
}

// V indexu mají přílohy typ „pdf“ (přiložený soubor), aby se nemusela měnit tabulka v D1.
export function podkladPrilohy(url: string, rodic: RodicPrilohy, stazeno: string): PodkladDokumentu {
  return {
    url,
    nazev: nazevPrilohy(url, rodic),
    web: 'prisovice.cz',
    typ: 'pdf',
    zverejneno: rodic.typ === 'stranka' ? null : rodic.datum,
    zmeneno: null,
    mesicNahrani: mesicNahrani(url),
    stazeno,
    nadrazenyUrl: rodic.url,
  };
}

export const maText = (text: string) => bezMezer(text).length >= MIN_ZNAKU_STRANY;

// Příloha Word nebo ODT. Vrací null, když v ní text není.
export function dokumentWordu(podklad: PodkladDokumentu, surovy: string): NovyDokument | null {
  const text = textWordu(surovy);
  return maText(text) ? { dokument: podklad, casti: [{ strana: null, text }] } : null;
}

export interface VysledekPdf {
  novy: NovyDokument | null;
  // Strany, jejichž text dodalo OCR, strany s nečitelným OCR a strany, které zůstaly bez textu.
  zOcr: number[];
  necitelne: number[];
  bezTextu: number[];
  // Strany bez textu, které OCR ještě nečetlo.
  chybiOcr: number[];
}

const OZNACENI_OCR = / \((?:část textu rozpoznaná|text rozpoznaný) ze skenu\)$/;
export const oznaceniOcr = (nazev: string) => OZNACENI_OCR.exec(nazev)?.[0] ?? '';

// Strana bez textové vrstvy dostane text z OCR, když je čitelný. Výkresy a mapy zůstanou mimo index.
export function dokumentPdf(podklad: PodkladDokumentu, strany: StranaPdf[], ocr: ReadonlyMap<number, string>): VysledekPdf {
  const vysledek: VysledekPdf = { novy: null, zOcr: [], necitelne: [], bezTextu: [], chybiOcr: [] };
  const sTextem: StranaPdf[] = [];
  for (const { strana, text } of strany) {
    if (maText(text)) {
      sTextem.push({ strana, text });
      continue;
    }
    const surovy = ocr.get(strana);
    const zOcr = surovy === undefined ? '' : textOcr(surovy);
    if (surovy === undefined) vysledek.chybiOcr.push(strana);
    if (jeCitelnyOcr(zOcr)) {
      vysledek.zOcr.push(strana);
      sTextem.push({ strana, text: zOcr });
    } else {
      if (zOcr) vysledek.necitelne.push(strana);
      vysledek.bezTextu.push(strana);
    }
  }
  if (!sTextem.length) return vysledek;
  // Název řekne, že text pochází z OCR a může obsahovat chyby rozpoznání. Rozhoduje znění dokumentu.
  const oznaceni = !vysledek.zOcr.length ? '' : vysledek.zOcr.length === sTextem.length ? ' (text rozpoznaný ze skenu)' : ' (část textu rozpoznaná ze skenu)';
  vysledek.novy = { dokument: { ...podklad, nazev: podklad.nazev + oznaceni }, casti: sTextem };
  return vysledek;
}

export function dokumentUvodu(stazeno: string, casti: CastDokumentu[]): NovyDokument {
  return {
    dokument: {
      url: `${WEB_OBCE}/`,
      nazev: 'Hlavní stránka prisovice.cz: pozvánky na akce a oznámení obce (část textu rozpoznaná z obrázků)',
      web: 'prisovice.cz',
      typ: 'stranka',
      zverejneno: null,
      zmeneno: stazeno.slice(0, 10),
      mesicNahrani: null,
      stazeno,
      nadrazenyUrl: null,
    },
    casti,
  };
}

const zNezavislych = (stazeno: string) => ({ web: 'nezavisli-prisovice.cz', zmeneno: null, mesicNahrani: null, stazeno, nadrazenyUrl: null }) as const;

export const dokumentKarty = (karta: Karta, stazeno: string): NovyDokument => ({
  dokument: { ...zNezavislych(stazeno), url: `${WEB_NEZAVISLYCH}/#${karta.slug}`, nazev: karta.nazev, typ: 'karta', zverejneno: null },
  casti: [{ strana: null, text: karta.text }],
});

// Příspěvek Tlampače je jeden dokument s adresou své kotvy a datem zveřejnění.
export const dokumentTlampace = (p: PrispevekTlampace, stazeno: string): NovyDokument => ({
  dokument: { ...zNezavislych(stazeno), url: `${WEB_NEZAVISLYCH}/tlampac/#${p.id}`, nazev: `Tlampač: ${p.nazev}`, typ: 'aktualita', zverejneno: p.datum },
  casti: [{ strana: null, text: p.text }],
});

// Soubor podkladů je jeden dokument s adresou souboru Markdown.
export const dokumentPodkladu = (url: string, podklad: Podklad, stazeno: string): NovyDokument => ({
  dokument: { ...zNezavislych(stazeno), url, nazev: `Podklady: ${podklad.nazev}`, typ: 'stranka', zverejneno: null },
  casti: [{ strana: null, text: podklad.text }],
});
