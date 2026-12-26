// Zjistí, co se na webu obce změnilo. Stáhne jen přehledy (sitemapy, výpis úřední desky, RSS rozhlasu, stará deska),
// samotné stránky a soubory stahuje až zpracování, a to jen nové a změněné.
import { precistDeskuEobec } from '../../nastroje/index/eobec';
import { rozebratHtml } from '../../nastroje/index/html';
import { WEB_EOBEC, WEB_OBCE } from '../../nastroje/index/nastaveni';
import { precistRobots } from '../../nastroje/index/sit';
import { precistSitemapu, typSitemapy, type TypPolozky, type ZaznamRest } from '../../nastroje/index/wordpress';
import type { Prostredi } from './typy';

export const DESKA = `${WEB_OBCE}/obecni-urad-prisovice/uredni-deska/`;
export const ROZHLAS = `${WEB_OBCE}/category/hlaseni-obecniho-rozhlasu/feed/`;
// Kolik stránek nejvýš zpracuje jeden běh. Zbytek vezme další, takže ani velká změna webu běh neprotáhne na hodiny.
export const MAX_STRANEK = 120;
// Po tolika neúspěších se stejná položka zkouší už jen jednou denně.
export const MAX_POKUSU = 5;

export type Ukol =
  | { druh: 'clanek'; url: string; typ: TypPolozky; lastmod: string | null; rest: { date: string; modified: string } | null }
  | { druh: 'zmizelo'; url: string }
  | { druh: 'eobec'; url: string; nazev: string; vyveseno: string | null; sejmuto: string | null; stranka: string };

export interface Pruzkum {
  ukoly: Ukol[];
  odlozeno: number;
  // Zdroje, které odpověděly, a zdroje, které ne (s hláškou).
  vPoradku: string[];
  selhalo: Record<string, string>;
  robotsObce: string | null;
  robotsEobec: string | null;
}

export const dekodovat = (bajty: Uint8Array) => new TextDecoder('utf-8').decode(bajty);

export async function stahnoutText(p: Prostredi, url: string) {
  const vysledek = await p.stahovac.stahnout(url);
  if (vysledek.status !== 200) throw new Error(`${url} vrátil ${vysledek.status}.`);
  return dekodovat(vysledek.bajty);
}

export const znackaClanku = (lastmod: string | null) => lastmod ?? 'bez-data';

export function odkazyRss(xml: string) {
  return [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].flatMap((m) => /<link>([^<]+)<\/link>/.exec(m[1])?.[1].trim() ?? []);
}

export function odkazyDesky(html: string) {
  const adresy = rozebratHtml(html).querySelectorAll('a[href]').flatMap((a) => {
    try {
      const url = new URL(a.getAttribute('href') ?? '', DESKA);
      return url.origin === WEB_OBCE && /^\/urednideska\/[^/]+\/$/.test(url.pathname) ? [url.origin + url.pathname] : [];
    } catch {
      return [];
    }
  });
  return [...new Set(adresy)];
}

const hlaska = (chyba: unknown) => (chyba instanceof Error ? chyba.message : 'neznámá chyba').slice(0, 200);

export async function prozkoumat(p: Prostredi): Promise<Pruzkum> {
  const vysledek: Pruzkum = { ukoly: [], odlozeno: 0, vPoradku: [], selhalo: {}, robotsObce: null, robotsEobec: null };
  // Chyba jednoho zdroje nezastaví ostatní.
  const zdroj = async (nazev: string, prace: () => Promise<void>) => {
    try {
      await prace();
      vysledek.vPoradku.push(nazev);
    } catch (chyba) {
      vysledek.selhalo[nazev] = hlaska(chyba);
    }
  };
  const denPredem = new Date(Date.parse(p.ted()) - 24 * 3600 * 1000).toISOString();
  const { results: radky } = await p.db
    .prepare(`SELECT url, typ, znacka, stav, pokusu, posledni_pokus FROM sledovany_zdroj WHERE typ IN ('stranka', 'aktualita', 'uredni-deska', 'eobec')`)
    .all<{ url: string; typ: string; znacka: string | null; stav: string; pokusu: number; posledni_pokus: string | null }>();
  const zname = new Map(radky.map((r) => [r.url, r]));
  const jeZmena = (url: string, znacka: string) => {
    const r = zname.get(url);
    if (!r) return true;
    if (r.pokusu >= MAX_POKUSU && (r.posledni_pokus ?? '') > denPredem) return false;
    // Stránka, která mezitím zmizela a zase je v sitemapě, se zpracuje znovu, i když má stejné datum.
    return r.znacka !== znacka || r.stav === 'ke-smazani' || r.stav === 'odstraneno';
  };

  await zdroj('web obce', async () => {
    vysledek.robotsObce = await stahnoutText(p, `${WEB_OBCE}/robots.txt`);
    const nalezene = new Map<string, { typ: TypPolozky; lastmod: string | null }>();
    const typy = new Set<TypPolozky>();
    for (const sitemapa of precistSitemapu(await stahnoutText(p, `${WEB_OBCE}/wp-sitemap.xml`)).sitemapy) {
      const typ = typSitemapy(sitemapa);
      if (!typ) continue;
      const { adresy } = precistSitemapu(await stahnoutText(p, sitemapa));
      if (adresy.length) typy.add(typ);
      for (const a of adresy) nalezene.set(a.url, { typ, lastmod: a.lastmod });
    }
    // Neúplná sitemapa nesmí vypadat jako smazaný web.
    if (typy.size < 3) throw new Error('Sitemapa webu obce je neúplná.');

    // Výpis desky a RSS rozhlasu jsou jen pojistka: co v sitemapě chybí, doplní.
    await zdroj('úřední deska', async () => {
      const adresy = odkazyDesky(await stahnoutText(p, DESKA));
      if (!adresy.length) throw new Error('Na stránce úřední desky není žádný záznam.');
      for (const url of adresy) if (!nalezene.has(url)) nalezene.set(url, { typ: 'uredni-deska', lastmod: null });
    });
    await zdroj('rozhlas', async () => {
      const xml = await stahnoutText(p, ROZHLAS);
      if (!/<rss[\s>]/.test(xml)) throw new Error('Kanál rozhlasu není RSS.');
      for (const url of odkazyRss(xml)) if (new URL(url).origin === WEB_OBCE && !nalezene.has(url)) nalezene.set(url, { typ: 'aktualita', lastmod: null });
    });

    const zmenene = [...nalezene].filter(([url, { lastmod }]) => jeZmena(url, znackaClanku(lastmod)));
    vysledek.odlozeno = Math.max(0, zmenene.length - MAX_STRANEK);
    const vybrane = zmenene.slice(0, MAX_STRANEK);
    const rest = new Map<string, ZaznamRest>();
    // Přesná data stránek a aktualit z REST API (úřední deska v něm není). Bez nich by dokument dostal špatné datum.
    for (const [druh, typ] of [['pages', 'stranka'], ['posts', 'aktualita']] as const) {
      if (!vybrane.some(([, z]) => z.typ === typ)) continue;
      for (let strana = 1, stran = 1; strana <= stran; strana += 1) {
        const odpoved = await p.stahovac.stahnout(`${WEB_OBCE}/wp-json/wp/v2/${druh}?per_page=100&page=${strana}&_fields=link,date,modified`);
        if (odpoved.status !== 200) throw new Error(`REST ${druh} vrátil ${odpoved.status}.`);
        stran = Number(odpoved.hlavicky.get('x-wp-totalpages') ?? '1');
        for (const z of JSON.parse(dekodovat(odpoved.bajty)) as ZaznamRest[]) rest.set(z.link, z);
      }
    }
    for (const [url, { typ, lastmod }] of vybrane) {
      const r = rest.get(url);
      vysledek.ukoly.push({ druh: 'clanek', url, typ, lastmod, rest: r ? { date: r.date, modified: r.modified } : null });
    }
    // Co ze sitemapy zmizelo, se ověří přímo na adrese, nejvýš jednou denně.
    for (const r of radky) {
      if (r.typ === 'eobec' || nalezene.has(r.url) || r.stav === 'odstraneno' || r.stav === 'ke-smazani') continue;
      if (r.znacka !== 'mimo-sitemapu' || (r.posledni_pokus ?? '') < denPredem) vysledek.ukoly.push({ druh: 'zmizelo', url: r.url });
    }
  });

  await zdroj('stará úřední deska', async () => {
    const robots = await p.stahovac.stahnout(`${WEB_EOBEC}/robots.txt`);
    if (robots.status >= 500) throw new Error(`robots.txt vrátil ${robots.status}.`);
    vysledek.robotsEobec = robots.status === 200 ? dekodovat(robots.bajty) : '';
    const jePovoleno = precistRobots(vysledek.robotsEobec);
    const vypsane = new Set<string>();
    for (const stranka of [`${WEB_EOBEC}/urednideska.php`, `${WEB_EOBEC}/urednideska.php?akce=archive`]) {
      if (!jePovoleno(stranka)) continue;
      for (const z of precistDeskuEobec(await stahnoutText(p, stranka))) {
        const url = `${WEB_EOBEC}/urednideska.php?soubor=${z.id}`;
        if (vypsane.has(url)) continue;
        vypsane.add(url);
        const ukol = { druh: 'eobec', url, nazev: z.nazev, vyveseno: z.vyveseno, sejmuto: z.sejmuto, stranka } as const;
        if (jeZmena(url, znackaEobec(ukol))) vysledek.ukoly.push(ukol);
      }
    }
    if (!vypsane.size) throw new Error('Na staré úřední desce není žádný dokument.');
    for (const r of radky) if (r.typ === 'eobec' && !vypsane.has(r.url) && r.stav !== 'odstraneno') vysledek.ukoly.push({ druh: 'zmizelo', url: r.url });
  });
  return vysledek;
}

// Přesun z aktuálních do archivu mění jen stránku s výpisem, ne dokument.
export const znackaEobec = (z: { nazev: string; vyveseno: string | null; sejmuto: string | null; stranka: string }) =>
  JSON.stringify([z.nazev, z.vyveseno, z.sejmuto, z.stranka]);
