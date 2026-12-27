// Kukátko: veřejný seznam novinek. Stejné položky, skupiny a pořadí jako zprávy o novinkách v Telegramu
// (src/hlidac/upozorneni.ts), k tomu příspěvky Tlampače. Jeden den je jeden blok.
import { SKUPINY, seradit } from '../../hlidac/upozorneni';
import type { TypPolozkyFeedu } from '../../hlidac/typy';
import type { VazbaD1 } from '../odpovedi/cloudflare';

export type TypVKukatku = TypPolozkyFeedu | 'tlampac';
export interface PolozkaKukatka { typ: TypVKukatku; datum: string; nazev: string; shrnuti: string | null; url: string }
export interface Filtr { typ?: string; obdobi?: string; hledat?: string; bezTlampace?: boolean; pred?: string }
export interface Den {
  datum: string;
  // Počet položek z webu obce, do nadpisu stejného jako v Telegramu.
  zObce: number;
  skupiny: { typ: TypVKukatku; smajlik: string; nadpis: string; polozky: PolozkaKukatka[] }[];
}
export interface Davka { dny: Den[]; dalsi: string | null; celkem: number; typy: { typ: TypVKukatku; nadpis: string }[]; roky: string[] }

const VSECHNY_SKUPINY: [TypVKukatku, string, string][] = [...SKUPINY, ['tlampac', '📣', 'Tlampač']];
// Dávka pro nekonečné rolování. Den se nedělí, proto může být o něco delší.
const NA_DAVKU = 30;

// Jen stav „zverejneno“: zadržené a odstraněné položky se ven nedostanou. Stálá stránka, kterou hlídač uviděl až změněnou,
// není novinka a do Telegramu nešla (ohlášená rovnou při zápisu).
export async function nacistZObce(db: VazbaD1): Promise<PolozkaKukatka[]> {
  const { results } = await db.prepare(`SELECT url, typ, nazev, shrnuti, substr(coalesce(datum, nalezeno), 1, 10) AS datum FROM polozka_feedu
      WHERE stav = 'zverejneno' AND url LIKE 'http%' AND NOT (typ = 'stranka' AND zmena = 'zmenena' AND ifnull(ohlaseno, '') = nalezeno)
      ORDER BY datum DESC, url`).all<PolozkaKukatka>();
  return results;
}

const soubory = import.meta.glob<string>('../../content/tlampac/*.md', { query: '?raw', import: 'default', eager: true });
const hlavicka = (text: string, klic: string) => new RegExp(`^${klic}:\\s*(.+?)\\s*$`, 'm').exec(text)?.[1].replace(/^(['"])(.*)\1$/, '$2') ?? '';

export const prispevkyTlampace: PolozkaKukatka[] = Object.entries(soubory).map(([cesta, text]) => ({
  typ: 'tlampac',
  datum: hlavicka(text, 'date').slice(0, 10),
  nazev: hlavicka(text, 'title'),
  shrnuti: null,
  url: `/tlampac/#prispevek-${cesta.split('/').pop()!.replace(/\.md$/, '')}`,
}));

const bezDiakritiky = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('cs');

// Od kterého dne období začíná. Rok („2025“) se porovnává zvlášť.
function od(obdobi: string, dnes: string) {
  const dni = { '30': 30, '90': 90 }[obdobi];
  return dni ? new Date(Date.parse(dnes) - dni * 86_400_000).toISOString().slice(0, 10) : '';
}

export function sestavitDavku(vsechny: PolozkaKukatka[], filtr: Filtr, dnes: string): Davka {
  const { typ = '', obdobi = '', pred = '' } = filtr;
  const slova = bezDiakritiky(filtr.hledat ?? '').split(/\s+/).filter(Boolean);
  const zacatek = od(obdobi, dnes);
  const vybrane = vsechny.filter((p) => (!typ || p.typ === typ)
    && (!filtr.bezTlampace || p.typ !== 'tlampac')
    && (!zacatek || p.datum >= zacatek)
    && (!/^\d{4}$/.test(obdobi) || p.datum.startsWith(obdobi))
    && slova.every((s) => bezDiakritiky(`${p.nazev} ${p.shrnuti ?? ''}`).includes(s)));

  const podleDne = Map.groupBy([...vybrane].sort((a, b) => b.datum.localeCompare(a.datum)), (p) => p.datum);
  const dny: Den[] = [];
  let uvedeno = 0;
  let dalsi: string | null = null;
  for (const [datum, polozky] of podleDne) {
    if (pred && datum >= pred) continue;
    if (uvedeno >= NA_DAVKU) {
      dalsi = dny.at(-1)!.datum;
      break;
    }
    uvedeno += polozky.length;
    dny.push({
      datum,
      zObce: polozky.filter((p) => p.typ !== 'tlampac').length,
      skupiny: VSECHNY_SKUPINY.map(([t, smajlik, nadpis]) => ({ typ: t, smajlik, nadpis, polozky: seradit(polozky.filter((p) => p.typ === t)) }))
        .filter((s) => s.polozky.length),
    });
  }

  return {
    dny,
    dalsi,
    celkem: vybrane.length,
    typy: VSECHNY_SKUPINY.filter(([t]) => vsechny.some((p) => p.typ === t)).map(([t, , nadpis]) => ({ typ: t, nadpis })),
    roky: [...new Set(vsechny.map((p) => p.datum.slice(0, 4)))].sort().reverse(),
  };
}
