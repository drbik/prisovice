// Příkazy správce pro hlídání webu, dokud nevznikne správa v rozhraní (krok 3 návrhu). Pracují s ostrou databází.
//   npm run hlidac -- stav                 poslední běhy, výpadky a co čeká na počítač
//   npm run hlidac -- zadrzene             zadržené položky a důvod
//   npm run hlidac -- uvolnit <adresa>     položku i její přílohy zveřejní při nejbližším běhu
//   npm run hlidac -- smazat-zmizele       smaže dokumenty, u kterých hlídač hromadné mazání zastavil
import { vytvorIndexCloudflare } from '../src/lib/odpovedi/cloudflare';
import { uklidit, uvolnit } from '../src/hlidac/beh';
import { pripojitCloudflare } from './index/cloudflare';

const [prikaz, adresa] = process.argv.slice(2);
const { env: { DB: db, VECTORIZE }, ukoncit } = await pripojitCloudflare();
const vypsat = async (nadpis: string, sql: string) => {
  const { results } = await db.prepare(sql).all();
  console.log(`\n${nadpis} (${results.length})`);
  for (const r of results) console.log(`  ${Object.values(r).filter((h) => h !== null && h !== '').join(' · ')}`);
};
try {
  if (prikaz === 'stav') {
    await vypsat('Poslední běhy', 'SELECT zacatek, konec, stav, souhrn FROM beh_hlidace ORDER BY zacatek DESC LIMIT 5');
    await vypsat('Výpadky', 'SELECT zdroj, od, neuspechu, chyba FROM vypadek_zdroje');
    await vypsat('Čeká na počítač', 'SELECT potreba, url, duvod FROM sledovany_zdroj WHERE potreba IS NOT NULL');
    await vypsat('Opakované chyby', 'SELECT pokusu, url, duvod FROM sledovany_zdroj WHERE pokusu >= 5');
  } else if (prikaz === 'zadrzene') {
    await vypsat('Zadržené položky', `SELECT datum, duvod, url FROM polozka_feedu WHERE stav = 'zadrzeno' AND duvod <> 'řízení soukromé osoby' ORDER BY datum DESC`);
  } else if (prikaz === 'uvolnit' && adresa) {
    console.log(await uvolnit(db, adresa) ? 'Uvolněno, zveřejní se při nejbližším běhu.' : 'Taková zadržená položka v databázi není.');
  } else if (prikaz === 'smazat-zmizele') {
    const { smazano } = await uklidit({ db, index: vytvorIndexCloudflare(db, VECTORIZE), ted: () => new Date().toISOString() }, Infinity);
    console.log(`Smazáno ${smazano} dokumentů.`);
  } else {
    console.log('Příkazy: stav | zadrzene | uvolnit <adresa> | smazat-zmizele');
    process.exitCode = 1;
  }
} finally {
  await ukoncit();
}
