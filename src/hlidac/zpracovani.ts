// Zpracování jedné položky: stránky, aktuality, záznamu úřední desky nebo přílohy. Každá funkce jde bezpečně zopakovat.
// Značka změny se zapisuje až nakonec, takže přerušená položka se při dalším běhu zpracuje znovu.
import { createHash } from 'node:crypto';
import { textMarkdownu } from '../../nastroje/index/nezavisli';
import { OKNO_OD, OKNO_OD_MESIC, VYPISOVE_STRANKY, WEB_EOBEC, WEB_OBCE } from '../../nastroje/index/nastaveni';
import { formatPrilohy, mesicNahrani } from '../../nastroje/index/prilohy';
import {
  cistObrazky,
  datumClanku,
  dokumentClanku,
  dokumentPdf,
  dokumentWordu,
  idDokumentu,
  oznaceniOcr,
  podkladPrilohy,
  sestavitDokument,
  textObrazku,
  vybratRodice,
  type NovyDokument,
  type RodicPrilohy,
} from '../../nastroje/index/sestaveni';
import { precistRobots } from '../../nastroje/index/sit';
import { posouditText, posouditZaznam, type Posudek } from '../../nastroje/index/soukromi';
import { rozebratClanek, type TypPolozky } from '../../nastroje/index/wordpress';
import { hlavickaUseku } from '../lib/odpovedi/zdroje';
import type { Usek } from '../lib/odpovedi/typy';
import { dekodovat, znackaClanku, znackaEobec, type Ukol } from './pruzkum';
import type { Prostredi, TypPolozkyFeedu, Zdroj } from './typy';
import { nacistZdroj, prevedeneTexty, prikazFeedu, prikazyOdkazu, prikazZdroje, type OdkazNaCil } from './uloziste';

// Worker má 128 MB paměti a PDF se čte celé. Větší soubor zpracuje počítač.
export const MAX_SOUBORU_B = 12 * 1024 * 1024;

const sha256 = (text: string) => createHash('sha256').update(text).digest('hex');
const vstupVektoru = (u: Usek) => `${u.hlavicka}\n${u.text}`;

// Zapíše dokument do indexu. Stejný text pod jinou adresou zůstane v indexu jen jednou.
export async function ulozitDokument(p: Prostredi, novy: NovyDokument): Promise<{ duplicita: string | null }> {
  const { dokument, useky } = sestavitDokument(novy);
  const { results } = await p.db
    .prepare(`SELECT d.url FROM zdrojovy_dokument d LEFT JOIN sledovany_zdroj z ON z.url = d.url
      WHERE d.otisk = ?1 AND d.url <> ?2 AND ifnull(z.stav, '') <> 'ke-smazani' LIMIT 1`)
    .bind(dokument.otisk, dokument.url)
    .all<{ url: string }>();
  if (results.length) {
    await p.index.smazatDokument(dokument.id);
    return { duplicita: results[0].url };
  }
  await p.index.vymenitDokument(dokument, useky, (zmenene) => p.vektory(zmenene.map(vstupVektoru)));
  return { duplicita: null };
}

export function typPolozky(typ: TypPolozky | 'eobec', nazev: string, kategorie: readonly string[]): TypPolozkyFeedu {
  if (typ === 'stranka') return 'stranka';
  if (typ === 'aktualita') return kategorie.includes('hlaseni-obecniho-rozhlasu') ? 'rozhlas' : 'aktualita';
  if (!/^\s*zápis\b/i.test(nazev)) return 'uredni-deska';
  if (/zastupitelstv/i.test(nazev)) return 'zastupitelstvo';
  return /\brady\b/i.test(nazev) ? 'rada' : 'uredni-deska';
}

const jeNaWebu = (url: string, web: string) => new URL(url).hostname === new URL(web).hostname;

export async function zpracovatClanek(p: Prostredi, ukol: Extract<Ukol, { druh: 'clanek' }>, robots: string) {
  const { url, typ, lastmod, rest } = ukol;
  const znacka = znackaClanku(lastmod);
  const ted = p.ted();
  const puvodni = await nacistZdroj(p.db, url);
  const jenStav = (stav: Zdroj['stav'], duvod: string | null = null) =>
    prikazZdroje(p.db, url, { typ, znacka, stav, duvod, pokusu: 0, posledni_pokus: ted }).run();

  if (VYPISOVE_STRANKY.has(url)) return jenStav('vypis');
  if (!precistRobots(robots)(url)) return jenStav('robots');
  // Co se naposledy změnilo před začátkem okna, nemohlo být v okně zveřejněné.
  if (typ !== 'stranka' && lastmod && lastmod.slice(0, 10) < OKNO_OD) return jenStav('mimo-okno');

  const odpoved = await p.stahovac.stahnout(url);
  if (odpoved.status === 404 || odpoved.status === 410) return oznacitKeSmazani(p, url);
  if (odpoved.status !== 200) throw new Error(`HTTP ${odpoved.status}`);
  const clanek = rozebratClanek(dekodovat(odpoved.bajty), url);
  if (!clanek) {
    // Známá stránka bez článku je spíš porucha webu než smazaný obsah. Zůstane, co v indexu je.
    if (puvodni && await p.index.nacistDokument(idDokumentu(url))) throw new Error('Na stránce chybí článek.');
    return jenStav('bez-obsahu');
  }
  const datum = datumClanku({ typ, clanek, rest });
  if (typ !== 'stranka' && (!datum || datum < OKNO_OD)) return jenStav('mimo-okno');

  const obrazky = cistObrazky(clanek, typ, url) ? clanek.obrazky.filter((o) => jeNaWebu(o, WEB_OBCE)) : [];
  const zObrazku: string[] = [];
  const cekajiciObrazky: string[] = [];
  for (const obrazek of obrazky) {
    const surovy = (await prevedeneTexty(p.db, obrazek, 'ocr')).get(0);
    if (surovy === undefined) cekajiciObrazky.push(obrazek);
    const text = textObrazku(surovy ?? null);
    if (text) zObrazku.push(text);
  }
  const text = [clanek.text, ...zObrazku].join('\n');
  let posudek: Posudek = posouditZaznam({ typ, nazev: clanek.nazev, kategorie: clanek.kategorie, text });
  if (posudek.vysledek === 'nejiste' && puvodni?.rozhodnuti === 'povoleno') posudek = { vysledek: 'v-poradku' };

  let stav: Zdroj['stav'];
  let duplicita: string | null = null;
  if (posudek.vysledek === 'soukrome') {
    stav = 'vynechano';
    await p.index.smazatDokument(idDokumentu(url));
  } else if (posudek.vysledek === 'nejiste') {
    // Do indexu se nová podoba nedostane. Dříve zveřejněná zůstane, dokud správce nerozhodne.
    stav = 'zadrzeno';
  } else {
    const novy = dokumentClanku({ url, typ, clanek, rest, lastmod, stazeno: ted, zObrazku });
    if (novy) {
      ({ duplicita } = await ulozitDokument(p, novy));
      stav = duplicita ? 'duplicita' : 'zpracovano';
    } else {
      await p.index.smazatDokument(idDokumentu(url));
      stav = cekajiciObrazky.length ? 'ceka-na-pocitac' : 'obalka';
    }
  }

  const otisk = sha256(JSON.stringify([clanek.nazev, text, clanek.dokumenty]));
  const odkazy: OdkazNaCil[] = [
    ...clanek.dokumenty.map((d) => ({ url: d.url, druh: 'dokument' as const, text: d.text })),
    ...obrazky.map((o) => ({ url: o, druh: 'obrazek' as const, text: '' })),
  ];
  const vPoradku = posudek.vysledek === 'v-poradku';
  const zmena = !puvodni || puvodni.otisk !== otisk;
  await p.db.batch([
    prikazZdroje(p.db, url, {
      typ, znacka, stav, duvod: posudek.vysledek === 'v-poradku' ? null : posudek.duvod, nazev: clanek.nazev, datum, kategorie: clanek.kategorie.join(' '),
      priloh: clanek.dokumenty.filter((d) => formatPrilohy(d.url)).length, otisk, duplicita_url: duplicita, stazeno: ted, pokusu: 0, posledni_pokus: ted,
    }),
    ...prikazyOdkazu(p.db, url, odkazy),
    // Plakát nebo pozvánku přečte počítač. U zadržené položky se nic nečte.
    ...(vPoradku ? cekajiciObrazky.map((o) => p.db.prepare(`INSERT OR IGNORE INTO sledovany_zdroj (url, typ, stav, potreba, potreba_od) VALUES (?1, 'obrazek', 'ceka-na-pocitac', 'ocr', ?2)`).bind(o, ted)) : []),
    // Stálá stránka patří do feedu, jen když se obsah opravdu změnil.
    ...(zmena || typ !== 'stranka' ? [prikazFeedu(p.db, {
      url,
      typ: typPolozky(typ, clanek.nazev, clanek.kategorie),
      nazev: clanek.nazev,
      datum: typ === 'stranka' ? rest?.modified.slice(0, 10) ?? lastmod?.slice(0, 10) ?? ted.slice(0, 10) : datum,
      stav: vPoradku ? 'zpracovava-se' : 'zadrzeno',
      znamaDrive: typ === 'stranka' && Boolean(puvodni) && puvodni?.stav !== 'nove',
      duvod: posudek.vysledek === 'v-poradku' ? null : posudek.duvod,
    }, ted, zmena && Boolean(puvodni?.otisk))] : []),
  ]);
}

// Dokument staré úřední desky. Název a data dává výpis, soubor se zpracuje jako každá jiná příloha.
export async function zpracovatEobec(p: Prostredi, ukol: Extract<Ukol, { druh: 'eobec' }>, robots: string) {
  const { url, nazev, vyveseno, sejmuto, stranka } = ukol;
  const ted = p.ted();
  const puvodni = await nacistZdroj(p.db, url);
  const zaklad = { typ: 'eobec', znacka: znackaEobec(ukol), nazev, datum: vyveseno, kategorie: stranka, priloh: 1, pokusu: 0, posledni_pokus: ted } as const;
  if (!((vyveseno ?? '') >= OKNO_OD || (sejmuto ?? '') >= ted.slice(0, 10))) return prikazZdroje(p.db, url, { ...zaklad, stav: 'mimo-okno' }).run();
  if (!precistRobots(robots)(url)) return prikazZdroje(p.db, url, { ...zaklad, stav: 'robots' }).run();
  let posudek = posouditZaznam({ typ: 'uredni-deska', nazev, kategorie: [], text: '' });
  if (posudek.vysledek === 'nejiste' && puvodni?.rozhodnuti === 'povoleno') posudek = { vysledek: 'v-poradku' };
  const feed = (stav: 'zpracovava-se' | 'zadrzeno', duvod: string | null) =>
    prikazFeedu(p.db, { url, typ: typPolozky('eobec', nazev, []), nazev, datum: vyveseno, stav, duvod }, ted, Boolean(puvodni) && puvodni?.nazev !== nazev);
  // Adresa souboru se zná až po přesměrování. Známý dokument se kvůli tomu znovu nestahuje.
  const { results } = await p.db.prepare('SELECT cil AS url FROM odkaz_zdroje WHERE rodic = ?1').bind(url).all<{ url: string }>();
  let cil = results[0]?.url;
  if (!cil && posudek.vysledek === 'v-poradku') {
    const odpoved = await p.stahovac.stahnout(url, {}, MAX_SOUBORU_B);
    if (odpoved.status !== 200) throw new Error(`HTTP ${odpoved.status}`);
    cil = odpoved.adresa;
  }
  await p.db.batch([
    prikazZdroje(p.db, url, {
      ...zaklad,
      stav: posudek.vysledek === 'soukrome' ? 'vynechano' : posudek.vysledek === 'nejiste' ? 'zadrzeno' : 'zpracovano',
      duvod: posudek.vysledek === 'v-poradku' ? null : posudek.duvod,
      stazeno: ted,
    }),
    ...(cil ? prikazyOdkazu(p.db, url, [{ url: cil, druh: 'dokument', text: '' }]) : []),
    posudek.vysledek === 'v-poradku' ? feed('zpracovava-se', null) : feed('zadrzeno', posudek.duvod),
  ]);
}

// Dokument i jeho přílohy z indexu zmizí až na konci běhu (úklid), aby je do té doby mohla nahradit stejná kopie odjinud.
export async function oznacitKeSmazani(p: Prostredi, url: string) {
  await p.db.batch([
    prikazZdroje(p.db, url, { stav: 'ke-smazani', posledni_pokus: p.ted() }),
    p.db.prepare(`UPDATE sledovany_zdroj SET znacka = NULL, pokusu = 0 WHERE typ = 'priloha' AND url IN (SELECT cil FROM odkaz_zdroje WHERE rodic = ?1)`).bind(url),
  ]);
}

export async function overitZmizele(p: Prostredi, url: string) {
  // Stará deska vypisuje všechno, co má. Co na ní není, zmizelo.
  if (jeNaWebu(url, WEB_EOBEC)) return oznacitKeSmazani(p, url);
  const odpoved = await p.stahovac.stahnout(url);
  const presunuto = odpoved.status === 200 && new URL(odpoved.adresa).pathname !== new URL(url).pathname;
  if (odpoved.status === 404 || odpoved.status === 410 || presunuto) return oznacitKeSmazani(p, url);
  if (odpoved.status !== 200) throw new Error(`HTTP ${odpoved.status}`);
  await prikazZdroje(p.db, url, { znacka: 'mimo-sitemapu', pokusu: 0, posledni_pokus: p.ted() }).run();
}

interface RadekRodice {
  url: string;
  typ: 'stranka' | 'aktualita' | 'uredni-deska' | 'eobec';
  stav: Zdroj['stav'];
  nazev: string;
  datum: string | null;
  kategorie: string;
  priloh: number;
  rozhodnuti: string | null;
  text: string;
}

export async function zpracovatPrilohu(p: Prostredi, url: string, robots: { obec: string; eobec: string }) {
  const ted = p.ted();
  const id = idDokumentu(url);
  const zdroj = await nacistZdroj(p.db, url);
  if (!zdroj) return;
  const { results: rodice } = await p.db
    .prepare(`SELECT z.url, z.typ, z.stav, ifnull(z.nazev, '') AS nazev, z.datum, z.kategorie, z.priloh, z.rozhodnuti, o.text
      FROM odkaz_zdroje o JOIN sledovany_zdroj z ON z.url = o.rodic
      WHERE o.cil = ?1 AND z.stav NOT IN ('ke-smazani', 'odstraneno') ORDER BY z.cislo`)
    .bind(url)
    .all<RadekRodice>();
  const hotovo = (zmena: Parameters<typeof prikazZdroje>[2]) =>
    prikazZdroje(p.db, url, { znacka: 'hotovo', duvod: null, pokusu: 0, posledni_pokus: ted, ...zmena }).run();

  if (!rodice.length) return hotovo({ stav: 'ke-smazani' });
  // Ze starého webu se berou jen dokumenty jeho úřední desky, ne odkazy na jeho staré stránky.
  const naEobci = jeNaWebu(url, WEB_EOBEC) && rodice.some((r) => r.typ === 'eobec');
  if (!naEobci && !jeNaWebu(url, WEB_OBCE)) return hotovo({ stav: 'cizi-domena' });
  const format = formatPrilohy(url);
  if (!format) return hotovo({ stav: 'jiny-format' });
  const verejni = rodice.filter((r) => r.stav !== 'vynechano' && r.stav !== 'zadrzeno');
  if (!verejni.length) {
    if (rodice.some((r) => r.stav === 'zadrzeno')) return hotovo({ stav: 'zadrzeno', duvod: 'zadržená stránka' });
    await p.index.smazatDokument(id);
    return hotovo({ stav: 'vynechano', duvod: 'řízení soukromé osoby', potreba: null, potreba_od: null });
  }
  // Přílohy stálých stránek se berou celé, ostatní podle měsíce nahrání v adrese.
  const mesic = mesicNahrani(url);
  const vOkne = naEobci || verejni.some((r) => r.typ === 'stranka') || (mesic ? mesic >= OKNO_OD_MESIC : verejni.some((r) => (r.datum ?? '') >= OKNO_OD));
  if (!vOkne) return hotovo({ stav: 'mimo-okno' });
  if (!precistRobots(naEobci ? robots.eobec : robots.obec)(url)) return hotovo({ stav: 'robots' });

  const rodic = vybratRodice(verejni.map((r): RodicPrilohy => ({
    url: r.typ === 'eobec' ? r.kategorie : r.url,
    typ: r.typ === 'eobec' ? 'uredni-deska' : r.typ,
    nazev: r.nazev,
    datum: r.datum,
    pocetPriloh: r.priloh,
    textOdkazu: r.text,
  })))!;

  // Soubor pod stejnou adresou WordPress nemění. Známému dokumentu se jen srovná název a datum podle stránky.
  const stary = await p.index.nacistDokument(id);
  if (stary && zdroj.stazeno) {
    const podklad = podkladPrilohy(url, rodic, stary.dokument.stazeno);
    const dokument = { ...stary.dokument, ...podklad, nazev: podklad.nazev + oznaceniOcr(stary.dokument.nazev) };
    const useky = stary.useky.map((u) => ({ ...u, hlavicka: hlavickaUseku(dokument, u.strana) }));
    await p.index.vymenitDokument(dokument, useky, (zmenene) => p.vektory(zmenene.map(vstupVektoru)));
    // Dokument v indexu zůstává, ale do feedu se stránka s podezřelou přílohou sama nedostane.
    const posudek = posouditText(stary.useky.map((u) => u.text).join('\n'));
    const povoleno = zdroj.rozhodnuti === 'povoleno' || verejni.some((r) => r.rozhodnuti === 'povoleno');
    if (posudek.vysledek !== 'v-poradku' && !povoleno) await feedPrilohy(p, url, verejni, podklad.nazev, posudek.duvod, ted);
    return hotovo({ stav: 'zpracovano' });
  }
  // Známá příloha bez dokumentu: sken bez textu, nebo kopie jiného dokumentu, který v indexu dál je.
  if (zdroj.stazeno && !stary && zdroj.stav !== 'duplicita' && zdroj.stav !== 'zadrzeno' && zdroj.stav !== 'vynechano') return hotovo({});
  if (zdroj.stazeno && zdroj.duplicita_url) {
    const { results } = await p.db
      .prepare(`SELECT 1 AS je FROM zdrojovy_dokument d LEFT JOIN sledovany_zdroj z ON z.url = d.url WHERE d.url = ?1 AND ifnull(z.stav, '') <> 'ke-smazani'`)
      .bind(zdroj.duplicita_url)
      .all();
    if (results.length) return hotovo({ stav: 'duplicita' });
  }

  const podklad = podkladPrilohy(url, rodic, ted);
  // Soubor, který cloud nepřečte, se jen označí. Dřívější text v indexu zůstává beze změny.
  const naPocitac = (potreba: 'ocr' | 'word' | 'pdf', duvod: string) =>
    hotovo({ stav: stary ? 'zpracovano' : 'ceka-na-pocitac', potreba, potreba_od: zdroj.potreba_od ?? ted, duvod, stazeno: ted });
  const stahnout = async () => {
    const odpoved = await p.stahovac.stahnout(url, {}, MAX_SOUBORU_B);
    if (odpoved.status !== 200 && odpoved.status !== 404 && odpoved.status !== 410) throw new Error(`HTTP ${odpoved.status}`);
    return odpoved;
  };

  let novy: NovyDokument | null;
  let chybiOcr = 0;
  if (format === 'word') {
    const zPocitace = (await prevedeneTexty(p.db, url, 'word')).get(0);
    if (zPocitace !== undefined) {
      novy = dokumentWordu(podklad, zPocitace);
    } else {
      if (/\.doc$/i.test(new URL(url).pathname)) return naPocitac('word', 'starý formát .doc');
      const soubor = await stahnout();
      if (soubor.status !== 200) return hotovo({ stav: 'chyba', duvod: `HTTP ${soubor.status}` });
      if (soubor.prilisVelke) return naPocitac('word', 'příliš velký soubor');
      const markdown = await p.naMarkdown(decodeURIComponent(new URL(url).pathname.split('/').at(-1) ?? 'soubor'), soubor.bajty);
      if (markdown === null) return naPocitac('word', 'převod v cloudu selhal');
      novy = dokumentWordu(podklad, textMarkdownu(markdown.split(/\r?\n/)));
    }
  } else {
    const zPocitace = await prevedeneTexty(p.db, url, 'pdf');
    let strany = [...zPocitace].map(([strana, text]) => ({ strana, text }));
    if (!strany.length) {
      const soubor = await stahnout();
      if (soubor.status !== 200) return hotovo({ stav: 'chyba', duvod: `HTTP ${soubor.status}` });
      if (soubor.prilisVelke || soubor.bajty.byteLength > MAX_SOUBORU_B) return naPocitac('pdf', 'příliš velký soubor');
      try {
        strany = await p.textPdf(soubor.bajty);
      } catch {
        return naPocitac('pdf', 'PDF v cloudu nejde přečíst');
      }
    }
    const vysledek = dokumentPdf(podklad, strany, await prevedeneTexty(p.db, url, 'ocr'));
    novy = vysledek.novy;
    chybiOcr = vysledek.chybiOcr.length;
    // Text ze skenu, který už v indexu je, se neúplnou podobou nepřepíše.
    if (chybiOcr && stary && oznaceniOcr(stary.dokument.nazev)) return naPocitac('ocr', `${chybiOcr} stran bez textu`);
  }

  const potreba = chybiOcr
    ? { potreba: 'ocr' as const, potreba_od: zdroj.potreba_od ?? ted, duvod: `${chybiOcr} stran bez textu` }
    : { potreba: null, potreba_od: null };
  if (!novy) {
    // Sken: do zpracování na počítači má feed jen název a odkaz.
    await feedPrilohy(p, url, verejni, podklad.nazev, null, ted);
    return hotovo({ stav: chybiOcr ? 'ceka-na-pocitac' : 'bez-textu', stazeno: ted, ...potreba });
  }
  let posudek = posouditText(novy.casti.map((c) => c.text).join('\n'));
  if (posudek.vysledek !== 'v-poradku' && (zdroj.rozhodnuti === 'povoleno' || verejni.some((r) => r.rozhodnuti === 'povoleno'))) posudek = { vysledek: 'v-poradku' };
  await feedPrilohy(p, url, verejni, podklad.nazev, posudek.vysledek === 'v-poradku' ? null : posudek.duvod, ted);
  if (posudek.vysledek !== 'v-poradku') return hotovo({ stav: 'zadrzeno', stazeno: ted, ...potreba, duvod: posudek.duvod });
  const { duplicita } = await ulozitDokument(p, novy);
  await hotovo({ stav: duplicita ? 'duplicita' : 'zpracovano', duplicita_url: duplicita, stazeno: ted, ...potreba });
}

// Příloha aktuality nebo úřední desky patří k její položce ve feedu. Podezřelá příloha zadrží i ji. Dokument na stálé
// stránce je samostatná položka.
async function feedPrilohy(p: Prostredi, url: string, rodice: RadekRodice[], nazev: string, zadrzet: string | null, ted: string) {
  const clanky = rodice.filter((r) => r.typ !== 'stranka');
  if (clanky.length) {
    if (!zadrzet) return;
    await p.db
      .prepare(`UPDATE polozka_feedu SET stav = 'zadrzeno', duvod = ?2 WHERE url IN (SELECT value FROM json_each(?1))`)
      .bind(JSON.stringify(clanky.map((r) => r.url)), `příloha: ${zadrzet}`)
      .run();
    return;
  }
  const mesic = mesicNahrani(url);
  await prikazFeedu(p.db, { url, typ: 'dokument', nazev, datum: mesic ? `${mesic}-01` : ted.slice(0, 10), stav: zadrzet ? 'zadrzeno' : 'zverejneno', duvod: zadrzet }, ted, false).run();
}

