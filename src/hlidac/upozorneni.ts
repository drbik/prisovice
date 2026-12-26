// Zpráva správci. Obsahuje jen počty a názvy zdrojů, nikdy název nebo adresu zadržené položky: v nich bývá jméno.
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

// Chyba nesmí obsahovat adresu požadavku, je v ní token bota.
export async function poslatTelegram(token: string, chat: string, text: string, odeslat: typeof fetch = fetch) {
  const odpoved = await odeslat(`https://api.telegram.org/bot${token}/sendMessage`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ chat_id: chat, text: text.slice(0, 4000) }),
    signal: AbortSignal.timeout(20_000),
  }).catch(() => null);
  if (!odpoved?.ok) throw new Error(`Telegram zprávu nepřijal (${odpoved?.status ?? 'bez odpovědi'}).`);
}
