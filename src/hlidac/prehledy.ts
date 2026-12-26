// Zdroje, které nemají v sitemapě obce datum změny: hlavní stránka obce a web Nezávislých. Čtou se při každém běhu
// a do indexu se zapíše jen to, co se změnilo.
import { precistKarty } from '../../nastroje/index/karty';
import { WEB_NEZAVISLYCH, WEB_OBCE } from '../../nastroje/index/nastaveni';
import { odkazyPodkladu, precistPodklad, precistTlampac } from '../../nastroje/index/nezavisli';
import { sha1 } from '../../nastroje/index/prilohy';
import { dokumentKarty, dokumentPodkladu, dokumentTlampace, dokumentUvodu, idDokumentu, textObrazku, type NovyDokument } from '../../nastroje/index/sestaveni';
import { precistRobots } from '../../nastroje/index/sit';
import { castiUvodu, precistUvod, type PolozkaTextuUvodu, type PolozkaUvodu } from '../../nastroje/index/uvod';
import { stahnoutText } from './pruzkum';
import type { Prostredi } from './typy';
import { nacistZdroj, prevedeneTexty, prikazZdroje } from './uloziste';
import { ulozitDokument } from './zpracovani';

// Plakáty a oznámení na hlavní stránce. Nadpis, datum a text plakátu bere ze zpracovaných aktualit.
export async function zpracovatUvod(p: Prostredi, robots: string) {
  const adresa = `${WEB_OBCE}/`;
  if (!precistRobots(robots)(adresa)) return;
  const uvod = precistUvod(await stahnoutText(p, adresa), adresa);
  const spojit = async (polozky: PolozkaUvodu[]) => {
    const clanky: PolozkaTextuUvodu[] = [];
    for (const { url } of polozky) {
      const zdroj = await nacistZdroj(p.db, url);
      if (!zdroj?.nazev || ['vynechano', 'zadrzeno', 'ke-smazani', 'odstraneno'].includes(zdroj.stav)) continue;
      const { results } = await p.db.prepare(`SELECT cil FROM odkaz_zdroje WHERE rodic = ?1 AND druh = 'obrazek' ORDER BY poradi`).bind(url).all<{ cil: string }>();
      const texty: string[] = [];
      for (const { cil } of results) {
        const text = textObrazku((await prevedeneTexty(p.db, cil, 'ocr')).get(0) ?? null);
        if (text) texty.push(text);
      }
      clanky.push({ url, nazev: zdroj.nazev, zverejneno: zdroj.datum, plakat: texty.length ? texty.join('\n') : null });
    }
    return clanky;
  };
  const plakaty = await spojit(uvod.pozvanky);
  const oznameni = await spojit(uvod.oznameni);
  const ted = p.ted();
  const casti = castiUvodu(ted, [...plakaty, ...oznameni.filter((o) => o.plakat)], oznameni.filter((o) => !o.plakat));
  // Změněná šablona webu by dala prázdno. V indexu pak zůstane poslední známá podoba.
  if (!casti.length) throw new Error('Na hlavní stránce obce nejsou pozvánky ani oznámení.');
  await ulozitDokument(p, dokumentUvodu(ted, casti));
}

// Karty projektů, Tlampač a podklady. Změna se pozná podle otisku obsahu, ne celé stránky.
export async function zpracovatNezavisle(p: Prostredi) {
  const jePovoleno = precistRobots(await stahnoutText(p, `${WEB_NEZAVISLYCH}/robots.txt`));
  const ted = p.ted();
  const nactene: { zdroj: string; otisk: string; dokumenty: NovyDokument[] }[] = [];
  const pridat = (zdroj: string, obsah: unknown, dokumenty: NovyDokument[]) => {
    if (!dokumenty.length) throw new Error(`${zdroj} nemá čitelný obsah.`);
    nactene.push({ zdroj, otisk: sha1(JSON.stringify(obsah)), dokumenty });
  };

  const domu = `${WEB_NEZAVISLYCH}/`;
  if (jePovoleno(domu)) {
    const karty = precistKarty(await stahnoutText(p, domu));
    pridat(domu, karty, karty.map((k) => dokumentKarty(k, ted)));
  }
  const tlampac = `${WEB_NEZAVISLYCH}/tlampac`;
  if (jePovoleno(tlampac)) {
    const prispevky = precistTlampac(await stahnoutText(p, tlampac));
    pridat(tlampac, prispevky, prispevky.map((x) => dokumentTlampace(x, ted)));
  }
  const rozcestnik = `${WEB_NEZAVISLYCH}/podklady/`;
  if (jePovoleno(rozcestnik)) {
    for (const url of odkazyPodkladu(await stahnoutText(p, rozcestnik), rozcestnik)) {
      if (!jePovoleno(url)) continue;
      const podklad = precistPodklad(await stahnoutText(p, url));
      pridat(url, podklad, podklad ? [dokumentPodkladu(url, podklad, ted)] : []);
    }
  }

  for (const { zdroj, otisk, dokumenty } of nactene) {
    if ((await nacistZdroj(p.db, zdroj))?.znacka === otisk) continue;
    for (const novy of dokumenty) await ulozitDokument(p, novy);
    await prikazZdroje(p.db, zdroj, { typ: 'nezavisli', znacka: otisk, stav: 'zpracovano', stazeno: ted, posledni_pokus: ted }).run();
  }
  // Všechny stránky odpověděly a mají obsah, takže co v nich není, tým stáhl z webu.
  const platne = new Set(nactene.flatMap((n) => n.dokumenty.map((d) => idDokumentu(d.dokument.url))));
  const { results } = await p.db.prepare(`SELECT id FROM zdrojovy_dokument WHERE web = 'nezavisli-prisovice.cz'`).all<{ id: string }>();
  for (const { id } of results) if (!platne.has(id)) await p.index.smazatDokument(id);
}
