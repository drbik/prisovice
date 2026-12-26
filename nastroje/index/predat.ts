// Předá hlídání webu texty, které umí přečíst jen počítač: skeny, plakáty, staré .doc a příliš velká PDF
// (npm run index:predat). Před tím se spouští index:stahnout, index:word a index:ocr. Do indexu nic nezapisuje,
// dokument sestaví hlídač při nejbližším běhu podle stejných pravidel jako ostatní.
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { VazbaD1 } from '../../src/lib/odpovedi/cloudflare';
import type { Potreba, TypZdroje } from '../../src/hlidac/typy';
import { pripojitCloudflare } from './cloudflare';
import { textPdf } from './pdf';
import { sha1, souborOcrObrazku, souborPrilohy, souborTextuWordu } from './spolecne';
import { SLOZKA_DAT } from './slozka';
import { ulozitTexty } from './zaklad';

interface Cekajici { url: string; typ: TypZdroje; potreba: Potreba }

async function textyZPocitace({ url, typ, potreba }: Cekajici, slozka: string): Promise<{ url: string; druh: 'ocr' | 'word' | 'pdf'; strana: number; text: string }[]> {
  const cist = (soubor: string) => fs.readFile(path.join(slozka, soubor), 'utf8');
  const je = (soubor: string) => existsSync(path.join(slozka, soubor));
  if (typ === 'obrazek') return je(souborOcrObrazku(url)) ? [{ url, druh: 'ocr', strana: 0, text: await cist(souborOcrObrazku(url)) }] : [];
  if (potreba === 'word') return je(souborTextuWordu(url)) ? [{ url, druh: 'word', strana: 0, text: await cist(souborTextuWordu(url)) }] : [];
  const texty: { url: string; druh: 'ocr' | 'pdf'; strana: number; text: string }[] = [];
  const slozkaOcr = path.join(slozka, 'ocr');
  for (const soubor of existsSync(slozkaOcr) ? await fs.readdir(slozkaOcr) : []) {
    const strana = new RegExp(`^${sha1(url)}-(\\d+)\\.txt$`).exec(soubor)?.[1];
    if (strana) texty.push({ url, druh: 'ocr', strana: Number(strana), text: await cist(path.join('ocr', soubor)) });
  }
  if (potreba === 'pdf') {
    if (!je(souborPrilohy(url))) return [];
    for (const s of await textPdf(new Uint8Array(await fs.readFile(path.join(slozka, souborPrilohy(url)))))) texty.push({ url, druh: 'pdf', strana: s.strana, text: s.text });
  }
  return texty;
}

export async function predatTexty(db: VazbaD1, slozka: string) {
  const { results } = await db.prepare('SELECT url, typ, potreba FROM sledovany_zdroj WHERE potreba IS NOT NULL').all<Cekajici>();
  const zbyva: string[] = [];
  for (const cekajici of results) {
    const texty = await textyZPocitace(cekajici, slozka);
    if (!texty.length) {
      zbyva.push(cekajici.url);
      continue;
    }
    await ulozitTexty(db, texty);
    // Hlídač přílohu sestaví znovu. U plakátu znovu projde stránku, na které visí.
    await db.batch(cekajici.typ === 'obrazek'
      ? [
          db.prepare(`UPDATE sledovany_zdroj SET stav = 'zpracovano', znacka = 'hotovo', potreba = NULL, potreba_od = NULL WHERE url = ?1`).bind(cekajici.url),
          db.prepare(`UPDATE sledovany_zdroj SET znacka = NULL, pokusu = 0 WHERE url IN (SELECT rodic FROM odkaz_zdroje WHERE cil = ?1)`).bind(cekajici.url),
        ]
      : [db.prepare(`UPDATE sledovany_zdroj SET znacka = NULL, stazeno = NULL, potreba = NULL, potreba_od = NULL, pokusu = 0 WHERE url = ?1`).bind(cekajici.url)]);
  }
  return { predano: results.length - zbyva.length, zbyva };
}

if (process.argv[1] && path.basename(process.argv[1]) === 'predat.ts') {
  const { env, ukoncit } = await pripojitCloudflare();
  try {
    const { predano, zbyva } = await predatTexty(env.DB, SLOZKA_DAT);
    console.log(`Předáno ${predano} souborů. Bez textu v počítači zbývá ${zbyva.length}.`);
    for (const url of zbyva) console.log(`  ${url}`);
  } finally {
    await ukoncit();
  }
}
