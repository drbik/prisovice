import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { SLOZKA_DAT } from './slozka';
import { formatPrilohy, sha1 } from './prilohy';
import type { TypPolozky } from './wordpress';

export { formatPrilohy, mesicNahrani, sha1, type FormatPrilohy } from './prilohy';

export interface StavStazeni {
  html: Record<string, { typ: TypPolozky; lastmod: string | null; soubor: string; stazeno: string }>;
  // Přiložené soubory: PDF a od 10. 11. 2026 i Word a ODT. Klíč „pdf“ zůstal kvůli uloženým datům.
  pdf: Record<string, { soubor: string; stazeno: string; velikostB: number }>;
  karty: { stazeno: string; etag?: string | null } | null;
  // Hlavní stránka prisovice.cz (15. 11. 2026). Mění se bez změny data v sitemapě, proto se stahuje při každém běhu.
  uvod?: { stazeno: string; otisk: string } | null;
  // Tlampač a podklady webu Nezávislých (rozšíření z 10. 11. 2026). Otisk je sha1 stažené podoby.
  nezavisli?: { soubory: Record<string, { soubor: string; stazeno: string; otisk: string }> };
  // Obrázky pozvánek a plakátů v aktualitách a na úřední desce pro OCR (rozšíření z 13. 11. 2026).
  obrazky?: Record<string, { soubor: string; stazeno: string; velikostB: number }>;
  // Dokumenty staré úřední desky na prisovice.e-obec.cz. Klíč je konečná adresa souboru (PDF je v seznamu pdf).
  eobec?: Record<string, { id: string; nazev: string; vyveseno: string | null; sejmuto: string | null; stranka: string }>;
  posledniBeh?: string;
}

export type StavPolozky =
  | 'stazeno' | 'beze-zmeny' | 'vypis' | 'robots' | 'mimo-okno' | 'chyba' | 'bez-obsahu'
  | 'cizi-domena' | 'jiny-format' | 'vynechano';

export interface ZaznamSeznamu {
  url: string;
  // „pdf“ je přiložený soubor, tedy PDF, Word nebo ODT. „nezavisli“ je Tlampač nebo soubor podkladů webu Nezávislých.
  typ: TypPolozky | 'pdf' | 'karty' | 'nezavisli' | 'obrazek' | 'uvod';
  stav: StavPolozky;
  duvod?: string;
  nazev?: string;
  datum?: string | null;
  rodic?: string;
}

export const souborStavu = () => path.join(SLOZKA_DAT, 'stav.json');

// Kam se příloha uloží: PDF do pdf/, Word a ODT do word/ s původní příponou.
export function souborPrilohy(url: string) {
  const format = formatPrilohy(url);
  if (format === 'pdf') return path.join('pdf', `${sha1(url)}.pdf`);
  const pripona = /\.(docx?|odt)$/i.exec(new URL(url).pathname)?.[1].toLowerCase() ?? 'bin';
  return path.join('word', `${sha1(url)}.${pripona}`);
}

// Text vytažený Wordem a text rozpoznaný OCR leží vedle stažených souborů.
export const souborTextuWordu = (url: string) => path.join('word', `${sha1(url)}.txt`);
export const souborOcr = (url: string, strana: number) => path.join('ocr', `${sha1(url)}-${strana}.txt`);
// Obrázek z článku a jeho text z OCR (rozšíření z 13. 11. 2026).
export const souborObrazku = (url: string) =>
  path.join('obrazky', `${sha1(url)}.${/\.(jpe?g|png)$/i.exec(new URL(url).pathname)?.[1].toLowerCase() ?? 'bin'}`);
export const souborOcrObrazku = (url: string) => path.join('ocr', `${sha1(url)}-obrazek.txt`);

export async function nacistJson<T>(soubor: string, vychozi: T): Promise<T> {
  if (!existsSync(soubor)) return vychozi;
  return JSON.parse(await fs.readFile(soubor, 'utf8')) as T;
}

export async function ulozitJson(soubor: string, data: unknown) {
  await fs.mkdir(path.dirname(soubor), { recursive: true });
  const docasny = `${soubor}.tmp`;
  await fs.writeFile(docasny, JSON.stringify(data, null, 1), 'utf8');
  await fs.rename(docasny, soubor);
}
