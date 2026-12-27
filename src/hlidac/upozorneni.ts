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

export const SKUPINY: [TypPolozkyFeedu, string, string][] = [
  ['rozhlas', '📢', 'Rozhlas'], ['aktualita', '📰', 'Aktuality'], ['uredni-deska', '📋', 'Úřední deska'], ['rada', '🏛️', 'Zápisy rady'],
  ['zastupitelstvo', '🗳️', 'Zápisy zastupitelstva'], ['stranka', '🌐', 'Stránky'], ['dokument', '📄', 'Dokumenty'],
];
// Číslo jednací spojuje žádost s odpovědí: „čj. 1869/2026/OU/60.1“.
const cisloJednaci = (nazev: string) => /(?<!\p{L})č\.?\s?j\.?:?\s*(\d+\/\d{4}[\p{L}\d/.]*)/iu.exec(nazev)?.[1].replace(/\.$/, '').toUpperCase() ?? null;

// Položky se stejným číslem jednacím dá pod sebe, žádost první. Ostatní pořadí nemění.
export function seradit<T extends Pick<Novinka, 'nazev'>>(novinky: T[]): T[] {
  const vysledek: T[] = [];
  const hotove = new Set<T>();
  for (const n of novinky) {
    if (hotove.has(n)) continue;
    const cj = cisloJednaci(n.nazev);
    const skupina = cj ? novinky.filter((x) => cisloJednaci(x.nazev) === cj) : [n];
    const zadosti = skupina.filter((x) => /^\s*žádost/i.test(x.nazev));
    for (const x of [...zadosti, ...skupina.filter((y) => !zadosti.includes(y))]) {
      hotove.add(x);
      vysledek.push(x);
    }
  }
  return vysledek;
}

// Prostá zpráva má v Telegramu limit 4096 znaků a 100 odkazů, formátovaná 32 768 znaků a 500 bloků. Všude je rezerva.
const MAX_ZNAKU_TEXTU = 3700;
const MAX_POLOZEK_TEXTU = 90;
const MAX_ZNAKU_HTML = 28_000;
const MAX_POLOZEK_HTML = 200;
const TEXT_ODKAZU = 'Otevřít na webu obce';

const zkratit = (nazev: string) => (nazev.length > 200 ? `${nazev.slice(0, 199)}…` : nazev);
const escapovat = (text: string) => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const zbytek = (pocet: number) => `A další položky na webu obce: ${pocet}.`;

interface Skupina { smajlik: string; nadpis: string; polozky: Novinka[] }

function novinkyHtml(skupiny: Skupina[], pocet: number) {
  let znaku = 0;
  let uvedeno = 0;
  const casti: string[] = [];
  vypis: for (const { smajlik, nadpis, polozky } of skupiny) {
    for (const [i, n] of polozky.entries()) {
      const nazev = zkratit(n.nazev);
      znaku += nazev.length + (n.shrnuti?.length ?? 0) + TEXT_ODKAZU.length;
      if (znaku > MAX_ZNAKU_HTML || uvedeno === MAX_POLOZEK_HTML) break vypis;
      if (!i) casti.push(`${casti.length ? '<hr/>' : ''}<h3>${smajlik} ${nadpis}</h3>`);
      casti.push(`<p><b>${escapovat(nazev)}</b><br/>${n.shrnuti ? `${escapovat(n.shrnuti)}<br/>` : ''}<a href="${escapovat(n.url)}">${TEXT_ODKAZU}</a></p>`);
      uvedeno += 1;
    }
  }
  return `<h1>Nové na webu obce (${pocet})</h1>${casti.join('')}${uvedeno < pocet ? `<hr/><p>${zbytek(pocet - uvedeno)}</p>` : ''}`;
}

function novinkyText(skupiny: Skupina[], pocet: number) {
  let text = '';
  const odkazy: OdkazVTextu[] = [];
  vypis: for (const { smajlik, nadpis, polozky } of skupiny) {
    for (const [i, n] of polozky.entries()) {
      const radek = `${i ? '' : `${text ? '\n' : ''}${smajlik} ${nadpis}\n`}• ${zkratit(n.nazev)}\n${n.shrnuti ? `  ${n.shrnuti}\n` : ''}  `;
      if (odkazy.length === MAX_POLOZEK_TEXTU || text.length + radek.length + TEXT_ODKAZU.length > MAX_ZNAKU_TEXTU) break vypis;
      text += radek;
      odkazy.push({ od: text.length, delka: TEXT_ODKAZU.length, url: n.url });
      text += `${TEXT_ODKAZU}\n`;
    }
  }
  if (odkazy.length < pocet) text += `\n${zbytek(pocet - odkazy.length)}`;
  return { text: text.trimEnd(), odkazy };
}

// Druhá zpráva: co na webu přibylo. Volající do ní smí dát jen zveřejněné položky, zadržené nikdy.
export function sestavitNovinky(novinky: Novinka[]): Zprava | null {
  if (!novinky.length) return null;
  const skupiny = SKUPINY.map(([typ, smajlik, nadpis]) => ({ smajlik, nadpis, polozky: seradit(novinky.filter((n) => n.typ === typ)) })).filter((s) => s.polozky.length);
  return { predmet: `Nové na webu obce (${novinky.length})`, ...novinkyText(skupiny, novinky.length), html: novinkyHtml(skupiny, novinky.length) };
}

// Formátovaná zpráva, a když ji Telegram odmítne jako chybnou (4xx), prostá. Po výpadku nebo vypršení času se prostá
// neposílá: formátovaná mohla dorazit a přišly by obě. Chyba nesmí obsahovat adresu požadavku, je v ní token bota.
export async function poslatTelegram(token: string, chat: string, { predmet, text, odkazy = [], html }: Zprava, odeslat: typeof fetch = fetch) {
  const zavolat = async (metoda: string, telo: Record<string, unknown>) => (await odeslat(`https://api.telegram.org/bot${token}/${metoda}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, ...telo }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null))?.status ?? 0;

  let stav = html ? await zavolat('sendRichMessage', { rich_message: { html } }) : 400;
  if (stav >= 400 && stav < 500 && stav !== 429) {
    if (html) console.error(`Telegram formátovanou zprávu odmítl (${stav}), posílá se prostá.`);
    const zacatek = `${predmet}\n\n`;
    stav = await zavolat('sendMessage', {
      text: (zacatek + text).slice(0, 4000),
      entities: odkazy.map((o) => ({ type: 'text_link', offset: zacatek.length + o.od, length: o.delka, url: o.url })),
      link_preview_options: { is_disabled: true },
    });
  }
  if (stav !== 200) throw new Error(`Telegram zprávu nepřijal (${stav || 'bez odpovědi'}).`);
}
