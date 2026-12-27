import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { CHYB_ZA_SEBOU, MAX_SMAZANYCH, spustitBeh, uklidit, uvolnit } from '../src/hlidac/beh';
import { jeCasBehu } from '../src/hlidac/rozvrh';
import type { Krok, Prostredi, Zprava } from '../src/hlidac/typy';
import { overitShrnuti, vytvoritShrnuti } from '../src/hlidac/shrnuti';
import { poslatTelegram, sestavitNovinky, sestavitUpozorneni } from '../src/hlidac/upozorneni';
import { odkazyDesky, odkazyRss } from '../src/hlidac/pruzkum';
import { vytvorIndexCloudflare } from '../src/lib/odpovedi/cloudflare';
import { posouditText, posouditZaznam } from '../nastroje/index/soukromi';
import { predatTexty } from '../nastroje/index/predat';
import { sha1 } from '../nastroje/index/prilohy';
import { ulozitZaklad } from '../nastroje/index/zaklad';
import { zpracovatNezavisle } from '../src/hlidac/prehledy';
import { ulozitDokument } from '../src/hlidac/zpracovani';
import { dokumentTlampace } from '../nastroje/index/sestaveni';
import { STRANKA_TLAMPACE, WEB_NEZAVISLYCH } from '../nastroje/index/nastaveni';
import { vytvorD1, vytvorVectorize } from './pomucky/sqlite-d1';

const WEB = 'https://prisovice.cz';
const EOBEC = 'https://prisovice.e-obec.cz';
const krok: Krok = (_nazev, prace) => prace();
const VETA = 'Obec oznamuje občanům důležitou informaci o provozu obecního úřadu a svozu odpadu v příštím týdnu.';

interface Stranka { typ: 'page' | 'post' | 'urednideska'; lastmod: string; nazev: string; text?: string; prilohy?: string[]; obrazky?: string[]; kategorie?: string; datum?: string }

// Zmenšený web obce. Test mění jeho obsah a pouští další běhy.
function vytvorWeb() {
  const stranky = new Map<string, Stranka>();
  const soubory = new Map<string, string>();
  const eobec: { id: string; nazev: string; vyveseno: string; sejmuto: string; soubor: string }[] = [];
  const nefunguje = new Set<string>();
  const pozadavky: string[] = [];
  let ted = Date.parse('2026-12-26T10:00:00Z');
  const html = (url: string, s: Stranka) => `<html><body><article id="${s.typ === 'page' ? 'page' : 'post'}-1" class="art-post ${s.kategorie ? `category-${s.kategorie}` : ''}">
    <h1 class="entry-title">${s.nazev}</h1><span class="entry-date">${s.datum ?? '20.12.2026'}</span><div class="art-postcontent"><p>${s.text ?? ''}</p>
    ${(s.prilohy ?? []).map((p) => `<a href="${p}">${p.split('/').at(-1)}</a>`).join('')}${(s.obrazky ?? []).map((o) => `<img src="${o}">`).join('')}</div></article>${url}</body></html>`;
  const odpoved = (text: string, status = 200, adresa = '') => ({ adresa, status, hlavicky: new Headers(), bajty: new TextEncoder().encode(text) });
  const stahnout: Prostredi['stahovac']['stahnout'] = async (url, _hlavicky, maxB = Infinity) => {
    pozadavky.push(url);
    if ([...nefunguje].some((n) => url.startsWith(n))) throw new Error('web neodpovídá');
    if (url.endsWith('/robots.txt')) return odpoved('');
    if (url === `${WEB}/wp-sitemap.xml`) return odpoved(['page', 'post', 'urednideska'].map((t) => `<sitemap><loc>${WEB}/wp-sitemap-posts-${t}-1.xml</loc></sitemap>`).join(''));
    const druh = /wp-sitemap-posts-(\w+)-1/.exec(url)?.[1];
    if (druh) return odpoved([...stranky].filter(([, s]) => s.typ === druh).map(([u, s]) => `<url><loc>${u}</loc><lastmod>${s.lastmod}</lastmod></url>`).join(''));
    if (url.includes('/wp-json/')) return odpoved(JSON.stringify([...stranky].map(([link, s]) => ({ link, date: '2026-12-20T08:00:00', modified: s.lastmod }))));
    if (url === `${WEB}/obecni-urad-prisovice/uredni-deska/`) return odpoved(`<a href="${WEB}/urednideska/stala/">Zápis</a>`);
    if (url.endsWith('/feed/')) return odpoved('<rss version="2.0"></rss>');
    if (url.includes('urednideska.php?soubor=')) {
      const z = eobec.find((e) => url.endsWith(`=${e.id}`))!;
      return odpoved(soubory.get(z.soubor)!, 200, z.soubor);
    }
    if (url.includes('urednideska.php')) return odpoved(eobec.map((e) => `<div class="block_deska"><a href="urednideska.php?soubor=${e.id}">${e.nazev}</a><div class="text_uredni_deska"><strong>${e.vyveseno}</strong><strong>${e.sejmuto}</strong></div></div>`).join(''));
    const stranka = stranky.get(url);
    if (stranka) return odpoved(html(url, stranka), 200, url);
    const soubor = soubory.get(url);
    if (soubor === undefined) return odpoved('', 404, url);
    return soubor.length > maxB ? { ...odpoved('', 200, url), prilisVelke: true } : odpoved(soubor, 200, url);
  };
  return { stranky, soubory, eobec, nefunguje, pozadavky, stahnout, ted: () => new Date(ted).toISOString(), posunout: (hodin: number) => { ted += hodin * 3600_000; } };
}

// „PDF“ testu je text, strany dělí znak |. Prázdná strana je sken.
const textPdf: Prostredi['textPdf'] = async (data) => new TextDecoder().decode(data).split('|').map((text, i) => ({ strana: i + 1, text }));

let web: ReturnType<typeof vytvorWeb>;
let d1: ReturnType<typeof vytvorD1>;
let vectorize: ReturnType<typeof vytvorVectorize>;
let p: Prostredi;
let zpravy: Zprava[];
let dotazy: string[];
let odpovedModelu: string;
let spocitano: string[];
let cislo: number;

const beh = async (hodin = 1) => {
  web.posunout(hodin);
  cislo += 1;
  return spustitBeh(p, krok, `beh-${cislo}`);
};
const radky = <T = Record<string, unknown>>(sql: string, ...hodnoty: string[]) => d1.sqlite.prepare(sql).all(...hodnoty) as T[];
const zdroj = (url: string) => radky<Record<string, string | null>>('SELECT * FROM sledovany_zdroj WHERE url = ?', url)[0];
const feed = (url: string) => radky<Record<string, string | null>>('SELECT * FROM polozka_feedu WHERE url = ?', url)[0];
const text = (url: string) => radky<{ text: string }>('SELECT u.text FROM usek u JOIN zdrojovy_dokument d ON d.id = u.dokument_id WHERE d.url = ? ORDER BY poradi', url).map((r) => r.text).join('\n');

const AKTUALITA = `${WEB}/2026/12/svoz/`;
const ZAPIS = `${WEB}/urednideska/stala/`;
const PDF = `${WEB}/wp-content/uploads/2026/12/zapis.pdf`;
const DOCHAZKA = `${EOBEC}/storage/uredni_deska/oznameni.pdf`;

beforeEach(() => {
  web = vytvorWeb();
  web.stranky.set(`${WEB}/obec/`, { typ: 'page', lastmod: '2026-01-01T00:00:00Z', nazev: 'O obci', text: `Příšovice leží u Jizery. ${VETA}` });
  web.stranky.set(AKTUALITA, { typ: 'post', lastmod: '2026-12-20T00:00:00Z', nazev: 'Svoz odpadu', text: VETA });
  web.stranky.set(ZAPIS, { typ: 'urednideska', lastmod: '2026-12-20T00:00:00Z', nazev: 'Zápis č. 20/2026 z jednání rady obce', prilohy: [PDF] });
  web.soubory.set(PDF, `Rada obce schválila opravu chodníku u školy. ${VETA}`);
  web.soubory.set(DOCHAZKA, `Oznámení záměru obce pronajmout pozemek. ${VETA}`);
  web.eobec.push({ id: '7', nazev: 'Záměr obce pronajmout pozemek', vyveseno: '1.12.2026', sejmuto: '31.12.2026', soubor: DOCHAZKA });
  d1 = vytvorD1();
  vectorize = vytvorVectorize();
  zpravy = [];
  dotazy = [];
  odpovedModelu = '';
  spocitano = [];
  cislo = 0;
  p = {
    db: d1.db,
    index: vytvorIndexCloudflare(d1.db, vectorize.vazba),
    vektory: async (texty) => { spocitano.push(...texty); return texty.map(() => [1]); },
    stahovac: web,
    textPdf,
    naMarkdown: async (_nazev, data) => new TextDecoder().decode(data),
    generovat: async (z) => { dotazy.push(z[1].content); return odpovedModelu; },
    upozornit: async (z) => { zpravy.push(z); },
    ted: web.ted,
  };
});

describe('běh hlídání', () => {
  it('zařadí stránky, přílohy a starou desku a naplní feed', async () => {
    const souhrn = await beh();
    expect(souhrn).toMatchObject({ chyb: 0, stranek: 4 });
    expect(text(AKTUALITA)).toContain('svozu odpadu');
    expect(text(PDF)).toContain('opravu chodníku');
    expect(text(DOCHAZKA)).toContain('pronajmout pozemek');
    expect(feed(ZAPIS)).toMatchObject({ typ: 'rada', stav: 'zverejneno', zmena: 'nova', datum: '2026-12-20' });
    expect(feed(AKTUALITA)).toMatchObject({ typ: 'aktualita', stav: 'zverejneno' });
    expect(vectorize.vektory.size).toBe(radky('SELECT id FROM usek').length);
  });

  it('beze změny webu nic nestahuje znovu ani nepočítá', async () => {
    await beh();
    const pocet = spocitano.length;
    web.pozadavky.length = 0;
    expect(await beh()).toMatchObject({ stranek: 0, priloh: 0, smazano: 0 });
    expect(spocitano.length).toBe(pocet);
    expect(web.pozadavky).not.toContain(AKTUALITA);
    expect(web.pozadavky).not.toContain(PDF);
  });

  it('u změněné stránky spočítá jen její úseky a do feedu dá změnu', async () => {
    await beh();
    spocitano.length = 0;
    web.pozadavky.length = 0;
    web.stranky.set(AKTUALITA, { ...web.stranky.get(AKTUALITA)!, lastmod: '2026-12-26T12:00:00Z', text: `${VETA} Nově i bioodpad.` });
    await beh();
    expect(text(AKTUALITA)).toContain('bioodpad');
    expect(spocitano.every((t) => t.includes('bioodpad'))).toBe(true);
    expect(feed(AKTUALITA).zmena).toBe('zmenena');
    expect(web.pozadavky).not.toContain(PDF);
  });

  it('nové datum v sitemapě bez změny obsahu není změna', async () => {
    await beh();
    spocitano.length = 0;
    web.stranky.get(AKTUALITA)!.lastmod = '2026-12-26T12:00:00Z';
    await beh();
    expect(feed(AKTUALITA).zmena).toBe('nova');
  });

  it('index během výměny ani na chvíli nezmizí', async () => {
    await beh();
    const videno: string[] = [];
    d1.sledovat(() => { videno.push(text(AKTUALITA)); });
    web.stranky.set(AKTUALITA, { ...web.stranky.get(AKTUALITA)!, lastmod: '2026-12-26T12:00:00Z', text: `${VETA} Nově i bioodpad.` });
    await beh();
    expect(videno.length).toBeGreaterThan(5);
    expect(videno.every((t) => t.includes('svozu odpadu'))).toBe(true);
    expect(radky('SELECT rowid FROM usek_fts').length).toBe(radky('SELECT id FROM usek').length);
  });

  it('smazanou stránku i její přílohu z indexu odstraní', async () => {
    await beh();
    web.stranky.delete(ZAPIS);
    web.stranky.set(`${WEB}/urednideska/jina/`, { typ: 'urednideska', lastmod: '2026-12-26T00:00:00Z', nazev: 'Pozvánka na zasedání', text: VETA });
    // Výpis desky ještě starou adresu nabízí, stránka už vrací 404.
    expect(await beh()).toMatchObject({ smazano: 1 });
    expect(text(PDF)).toBe('');
    expect(feed(ZAPIS).stav).toBe('odstraneno');
    expect(vectorize.vektory.size).toBe(radky('SELECT id FROM usek').length);
  });

  it('hromadné zmizení zastaví a oznámí, příkaz správce ho dokončí', async () => {
    const adresy = Array.from({ length: MAX_SMAZANYCH + 1 }, (_, i) => `${WEB}/2026/12/zprava-${i}/`);
    adresy.forEach((u, i) => web.stranky.set(u, { typ: 'post', lastmod: '2026-12-20T00:00:00Z', nazev: `Zpráva ${i}`, text: `${VETA} Číslo ${i}.` }));
    await beh();
    for (const u of adresy) web.stranky.delete(u);
    zpravy.length = 0;
    expect(await beh()).toMatchObject({ smazano: 0 });
    expect(text(adresy[0])).not.toBe('');
    expect(zpravy[0].text).toContain(`${MAX_SMAZANYCH + 1} dokumentů`);
    await beh();
    expect(zpravy.filter((z) => z.text.includes('zmizelo najednou'))).toHaveLength(1);
    expect((await uklidit(p, Infinity)).smazano).toBe(MAX_SMAZANYCH + 1);
    expect(text(adresy[0])).toBe('');
  });

  it('druhý souběžný běh se nespustí', async () => {
    await d1.db.prepare(`INSERT INTO beh_hlidace (id, zacatek, stav) VALUES ('jiny', ?1, 'bezi')`).bind(web.ted()).run();
    expect(await beh()).toBeNull();
    expect(await beh(4)).not.toBeNull();
  });
});

describe('přestěhovaný Tlampač', () => {
  it('příspěvek se stejným textem na nové adrese v indexu zůstane', async () => {
    const prispevek = { id: 'prispevek-zkouska', nazev: 'Zkouška', datum: '2026-12-20', text: VETA };
    const stary = dokumentTlampace(prispevek, web.ted());
    stary.dokument.url = `${WEB_NEZAVISLYCH}/tlampac/#${prispevek.id}`;
    await ulozitDokument(p, stary);
    const html = `<article id="${prispevek.id}"><time datetime="${prispevek.datum}"></time><h3>${prispevek.nazev}</h3><div class="tlampac__text"><p>${VETA}</p></div></article>`;
    const odpovedi: Record<string, string> = { [`${WEB_NEZAVISLYCH}/robots.txt`]: 'User-agent: *\nDisallow: /', [STRANKA_TLAMPACE]: html };
    p.stahovac.stahnout = async (url) => ({ adresa: url, status: 200, hlavicky: new Headers(), bajty: new TextEncoder().encode(odpovedi[url] ?? '') });

    await zpracovatNezavisle(p);
    await p.index.uklidit();

    expect(radky('SELECT url FROM zdrojovy_dokument')).toEqual([{ url: `${STRANKA_TLAMPACE}#${prispevek.id}` }]);
    expect(vectorize.vektory.size).toBe(radky('SELECT id FROM usek').length);
  });
});

describe('výpadky', () => {
  it('výpadek webu obce nic nesmaže, ostatní zdroje pokračují a správce dostane jednu zprávu a obnovení', async () => {
    await beh();
    zpravy.length = 0;
    web.nefunguje.add(WEB);
    for (let i = 0; i < 5; i += 1) await beh();
    expect(text(AKTUALITA)).not.toBe('');
    const oVypadku = zpravy.filter((z) => z.text.includes('Zdroj „web obce“ nejde přečíst'));
    expect(oVypadku).toHaveLength(1);
    web.nefunguje.clear();
    await beh();
    expect(zpravy.at(-1)!.text).toContain('Zdroj „web obce“ zase funguje');
  });

  it('když se zpráva neodešle, běh doběhne a výpadek ohlásí příště', async () => {
    const poslat = p.upozornit;
    p.upozornit = async () => { throw new Error('pošta nejde'); };
    web.nefunguje.add(EOBEC);
    for (let i = 0; i < 3; i += 1) expect(await beh()).not.toBeNull();
    p.upozornit = poslat;
    await beh();
    expect(zpravy.some((z) => z.text.includes('stará úřední deska'))).toBe(true);
  });

  it('nejde-li jedna příloha, zkusí ji znovu a položku zatím nezveřejní', async () => {
    web.nefunguje.add(PDF);
    expect(await beh()).toMatchObject({ chyb: 1 });
    expect(feed(ZAPIS).stav).toBe('zpracovava-se');
    web.nefunguje.clear();
    await beh();
    expect(text(PDF)).toContain('opravu chodníku');
    expect(feed(ZAPIS).stav).toBe('zverejneno');
  });

  it('po několika chybách za sebou zbytek odloží', async () => {
    for (let i = 0; i < 10; i += 1) web.stranky.set(`${WEB}/2026/12/x-${i}/`, { typ: 'post', lastmod: '2026-12-20T00:00:00Z', nazev: `X ${i}`, text: VETA });
    web.nefunguje.add(`${WEB}/2026/`).add(`${WEB}/obec/`).add(`${WEB}/urednideska/`);
    const souhrn = await beh();
    expect(souhrn!.chyb).toBe(CHYB_ZA_SEBOU);
    expect(souhrn!.odlozeno).toBeGreaterThan(5);
  });
});

describe('ochrana soukromí', () => {
  it('řízení soukromé osoby se do indexu ani do feedu nedostane, ani s přílohou', async () => {
    const url = `${WEB}/urednideska/drazba/`;
    const priloha = `${WEB}/wp-content/uploads/2026/12/drazba.pdf`;
    web.stranky.set(url, { typ: 'urednideska', lastmod: '2026-12-26T00:00:00Z', nazev: 'Dražební vyhláška', text: VETA, prilohy: [priloha] });
    web.soubory.set(priloha, `Text vyhlášky. ${VETA}`);
    await beh();
    expect(text(url) + text(priloha)).toBe('');
    expect(feed(url).stav).toBe('zadrzeno');
    expect(web.pozadavky).not.toContain(priloha);
    expect(await uvolnit(d1.db, url)).toBe(false);
  });

  it('nejistou položku zadrží, zpráva neobsahuje název a správce ji může uvolnit', async () => {
    const url = `${WEB}/urednideska/verejna/`;
    const priloha = `${WEB}/wp-content/uploads/2026/12/rozhodnuti.pdf`;
    web.stranky.set(url, { typ: 'urednideska', lastmod: '2026-12-26T00:00:00Z', nazev: 'Veřejná vyhláška Novákovi', prilohy: [priloha] });
    web.soubory.set(priloha, `Rozhodnutí o stavbě. ${VETA}`);
    await beh();
    expect(text(priloha)).toBe('');
    expect(feed(url).stav).toBe('zadrzeno');
    expect(zpravy.some((z) => z.text.includes('zadržené položky'))).toBe(true);
    expect(JSON.stringify(zpravy)).not.toMatch(/Novák|verejna/);
    expect(await uvolnit(d1.db, url)).toBe(true);
    await beh();
    expect(text(priloha)).toContain('Rozhodnutí o stavbě');
    expect(feed(url).stav).toBe('zverejneno');
  });

  it('osobní údaj v příloze zadrží přílohu i položku feedu', async () => {
    web.soubory.set(PDF, `Žadatel Jan Vzorový, nar. 1. 2. 1970. ${VETA}`);
    await beh();
    expect(text(PDF)).toBe('');
    expect(feed(ZAPIS)).toMatchObject({ stav: 'zadrzeno' });
  });

  it('pozná druhy záznamů a osobní údaje', () => {
    const deska = (nazev: string) => posouditZaznam({ typ: 'uredni-deska', nazev, kategorie: [], text: '' }).vysledek;
    expect(deska('Dražební vyhláška – LV č. 1')).toBe('soukrome');
    expect(deska('Návrh rozpočtu obce na rok 2027')).toBe('v-poradku');
    expect(deska('Povolení záměru rodinný dům')).toBe('v-poradku');
    expect(deska('Vyrozumění účastníků řízení')).toBe('nejiste');
    expect(posouditText('r. č. 700101/1234').vysledek).toBe('nejiste');
    expect(posouditText('trvale bytem Příšovice 1').vysledek).toBe('nejiste');
    expect(posouditText('Rada bere na vědomí zprávu.').vysledek).toBe('v-poradku');
  });
});

describe('práce pro počítač', () => {
  it('sken označí a po dodání textu ho zařadí', async () => {
    web.soubory.set(PDF, '');
    await beh();
    expect(zdroj(PDF)).toMatchObject({ stav: 'ceka-na-pocitac', potreba: 'ocr' });
    await d1.db.prepare(`INSERT INTO prevedeny_text (url, druh, strana, text) VALUES (?1, 'ocr', 1, ?2)`).bind(PDF, `Rada obce schválila nákup sekačky. ${VETA} ${VETA} ${VETA}`).run();
    await d1.db.prepare(`UPDATE sledovany_zdroj SET znacka = NULL, stazeno = NULL, potreba = NULL WHERE url = ?1`).bind(PDF).run();
    await beh();
    expect(text(PDF)).toContain('nákup sekačky');
    expect(zdroj(PDF)).toMatchObject({ stav: 'zpracovano', potreba: null });
  });

  it('text ze skenu nepřepíše, ani když se stránka změní nebo soubor stahuje znovu', async () => {
    web.soubory.set(PDF, '');
    await d1.db.prepare(`INSERT INTO prevedeny_text (url, druh, strana, text) VALUES (?1, 'ocr', 1, ?2)`).bind(PDF, `Rada obce schválila nákup sekačky. ${VETA} ${VETA} ${VETA}`).run();
    await beh();
    expect(text(PDF)).toContain('nákup sekačky');
    await d1.db.prepare('DELETE FROM prevedeny_text').run();
    web.stranky.set(ZAPIS, { ...web.stranky.get(ZAPIS)!, lastmod: '2026-12-26T12:00:00Z', nazev: 'Zápis č. 21/2026 z jednání rady obce' });
    await beh();
    expect(text(PDF)).toContain('nákup sekačky');
    expect(radky<{ nazev: string }>('SELECT nazev FROM zdrojovy_dokument WHERE url = ?', PDF)[0].nazev).toContain('21/2026');
    await d1.db.prepare('UPDATE sledovany_zdroj SET znacka = NULL, stazeno = NULL WHERE url = ?1').bind(PDF).run();
    await beh();
    expect(text(PDF)).toContain('nákup sekačky');
    expect(zdroj(PDF).potreba).toBe('ocr');
  });

  it('starý .doc, velký soubor a plakát nechá počítači, .docx převede', async () => {
    const doc = `${WEB}/wp-content/uploads/2026/12/a.doc`;
    const docx = `${WEB}/wp-content/uploads/2026/12/b.docx`;
    const velky = `${WEB}/wp-content/uploads/2026/12/c.pdf`;
    const plakat = `${WEB}/wp-content/uploads/2026/12/plakat.jpg`;
    web.soubory.set(docx, `Smlouva o dílo na opravu mostu. ${VETA}`);
    web.soubory.set(velky, 'x'.repeat(12 * 1024 * 1024 + 1));
    web.stranky.set(AKTUALITA, { ...web.stranky.get(AKTUALITA)!, prilohy: [doc, docx, velky], obrazky: [plakat] });
    await beh();
    expect([doc, velky, plakat].map((u) => zdroj(u).potreba)).toEqual(['word', 'pdf', 'ocr']);
    expect(text(docx)).toContain('opravu mostu');
    zpravy.length = 0;
    web.stranky.get(AKTUALITA)!.lastmod = '2026-12-26T12:00:00Z';
    await beh();
    expect(zpravy.filter((z) => z.text.includes('počítač'))).toHaveLength(0);
  });
});

describe('předání z počítače a výchozí stav', () => {
  it('předá text skenu i plakátu a hlídač je zařadí', async () => {
    const plakat = `${WEB}/wp-content/uploads/2026/12/plakat.jpg`;
    web.soubory.set(PDF, '');
    web.stranky.set(AKTUALITA, { ...web.stranky.get(AKTUALITA)!, text: '', obrazky: [plakat] });
    await beh();
    const slozka = mkdtempSync(path.join(tmpdir(), 'ucho-'));
    try {
      mkdirSync(path.join(slozka, 'ocr'));
      expect(await predatTexty(d1.db, slozka)).toMatchObject({ predano: 0 });
      writeFileSync(path.join(slozka, 'ocr', `${sha1(PDF)}-1.txt`), `Rada obce schválila nákup sekačky. ${VETA} ${VETA} ${VETA}`);
      writeFileSync(path.join(slozka, 'ocr', `${sha1(plakat)}-obrazek.txt`), `Adventní jarmark na návsi. ${VETA}`);
      expect(await predatTexty(d1.db, slozka)).toEqual({ predano: 2, zbyva: [] });
    } finally {
      rmSync(slozka, { recursive: true });
    }
    await beh();
    expect(text(PDF)).toContain('nákup sekačky');
    expect(text(AKTUALITA)).toContain('Adventní jarmark');
    expect(radky('SELECT url FROM sledovany_zdroj WHERE potreba IS NOT NULL')).toEqual([]);
  });

  it('výchozí stav nepřepíše zadrženou položku ani feed', async () => {
    const url = `${WEB}/urednideska/verejna/`;
    web.stranky.set(url, { typ: 'urednideska', lastmod: '2026-12-26T00:00:00Z', nazev: 'Veřejná vyhláška', text: VETA });
    await beh();
    const radek = { typ: 'uredni-deska' as const, znacka: 'x', stav: 'zpracovano' as const, duvod: null, nazev: 'N', datum: null, kategorie: '', priloh: 0, otisk: null, duplicita_url: null, potreba: null, stazeno: null };
    await ulozitZaklad(d1.db, {
      zdroje: [{ ...radek, url }, { ...radek, url: ZAPIS }], odkazy: [], texty: [],
      feed: [{ url, typ: 'uredni-deska', nazev: 'N', datum: null, stav: 'zverejneno', duvod: null }],
    }, web.ted());
    expect(zdroj(url).stav).toBe('zadrzeno');
    expect(feed(url).stav).toBe('zadrzeno');
    expect(zdroj(ZAPIS).znacka).toBe('x');
  });
});

describe('zprávy o novinkách', () => {
  const novinky = () => zpravy.filter((z) => z.predmet.includes('Nové na webu obce'));
  const NOVA = `${WEB}/2026/12/jarmark/`;
  const pridat = () => web.stranky.set(NOVA, { typ: 'post', lastmod: '2026-12-26T12:00:00Z', nazev: 'Pozvánka na jarmark', text: VETA });

  it('novou položku ohlásí jednou, úpravu starší ne', async () => {
    await beh();
    zpravy.length = 0;
    pridat();
    web.stranky.set(AKTUALITA, { ...web.stranky.get(AKTUALITA)!, lastmod: '2026-12-26T12:00:00Z', text: `${VETA} Nově i bioodpad.` });
    await beh();
    expect(novinky()).toHaveLength(1);
    expect(novinky()[0]).toMatchObject({ predmet: 'Nové na webu obce (1)', text: '📰 Aktuality\n• Pozvánka na jarmark\n  Otevřít na webu obce', odkazy: [{ od: 37, delka: 20, url: NOVA }] });
    expect(novinky()[0].html).toBe(`<h1>Nové na webu obce (1)</h1><h3>📰 Aktuality</h3><p><b>Pozvánka na jarmark</b><br/><a href="${NOVA}">Otevřít na webu obce</a></p>`);
    await beh();
    expect(novinky()).toHaveLength(1);
  });

  it('změnu stránky známé z výchozího stavu nehlásí jako novou', async () => {
    const url = `${WEB}/obec/`;
    await beh();
    d1.sqlite.exec(`DELETE FROM polozka_feedu WHERE url = '${url}'; UPDATE sledovany_zdroj SET otisk = NULL WHERE url = '${url}'`);
    zpravy.length = 0;
    web.stranky.set(url, { ...web.stranky.get(url)!, lastmod: '2026-12-26T12:00:00Z', text: `${VETA} Nový odstavec.` });
    await beh();
    expect(feed(url)).toMatchObject({ zmena: 'zmenena', stav: 'zverejneno' });
    expect(novinky()).toEqual([]);
  });

  it('zadrženou položku ohlásí až po uvolnění', async () => {
    await beh();
    zpravy.length = 0;
    const url = `${WEB}/urednideska/verejna/`;
    web.stranky.set(url, { typ: 'urednideska', lastmod: '2026-12-26T12:00:00Z', nazev: 'Veřejná vyhláška', text: VETA });
    await beh();
    expect(novinky()).toEqual([]);
    expect(JSON.stringify(zpravy)).not.toContain('verejna');
    await uvolnit(d1.db, url);
    await beh();
    expect(novinky()[0].odkazy!.map((o) => o.url)).toEqual([url]);
  });

  it('k zápisu přidá shrnutí z textu přílohy, aktualitu neshrnuje', async () => {
    odpovedModelu = 'Oprava chodníku u školy.';
    await beh();
    expect(dotazy.some((d) => d.includes('schválila opravu chodníku'))).toBe(true);
    expect(dotazy.some((d) => d.includes('Název: Svoz odpadu'))).toBe(false);
    const { text, odkazy } = novinky()[0];
    expect(text).toContain('rady obce\n  Oprava chodníku u školy.\n  Otevřít na webu obce');
    expect(odkazy!.every((o) => text.slice(o.od, o.od + o.delka) === 'Otevřít na webu obce')).toBe(true);
    expect(feed(ZAPIS).shrnuti).toBe('Oprava chodníku u školy.');
  });

  it('když model selže nebo si vymýšlí, položka odejde bez shrnutí', async () => {
    p.generovat = async () => { throw new Error('model nejde'); };
    await beh();
    expect(novinky()[0].text).toContain('Zápis č. 20/2026');
    expect(novinky()[0].text).toContain('rady obce\n  Otevřít');
  });

  it('kontrola shrnutí propustí jen doložený text bez osobních údajů', () => {
    const zdroj = 'Obec Příšovice opraví chodník za 1.250.000 Kč do 30. 6. 2027.';
    expect(overitShrnuti('„Oprava chodníku za 1 250 000 Kč do 30. 6. 2027.“', zdroj)).toBe('Oprava chodníku za 1 250 000 Kč do 30. 6. 2027.');
    expect(overitShrnuti('Rozpočtové opatření Mikroregionu Jizera na opravy cest.', zdroj)).not.toBeNull();
    expect(overitShrnuti('Žádost o informace k ohňostroji dne 27. 11. 2026.', 'Ohňostroj konaný dne 27.112026.')).not.toBeNull();
    expect(overitShrnuti('Žádost o informace k ohňostroji dne 28. 11. 2026.', 'Ohňostroj konaný dne 27.112026.')).toBeNull();
    expect(overitShrnuti('Oprava chodníku v části obce Na Cecilce.', zdroj)).not.toBeNull();
    for (const spatne of ['Na Jana Nováka byla podána stížnost.', 'Firma Jan Novák opraví chodník.', 'Oprava chodníku za 2 000 000 Kč.', 'Žádost Jana Nováka o opravu chodníku.', 'Jan Novák žádá o opravu chodníku.', 'Žádost pana starosty o opravu.', 'Rada schválila platový výměr za 1 250 000 Kč.',
      'Oprava chodníku u domu čp. 1250.', 'Více na www.example.com k opravě.', 'NEVIM', 'NEVIM, z textu to nejde poznat.', 'x'.repeat(281)]) expect(overitShrnuti(spatne, zdroj), spatne).toBeNull();
  });

  it('neodeslanou zprávu pošle při dalším běhu', async () => {
    await beh();
    zpravy.length = 0;
    pridat();
    const poslat = p.upozornit;
    p.upozornit = async () => { throw new Error('Telegram nejde'); };
    expect(await beh()).not.toBeNull();
    p.upozornit = poslat;
    await beh();
    expect(novinky()).toHaveLength(1);
  });

  it('odpověď dá hned pod žádost se stejným číslem jednacím', () => {
    const n = (nazev: string) => ({ url: `${WEB}/${nazev.length}/`, typ: 'uredni-deska' as const, nazev });
    const { text, odkazy } = sestavitNovinky([n('Odpověď na žádost, čj. 1869/2026/OU/60.1'), n('Záměr obce čj. 1782/2026/OU/254'), n('Žádost o informace, čj. 1869/2026/OU/60.1')])!;
    expect(text.split('\n').filter((r) => !r.includes('Otevřít'))).toEqual(['📋 Úřední deska', '• Žádost o informace, čj. 1869/2026/OU/60.1', '• Odpověď na žádost, čj. 1869/2026/OU/60.1', '• Záměr obce čj. 1782/2026/OU/254']);
    expect(odkazy!.every((o) => text.slice(o.od, o.od + o.delka) === 'Otevřít na webu obce')).toBe(true);
  });

  it('po odmítnutí dá modelu jeden druhý pokus', async () => {
    const odpovedi = ['Žádost Jana Nováka o opravu.', 'Žádost o opravu chodníku.', 'navíc'];
    const vstup = { nazev: 'Žádost', datum: null, text: 'Oprava chodníku' };
    expect(await vytvoritShrnuti(async () => odpovedi.shift()!, vstup)).toBe('Žádost o opravu chodníku.');
    expect(odpovedi).toEqual(['navíc']);
    expect(await vytvoritShrnuti(async () => 'NEVIM', vstup)).toBeNull();
  });

  it('shrnutí s parcelou a kategorií z textu projde', () => {
    const zdroj = 'Byla použita pyrotechnika kategorie F2. Odpal byl z pozemku parc. č. 472/70 ve vlastnictví obce.';
    expect(overitShrnuti('Ohňostroj byl kategorie F2 a odpálil se z obecního pozemku parc. č. 472/70.', zdroj)).not.toBeNull();
    expect(overitShrnuti('Ohňostroj byl kategorie F3 a odpálil se z obecního pozemku parc. č. 472/70.', zdroj)).toBeNull();
  });

  it('dlouhý seznam zkrátí a řekne kolik chybí', () => {
    const { predmet, text, html } = sestavitNovinky(Array.from({ length: 100 }, (_, i) => ({ url: `${WEB}/zprava-${i}/`, typ: 'aktualita' as const, nazev: `Zpráva ${i} ${'x'.repeat(300)}` })))!;
    expect(predmet.length + text.length).toBeLessThan(4000);
    const uvedeno = text.split('•').length - 1;
    expect(text).toContain(`A další položky na webu obce: ${100 - uvedeno}.`);
    expect(sestavitNovinky(Array.from({ length: 200 }, (_, i) => ({ url: `${WEB}/${i}/`, typ: 'rozhlas' as const, nazev: 'X' })))!.odkazy!.length).toBeLessThanOrEqual(100);
    expect(html!.split('<p><b>').length - 1).toBe(100);
    const obri = sestavitNovinky(Array.from({ length: 400 }, (_, i) => ({ url: `${WEB}/${i}/`, typ: 'rada' as const, nazev: 'x'.repeat(300), shrnuti: 'y'.repeat(280) })))!.html!;
    expect(obri.replace(/<[^>]+>/g, '').length).toBeLessThan(32_768);
    expect(obri).toContain('A další položky na webu obce: ');
    expect(sestavitNovinky([])).toBeNull();
  });
});

describe('kopie dokumentů', () => {
  it('stejný soubor drží jednou a po smazání originálu ho nahradí ve stejném běhu', async () => {
    const kopie = `${WEB}/wp-content/uploads/2026/12/kopie.pdf`;
    web.soubory.set(kopie, web.soubory.get(PDF)!);
    web.stranky.set(AKTUALITA, { ...web.stranky.get(AKTUALITA)!, prilohy: [kopie] });
    await beh();
    const [original, druhy] = text(PDF) ? [PDF, kopie] : [kopie, PDF];
    expect(text(druhy)).toBe('');
    expect(zdroj(druhy)).toMatchObject({ stav: 'duplicita', duplicita_url: original });
    if (original === PDF) web.stranky.get(ZAPIS)!.prilohy = [];
    else web.stranky.get(AKTUALITA)!.prilohy = [];
    web.stranky.get(ZAPIS)!.lastmod = web.stranky.get(AKTUALITA)!.lastmod = '2026-12-26T12:00:00Z';
    await beh();
    expect(text(original)).toBe('');
    expect(text(druhy)).toContain('opravu chodníku');
  });
});

describe('drobnosti', () => {
  describe('odeslání do Telegramu', () => {
    const zprava = sestavitNovinky([{ url: 'https://prisovice.cz/a/?x=1&y="2"', typ: 'rozhlas', nazev: 'Hlášení 📢 <odpad> & svoz', shrnuti: 'Svoz <b>odpadu</b>.' }])!;
    const poslat = async (stavy: (number | Error)[], co: Zprava = zprava) => {
      const volani: { metoda: string; telo: Record<string, any> }[] = [];
      const chyba = await poslatTelegram('tajny', '42', co, (async (url: string, moznosti: RequestInit) => {
        volani.push({ metoda: url.replace('https://api.telegram.org/bottajny/', ''), telo: JSON.parse(String(moznosti.body)) });
        const stav = stavy.shift()!;
        if (stav instanceof Error) throw stav;
        return new Response('{}', { status: stav });
      }) as typeof fetch).then(() => null, (e: Error) => e.message);
      return { volani, chyba };
    };

    it('pošle formátovanou zprávu a cizí text v ní nic nerozbije', async () => {
      const { volani, chyba } = await poslat([200]);
      expect(chyba).toBeNull();
      expect(volani).toEqual([{ metoda: 'sendRichMessage', telo: { chat_id: '42', rich_message: { html: zprava.html } } }]);
      expect(zprava.html).toContain('<b>Hlášení 📢 &lt;odpad&gt; &amp; svoz</b><br/>Svoz &lt;b&gt;odpadu&lt;/b&gt;.<br/><a href="https://prisovice.cz/a/?x=1&amp;y=&quot;2&quot;">');
    });

    it('když ji Telegram odmítne, pošle prostou se správnými odkazy', async () => {
      const { volani, chyba } = await poslat([400, 200]);
      expect(chyba).toBeNull();
      expect(volani.map((v) => v.metoda)).toEqual(['sendRichMessage', 'sendMessage']);
      const { text, entities: [odkaz] } = volani[1].telo;
      expect(text.slice(odkaz.offset, odkaz.offset + odkaz.length)).toBe('Otevřít na webu obce');
    });

    it('po výpadku prostou neposílá a v chybě neprozradí token', async () => {
      for (const stav of [new Error('bottajny'), 500, 429]) {
        const { volani, chyba } = await poslat([stav]);
        expect(volani).toHaveLength(1);
        expect(chyba).toMatch(/^Telegram zprávu nepřijal \((bez odpovědi|500|429)\)\.$/);
      }
    });

    it('provozní zprávu posílá jako prostou', async () => {
      expect((await poslat([200], { predmet: 'A', text: 'B' })).volani[0]).toMatchObject({ metoda: 'sendMessage', telo: { text: 'A\n\nB' } });
    });
  });

  it('běží v sudé hodiny od 6 do 22 pražského času v zimě i v létě', () => {
    const hodiny = (den: string) => Array.from({ length: 24 }, (_, h) => h).filter((h) => jeCasBehu(Date.parse(`${den}T${String(h).padStart(2, '0')}:17:00Z`)));
    expect(hodiny('2026-12-26')).toEqual([5, 7, 9, 11, 13, 15, 17, 19, 21]);
    expect(hodiny('2027-07-01')).toEqual([4, 6, 8, 10, 12, 14, 16, 18, 20]);
  });

  it('čte výpis desky a RSS', () => {
    expect(odkazyDesky('<a href="/urednideska/a/">A</a><a href="https://jinde.cz/urednideska/b/">B</a><a href="/kontakt/">C</a>')).toEqual([`${WEB}/urednideska/a/`]);
    expect(odkazyRss('<rss><channel><link>x</link><item><title>t</title><link>https://prisovice.cz/h/</link></item></channel></rss>')).toEqual(['https://prisovice.cz/h/']);
  });

  it('bez událostí žádnou zprávu nesestaví', () => {
    expect(sestavitUpozorneni({ vypadky: [], obnoveno: [], zadrzeno: 0, naPocitac: 0, opakovaneChyby: 0, zastaveneMazani: 0 })).toBeNull();
  });
});
