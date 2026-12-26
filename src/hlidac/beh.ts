// Jeden běh hlídání: průzkum, změněné stránky, jejich přílohy, přehledové stránky, úklid a zpráva správci.
// Neví nic o Workflows ani o Cloudflare, proto jde celý vyzkoušet v testech.
import { idDokumentu } from '../../nastroje/index/sestaveni';
import { zpracovatNezavisle, zpracovatUvod } from './prehledy';
import { MAX_POKUSU, prozkoumat, type Pruzkum, type Ukol } from './pruzkum';
import type { Krok, Prostredi, TypZdroje } from './typy';
import { prikazZdroje } from './uloziste';
import { overitShrnuti, textPolozky, zpravyShrnuti } from './shrnuti';
import { sestavitNovinky, sestavitUpozorneni, type Novinka, type Udalosti } from './upozorneni';
import { overitZmizele, zpracovatClanek, zpracovatEobec, zpracovatPrilohu } from './zpracovani';

export const MAX_PRILOH = 150;
// Víc smazaných dokumentů najednou nevypadá jako běžná úprava webu. Zůstanou a správce dostane zprávu.
export const MAX_SMAZANYCH = 20;
// Kratší výpadek správce neruší. Při běhu každé dvě hodiny je to asi šest hodin.
export const NEUSPECHU_DO_UPOZORNENI = 3;
// Tolik chyb za sebou znamená, že web přestal odpovídat. Zbytek počká na další běh.
export const CHYB_ZA_SEBOU = 5;
// Běh, který po tolika hodinách neskončil, se považuje za přerušený.
const NEJDELSI_BEH_H = 3;

export interface Souhrn {
  stranek: number;
  priloh: number;
  chyb: number;
  odlozeno: number;
  smazano: number;
  selhalo: Record<string, string>;
}

const hlaska = (chyba: unknown) => (chyba instanceof Error ? chyba.message : 'neznámá chyba').slice(0, 200);

export async function spustitBeh(p: Prostredi, krok: Krok, id: string): Promise<Souhrn | null> {
  const zacatek = await krok('zacatek', () => zacit(p, id));
  if (!zacatek) return null;
  try {
    const pruzkum = await krok('pruzkum', () => prozkoumat(p));
    const souhrn: Souhrn = { stranek: 0, priloh: 0, chyb: 0, odlozeno: pruzkum.odlozeno, smazano: 0, selhalo: pruzkum.selhalo };
    const vPoradku = [...pruzkum.vPoradku];
    // Chyba jedné položky nezastaví ostatní. Položka zůstane ve frontě pro další běh.
    let chybZaSebou = 0;
    const polozka = async (nazev: string, url: string, typ: TypZdroje, prace: () => Promise<unknown>) => {
      if (chybZaSebou >= CHYB_ZA_SEBOU) {
        souhrn.odlozeno += 1;
        return false;
      }
      try {
        await krok(nazev, async () => { await prace(); });
        chybZaSebou = 0;
        return true;
      } catch (chyba) {
        souhrn.chyb += 1;
        chybZaSebou += 1;
        await krok(`${nazev} – chyba`, () => zapsatChybu(p, url, typ, chyba));
        return false;
      }
    };
    const zdroj = async (nazev: string, prace: () => Promise<unknown>) => {
      try {
        await krok(nazev, async () => { await prace(); });
        vPoradku.push(nazev);
      } catch (chyba) {
        souhrn.selhalo[nazev] = hlaska(chyba);
      }
    };

    for (const [i, ukol] of pruzkum.ukoly.entries()) {
      if (await polozka(`stránka ${i + 1}`, ukol.url, typUkolu(ukol), () => zpracovatUkol(p, ukol, pruzkum))) souhrn.stranek += 1;
    }
    // Druhé kolo vezme přílohy, které nahrazují kopii právě mazaného dokumentu.
    const zkousene = new Set<string>();
    for (let kolo = 1; kolo <= 2; kolo += 1) {
      const fronta = (await krok(`fronta příloh ${kolo}`, () => frontaPriloh(p, pruzkum))).filter((url) => !zkousene.has(url));
      for (const url of fronta) {
        zkousene.add(url);
        const robots = { obec: pruzkum.robotsObce ?? '', eobec: pruzkum.robotsEobec ?? '' };
        if (await polozka(`příloha ${zkousene.size}`, url, 'priloha', () => zpracovatPrilohu(p, url, robots))) souhrn.priloh += 1;
      }
    }
    const { robotsObce } = pruzkum;
    if (robotsObce !== null) await zdroj('hlavní stránka obce', () => zpracovatUvod(p, robotsObce));
    await zdroj('web Nezávislých', () => zpracovatNezavisle(p));

    const uklid = await krok('úklid', () => uklidit(p));
    souhrn.smazano = uklid.smazano;
    await krok('závěr', () => ukoncit(p, id, zacatek, souhrn, vPoradku, uklid.zastaveno));
    for (const [i, novinka] of (await krok('ke shrnutí', () => keShrnuti(p))).entries()) {
      await krok(`shrnutí ${i + 1}`, () => shrnout(p, novinka));
    }
    await krok('novinky', () => ohlasitNovinky(p));
    return souhrn;
  } catch (chyba) {
    await krok('chyba běhu', async () => {
      const text = hlaska(chyba);
      await p.db.prepare(`UPDATE beh_hlidace SET konec = ?2, stav = 'chyba', souhrn = ?3 WHERE id = ?1`).bind(id, p.ted(), JSON.stringify({ chyba: text })).run();
      // Stejnou chybu při každém běhu nehlásíme: jen když předchozí běh skončil dobře.
      const { results } = await p.db.prepare('SELECT stav FROM beh_hlidace WHERE id <> ?1 ORDER BY zacatek DESC LIMIT 1').bind(id).all<{ stav: string }>();
      if (results[0]?.stav !== 'chyba') await poslat(p, { ...prazdne(), chybaBehu: text });
    });
    throw chyba;
  }
}

async function zacit(p: Prostredi, id: string): Promise<string | null> {
  const ted = p.ted();
  const hranice = new Date(Date.parse(ted) - NEJDELSI_BEH_H * 3600 * 1000).toISOString();
  // Dva běhy najednou by si přepisovaly frontu. Podmínka a zápis jsou jeden příkaz, takže projde jen jeden.
  await p.db.prepare(`INSERT INTO beh_hlidace (id, zacatek, stav)
      SELECT ?1, ?2, 'bezi' WHERE NOT EXISTS (SELECT 1 FROM beh_hlidace WHERE stav = 'bezi' AND zacatek > ?3 AND id <> ?1)
      ON CONFLICT (id) DO NOTHING`).bind(id, ted, hranice).run();
  const { results } = await p.db.prepare('SELECT zacatek FROM beh_hlidace WHERE id = ?1').bind(id).all<{ zacatek: string }>();
  return results[0]?.zacatek ?? null;
}

function zpracovatUkol(p: Prostredi, ukol: Ukol, pruzkum: Pruzkum) {
  if (ukol.druh === 'clanek') return zpracovatClanek(p, ukol, pruzkum.robotsObce ?? '');
  if (ukol.druh === 'eobec') return zpracovatEobec(p, ukol, pruzkum.robotsEobec ?? '');
  return overitZmizele(p, ukol.url);
}

// U zmizelé stránky je řádek vždycky, typ se u známé položky nemění.
const typUkolu = (ukol: Ukol): TypZdroje => (ukol.druh === 'clanek' ? ukol.typ : ukol.druh === 'eobec' ? 'eobec' : 'stranka');

async function zapsatChybu(p: Prostredi, url: string, typ: TypZdroje, chyba: unknown) {
  await p.db.prepare(`INSERT INTO sledovany_zdroj (url, typ, stav, duvod, pokusu, posledni_pokus) VALUES (?1, ?2, 'nove', ?3, 1, ?4)
      ON CONFLICT (url) DO UPDATE SET pokusu = pokusu + 1, duvod = ?3, posledni_pokus = ?4`).bind(url, typ, hlaska(chyba), p.ted()).run();
}

async function frontaPriloh(p: Prostredi, pruzkum: Pruzkum) {
  const denPredem = new Date(Date.parse(p.ted()) - 24 * 3600 * 1000).toISOString();
  const { results } = await p.db
    .prepare(`SELECT url FROM sledovany_zdroj WHERE typ = 'priloha' AND (
        (znacka IS NULL AND (pokusu < ?1 OR ifnull(posledni_pokus, '') < ?2))
        OR (stav = 'duplicita' AND duplicita_url IN (SELECT url FROM sledovany_zdroj WHERE stav = 'ke-smazani')))
      ORDER BY cislo LIMIT ?3`)
    .bind(MAX_POKUSU, denPredem, MAX_PRILOH)
    .all<{ url: string }>();
  // Bez robots.txt webu se jeho soubory nestahují. Počkají na běh, kdy web odpoví.
  return results.map((r) => r.url).filter((url) => (url.includes('.e-obec.cz') ? pruzkum.robotsEobec : pruzkum.robotsObce) !== null);
}

export async function uklidit(p: Pick<Prostredi, 'db' | 'index' | 'ted'>, nejvys = MAX_SMAZANYCH): Promise<{ smazano: number; zastaveno: number }> {
  const { results } = await p.db
    .prepare(`SELECT z.url, d.id AS dokument FROM sledovany_zdroj z LEFT JOIN zdrojovy_dokument d ON d.url = z.url WHERE z.stav = 'ke-smazani'`)
    .all<{ url: string; dokument: string | null }>();
  const dokumentu = results.filter((r) => r.dokument).length;
  if (dokumentu > nejvys) return { smazano: 0, zastaveno: dokumentu };
  for (const { url } of results) {
    await p.index.smazatDokument(idDokumentu(url));
    await p.db.batch([
      // Stránka se stejným textem jako smazaná se příště zpracuje znovu a v indexu ji nahradí.
      p.db.prepare(`UPDATE sledovany_zdroj SET znacka = NULL WHERE duplicita_url = ?1 AND stav = 'duplicita'`).bind(url),
      p.db.prepare('DELETE FROM odkaz_zdroje WHERE rodic = ?1').bind(url),
      p.db.prepare(`UPDATE polozka_feedu SET stav = 'odstraneno', zmeneno = ?2 WHERE url = ?1`).bind(url, p.ted()),
      prikazZdroje(p.db, url, { stav: 'odstraneno', otisk: null, stazeno: null, potreba: null, potreba_od: null }),
    ]);
  }
  // Obrázek, který už není na žádné stránce, počítač číst nemusí.
  await p.db.prepare(`DELETE FROM sledovany_zdroj WHERE typ = 'obrazek' AND url NOT IN (SELECT cil FROM odkaz_zdroje)`).run();
  await p.index.uklidit();
  return { smazano: dokumentu, zastaveno: 0 };
}

// Rozhodnutí správce. Řízení soukromých osob uvolnit nejde, to je pravidlo projektu, ne pochybnost.
export async function uvolnit(db: Prostredi['db'], url: string) {
  const { results } = await db.prepare(`SELECT z.url FROM sledovany_zdroj z LEFT JOIN polozka_feedu f ON f.url = z.url
      WHERE z.url = ?1 AND z.stav <> 'vynechano' AND (z.stav = 'zadrzeno' OR f.stav = 'zadrzeno')`).bind(url).all();
  if (!results.length) return false;
  await db.prepare(`UPDATE sledovany_zdroj SET rozhodnuti = 'povoleno', znacka = NULL, pokusu = 0 WHERE url = ?1`).bind(url).run();
  return true;
}

// Víc shrnutí jeden běh nedělá, další novinky odejdou bez nich.
export const MAX_SHRNUTI_BEHU = 20;
const LIMIT_SHRNUTI_MS = 60_000;

async function keShrnuti(p: Prostredi) {
  const { results } = await p.db.prepare(`SELECT url, nazev, datum FROM polozka_feedu WHERE stav = 'zverejneno' AND ohlaseno IS NULL AND shrnuti IS NULL
      AND typ IN ('uredni-deska', 'rada', 'zastupitelstvo', 'rozhlas') ORDER BY datum DESC, url LIMIT ?1`).bind(MAX_SHRNUTI_BEHU).all<{ url: string; nazev: string; datum: string | null }>();
  return results.map(({ url, nazev, datum }) => ({ url, nazev, datum }));
}

// Nepovedené shrnutí zprávu nezdrží ani neshodí běh.
async function shrnout(p: Prostredi, { url, nazev, datum }: { url: string; nazev: string; datum: string | null }) {
  let casovac: ReturnType<typeof setTimeout> | undefined;
  try {
    const zdroj = await textPolozky(p.db, url);
    if (!zdroj) return;
    const limit = new Promise<never>((_, zamitnout) => { casovac = setTimeout(() => zamitnout(new Error('model neodpověděl včas')), LIMIT_SHRNUTI_MS); });
    // Rok zveřejnění platí jako doložený: ve skenu bývá zkomolený.
    const shrnuti = overitShrnuti(await Promise.race([p.generovat(zpravyShrnuti(nazev, zdroj)), limit]), `${nazev}\n${datum?.slice(0, 4) ?? ''}\n${zdroj}`);
    if (shrnuti) await p.db.prepare('UPDATE polozka_feedu SET shrnuti = ?2 WHERE url = ?1').bind(url, shrnuti).run();
  } catch (chyba) {
    console.error('Shrnutí se nepovedlo:', hlaska(chyba));
  } finally {
    clearTimeout(casovac);
  }
}

// Položka se může zveřejnit až v pozdějším běhu (čeká na přílohu, na správce). Proto rozhoduje značka u položky, ne čas,
// a zapíše se až po odeslání.
async function ohlasitNovinky(p: Prostredi) {
  try {
    const { results } = await p.db.prepare(`SELECT url, typ, nazev, shrnuti FROM polozka_feedu WHERE stav = 'zverejneno' AND ohlaseno IS NULL ORDER BY datum DESC, url`).all<Novinka>();
    const zprava = sestavitNovinky(results);
    if (!zprava) return;
    await p.upozornit(zprava);
    await p.db.prepare('UPDATE polozka_feedu SET ohlaseno = ?2 WHERE url IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(results.map((r) => r.url)), p.ted()).run();
  } catch (chyba) {
    console.error('Zpráva o novinkách se neodeslala, zkusí se při dalším běhu:', hlaska(chyba));
  }
}

const prazdne = (): Udalosti => ({ vypadky: [], obnoveno: [], zadrzeno: 0, naPocitac: 0, opakovaneChyby: 0, zastaveneMazani: 0 });

async function poslat(p: Prostredi, udalosti: Udalosti) {
  const zprava = sestavitUpozorneni(udalosti);
  if (!zprava) return true;
  try {
    await p.upozornit(zprava);
    return true;
  } catch (chyba) {
    // Databáze je aktuální, i když se zpráva neodeslala. Výpadek zdroje se ohlásí znovu při dalším běhu.
    console.error('Upozornění správci se neodeslalo:', hlaska(chyba));
    return false;
  }
}

async function ukoncit(p: Prostredi, id: string, zacatek: string, souhrn: Souhrn, vPoradku: string[], zastaveno: number) {
  const ted = p.ted();
  // Položka se zveřejní, až když jsou zpracované všechny její přílohy. Příloha, která opakovaně nejde stáhnout, ji nedrží:
  // do indexu se nedostala a název položky už pravidly prošel.
  await p.db.prepare(`UPDATE polozka_feedu SET stav = 'zverejneno' WHERE stav = 'zpracovava-se' AND NOT EXISTS (
      SELECT 1 FROM odkaz_zdroje o JOIN sledovany_zdroj z ON z.url = o.cil
      WHERE o.rodic = polozka_feedu.url AND o.druh = 'dokument' AND z.znacka IS NULL AND z.pokusu < ?1)`).bind(MAX_POKUSU).run();

  const { results: drivejsi } = await p.db.prepare('SELECT zdroj, upozorneno FROM vypadek_zdroje').all<{ zdroj: string; upozorneno: string | null }>();
  const obnoveno = drivejsi.filter((v) => vPoradku.includes(v.zdroj));
  await p.db.batch([
    p.db.prepare('DELETE FROM vypadek_zdroje WHERE zdroj IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(vPoradku)),
    ...Object.entries(souhrn.selhalo).map(([zdroj, chyba]) => p.db
      .prepare(`INSERT INTO vypadek_zdroje (zdroj, od, neuspechu, chyba) VALUES (?1, ?2, 1, ?3)
        ON CONFLICT (zdroj) DO UPDATE SET neuspechu = neuspechu + 1, chyba = ?3`).bind(zdroj, zacatek, chyba)),
  ]);
  const { results: vypadky } = await p.db
    .prepare('SELECT zdroj, od, chyba FROM vypadek_zdroje WHERE neuspechu >= ?1 AND upozorneno IS NULL')
    .bind(NEUSPECHU_DO_UPOZORNENI)
    .all<{ zdroj: string; od: string; chyba: string }>();
  const pocet = async (sql: string, ...hodnoty: unknown[]) => (await p.db.prepare(sql).bind(...hodnoty).all<{ pocet: number }>()).results[0].pocet;
  const { results: [minuly] } = await p.db
    .prepare(`SELECT souhrn FROM beh_hlidace WHERE id <> ?1 AND stav = 'hotovo' ORDER BY zacatek DESC LIMIT 1`).bind(id).all<{ souhrn: string }>();
  const minuleZastaveno = minuly ? Number((JSON.parse(minuly.souhrn) as { zastaveno?: number }).zastaveno ?? 0) : 0;
  const odeslano = await poslat(p, {
    vypadky,
    obnoveno: obnoveno.filter((v) => v.upozorneno).map((v) => v.zdroj),
    zadrzeno: await pocet(`SELECT count(*) AS pocet FROM polozka_feedu WHERE stav = 'zadrzeno' AND zmeneno >= ?1 AND ifnull(duvod, '') <> 'řízení soukromé osoby'`, zacatek),
    naPocitac: await pocet('SELECT count(*) AS pocet FROM sledovany_zdroj WHERE potreba IS NOT NULL AND potreba_od >= ?1', zacatek),
    opakovaneChyby: await pocet('SELECT count(*) AS pocet FROM sledovany_zdroj WHERE pokusu = ?1 AND posledni_pokus >= ?2', MAX_POKUSU, zacatek),
    zastaveneMazani: zastaveno === minuleZastaveno ? 0 : zastaveno,
  });
  if (odeslano && vypadky.length) {
    await p.db.prepare('UPDATE vypadek_zdroje SET upozorneno = ?2 WHERE zdroj IN (SELECT value FROM json_each(?1))')
      .bind(JSON.stringify(vypadky.map((v) => v.zdroj)), ted).run();
  }
  await p.db.batch([
    p.db.prepare(`UPDATE beh_hlidace SET konec = ?2, stav = 'hotovo', souhrn = ?3 WHERE id = ?1`).bind(id, p.ted(), JSON.stringify({ ...souhrn, zastaveno })),
    p.db.prepare(`DELETE FROM beh_hlidace WHERE zacatek < ?1`).bind(new Date(Date.parse(ted) - 90 * 24 * 3600 * 1000).toISOString()),
  ]);
}
