import type { OdkazVTextu, TypPolozkyFeedu, Zprava } from './typy';

// Zpráva správci o provozu. Obsahuje jen počty a názvy zdrojů, nikdy název nebo adresu zadržené položky: v nich bývá jméno.
export interface Udalosti {
  vypadky: { zdroj: string; od: string; chyba: string }[];
  obnoveno: string[];
  zadrzeno: number;
  naPocitac: number;
  opakovaneChyby: number;
  zastaveneMazani: number;
  chybaBehu?: string;
}

const cas = (iso: string) => new Date(iso).toLocaleString('cs-CZ', { timeZone: 'Europe/Prague', dateStyle: 'short', timeStyle: 'short' });

export function sestavitUpozorneni(u: Udalosti): { predmet: string; text: string } | null {
  const radky: string[] = [];
  if (u.chybaBehu) radky.push(`Aktualizace databáze skončila chybou: ${u.chybaBehu}`);
  for (const v of u.vypadky) radky.push(`Zdroj „${v.zdroj}“ nejde přečíst od ${cas(v.od)}: ${v.chyba}`);
  if (u.zastaveneMazani) radky.push(`Z webu zmizelo najednou ${u.zastaveneMazani} dokumentů. Z databáze jsem je nesmazal, prověřte web obce.`);
  if (u.opakovaneChyby) radky.push(`Opakovaně nejde zpracovat tolik položek: ${u.opakovaneChyby}.`);
  for (const zdroj of u.obnoveno) radky.push(`Zdroj „${zdroj}“ zase funguje.`);
  if (u.zadrzeno) radky.push(`Nově zadržené položky, které čekají na vaše rozhodnutí: ${u.zadrzeno}.`);
  if (u.naPocitac) radky.push(`Nové soubory, které musí přečíst počítač (skeny, plakáty, .doc): ${u.naPocitac}.`);
  if (!radky.length) return null;
  const chyba = u.chybaBehu || u.vypadky.length || u.zastaveneMazani || u.opakovaneChyby;
  return { predmet: chyba ? 'Příšovické ucho: chyba při hlídání webu' : 'Příšovické ucho: zpráva z hlídání webu', text: radky.join('\n\n') };
}

export interface Novinka { url: string; typ: TypPolozkyFeedu; nazev: string; shrnuti?: string | null }

const SKUPINY: [TypPolozkyFeedu, string][] = [
  ['rozhlas', 'Rozhlas'], ['aktualita', 'Aktuality'], ['uredni-deska', 'Úřední deska'], ['rada', 'Zápisy rady'],
  ['zastupitelstvo', 'Zápisy zastupitelstva'], ['stranka', 'Stránky'], ['dokument', 'Dokumenty'],
];
// Číslo jednací spojuje žádost s odpovědí: „čj. 1869/2026/OU/60.1“.
const cisloJednaci = (nazev: string) => /(?<!\p{L})č\.?\s?j\.?:?\s*(\d+\/\d{4}[\p{L}\d/.]*)/iu.exec(nazev)?.[1].replace(/\.$/, '').toUpperCase() ?? null;

// Položky se stejným číslem jednacím dá pod sebe, žádost první. Ostatní pořadí nemění.
function seradit(novinky: Novinka[]): (Novinka & { kZadosti?: boolean })[] {
  const vysledek: (Novinka & { kZadosti?: boolean })[] = [];
  const hotove = new Set<Novinka>();
  for (const n of novinky) {
    if (hotove.has(n)) continue;
    const cj = cisloJednaci(n.nazev);
    const skupina = cj ? novinky.filter((x) => cisloJednaci(x.nazev) === cj) : [n];
    const zadosti = skupina.filter((x) => /^\s*žádost/i.test(x.nazev));
    for (const x of [...zadosti, ...skupina.filter((y) => !zadosti.includes(y))]) {
      hotove.add(x);
      vysledek.push({ ...x, kZadosti: zadosti.length > 0 && /^\s*odpověď/i.test(x.nazev) });
    }
  }
  return vysledek;
}

// Telegram dovolí 4096 znaků. Rezerva je na nadpis a závěrečný řádek.
const MAX_ZNAKU_NOVINEK = 3700;
// Telegram bere nejvýš 100 odkazů v jedné zprávě.
const MAX_NOVINEK = 90;
const TEXT_ODKAZU = 'Otevřít na webu obce';

// Druhá zpráva: co na webu přibylo. Volající do ní smí dát jen zveřejněné položky, zadržené nikdy.
export function sestavitNovinky(novinky: Novinka[]): Zprava | null {
  if (!novinky.length) return null;
  let text = '';
  const odkazy: OdkazVTextu[] = [];
  vypis: for (const [typ, nadpis] of SKUPINY) {
    for (const [i, n] of seradit(novinky.filter((x) => x.typ === typ)).entries()) {
      const nazev = n.nazev.length > 200 ? `${n.nazev.slice(0, 199)}…` : n.nazev;
      const radek = `${i ? '' : `${text ? '\n' : ''}${nadpis}\n`}• ${nazev}\n${n.kZadosti ? '  Patří k žádosti výše.\n' : ''}${n.shrnuti ? `  O čem to je (automaticky): ${n.shrnuti}\n` : ''}  `;
      if (odkazy.length === MAX_NOVINEK || text.length + radek.length + TEXT_ODKAZU.length > MAX_ZNAKU_NOVINEK) break vypis;
      text += radek;
      odkazy.push({ od: text.length, delka: TEXT_ODKAZU.length, url: n.url });
      text += `${TEXT_ODKAZU}\n`;
    }
  }
  if (odkazy.length < novinky.length) text += `\nA další položky na webu obce: ${novinky.length - odkazy.length}.`;
  return { predmet: `Příšovické ucho: nové na webu obce (${novinky.length})`, text: text.trimEnd(), odkazy };
}

// Chyba nesmí obsahovat adresu požadavku, je v ní token bota.
export async function poslatTelegram(token: string, chat: string, { predmet, text, odkazy = [] }: Zprava, odeslat: typeof fetch = fetch) {
  const zacatek = `${predmet}\n\n`;
  const odpoved = await odeslat(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: (zacatek + text).slice(0, 4000), entities: odkazy.map((o) => ({ type: 'text_link', offset: zacatek.length + o.od, length: o.delka, url: o.url })), link_preview_options: { is_disabled: true } }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!odpoved?.ok) throw new Error(`Telegram zprávu nepřijal (${odpoved?.status ?? 'bez odpovědi'}).`);
}
