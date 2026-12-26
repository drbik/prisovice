import type { PrikazD1, VazbaD1 } from '../lib/odpovedi/cloudflare';
import type { StavPolozkyFeedu, TypPolozkyFeedu, Zdroj } from './typy';

const SLOUPCE = ['typ', 'znacka', 'stav', 'duvod', 'nazev', 'datum', 'kategorie', 'priloh', 'otisk', 'duplicita_url', 'potreba', 'potreba_od',
  'stazeno', 'pokusu', 'posledni_pokus'] as const;

export type ZmenaZdroje = Partial<Omit<Zdroj, 'url' | 'rozhodnuti'>>;

// Zapíše jen uvedené sloupce, ostatní nechá. Nový řádek musí mít typ.
export function prikazZdroje(db: VazbaD1, url: string, zmena: ZmenaZdroje): PrikazD1 {
  const sloupce = SLOUPCE.filter((s) => zmena[s] !== undefined);
  const hodnoty = sloupce.map((s) => zmena[s]);
  if (!zmena.typ) {
    return db.prepare(`UPDATE sledovany_zdroj SET ${sloupce.map((s, i) => `${s} = ?${i + 2}`).join(', ')} WHERE url = ?1`).bind(url, ...hodnoty);
  }
  const vlozit = zmena.stav ? sloupce : [...sloupce, 'stav'];
  return db.prepare(`INSERT INTO sledovany_zdroj (url, ${vlozit.join(', ')})
      VALUES (?1, ${sloupce.map((_, i) => `?${i + 2}`).join(', ')}${zmena.stav ? '' : ", 'nove'"})
      ON CONFLICT (url) DO UPDATE SET ${sloupce.map((s, i) => `${s} = ?${i + 2}`).join(', ')}`).bind(url, ...hodnoty);
}

export async function nacistZdroj(db: VazbaD1, url: string): Promise<Zdroj | null> {
  const { results } = await db.prepare('SELECT * FROM sledovany_zdroj WHERE url = ?1').bind(url).all<Zdroj>();
  return results[0] ?? null;
}

export interface OdkazNaCil {
  url: string;
  druh: 'dokument' | 'obrazek';
  text: string;
}

// Nahradí odkazy stránky a její přílohy zařadí ke zpracování. Zařadí i přílohy, které ze stránky zmizely: ty se
// při zpracování zeptají na zbylé rodiče, a když žádný není, z indexu zmizí. Známá příloha se znovu nestahuje.
export function prikazyOdkazu(db: VazbaD1, rodic: string, odkazy: OdkazNaCil[]): PrikazD1[] {
  const json = JSON.stringify(odkazy);
  return [
    db.prepare(`UPDATE sledovany_zdroj SET znacka = NULL, pokusu = 0 WHERE typ = 'priloha' AND url IN (SELECT cil FROM odkaz_zdroje WHERE rodic = ?1)`).bind(rodic),
    db.prepare('DELETE FROM odkaz_zdroje WHERE rodic = ?1').bind(rodic),
    db.prepare(`INSERT OR IGNORE INTO odkaz_zdroje (rodic, cil, druh, text, poradi)
      SELECT ?1, json_extract(value, '$.url'), json_extract(value, '$.druh'), json_extract(value, '$.text'), key FROM json_each(?2)`).bind(rodic, json),
    db.prepare(`INSERT INTO sledovany_zdroj (url, typ, stav)
      SELECT json_extract(value, '$.url'), 'priloha', 'nove' FROM json_each(?1) WHERE json_extract(value, '$.druh') = 'dokument'
      ON CONFLICT (url) DO UPDATE SET znacka = NULL, pokusu = 0`).bind(json),
  ];
}

export interface PolozkaFeedu {
  url: string;
  typ: TypPolozkyFeedu;
  nazev: string;
  datum: string | null;
  stav: StavPolozkyFeedu;
  duvod?: string | null;
  // Stránka, která na webu byla už dřív a do feedu se dostává až se změnou. Jako novinka se nehlásí.
  znamaDrive?: boolean;
}

// Nová položka, nebo změna známé. `skutecnaZmena` rozhoduje, jestli se položka ve feedu ukáže jako změněná.
export function prikazFeedu(db: VazbaD1, p: PolozkaFeedu, ted: string, skutecnaZmena: boolean): PrikazD1 {
  return db.prepare(`INSERT INTO polozka_feedu (url, typ, nazev, datum, zmena, stav, duvod, nalezeno, zmeneno, ohlaseno)
      VALUES (?1, ?2, ?3, ?4, CASE WHEN ?9 = 1 THEN 'zmenena' ELSE 'nova' END, ?5, ?6, ?7, ?7, CASE WHEN ?9 = 1 THEN ?7 END)
      ON CONFLICT (url) DO UPDATE SET typ = ?2, nazev = ?3, datum = ?4, stav = ?5, duvod = ?6, shrnuti = CASE WHEN ?8 = 1 THEN NULL ELSE shrnuti END,
        zmena = CASE WHEN ?8 = 1 THEN 'zmenena' ELSE zmena END, zmeneno = CASE WHEN ?8 = 1 THEN ?7 ELSE zmeneno END`)
    .bind(p.url, p.typ, p.nazev, p.datum, p.stav, p.duvod ?? null, ted, skutecnaZmena ? 1 : 0, p.znamaDrive ? 1 : 0);
}

export const prevedeneTexty = async (db: VazbaD1, url: string, druh: 'ocr' | 'word' | 'pdf') => {
  const { results } = await db.prepare('SELECT strana, text FROM prevedeny_text WHERE url = ?1 AND druh = ?2 ORDER BY strana')
    .bind(url, druh).all<{ strana: number; text: string }>();
  return new Map(results.map((r) => [r.strana, r.text]));
};
