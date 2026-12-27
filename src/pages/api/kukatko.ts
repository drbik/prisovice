// Data pro Kukátko po dávkách: GET /api/kukatko?typ=&obdobi=&hledat=&tlampac=0&pred=RRRR-MM-DD
import type { APIRoute } from 'astro';
import { nacistZObce, prispevkyTlampace, sestavitDavku } from '../../lib/kukatko/feed';
import { db } from '../../lib/prostredi';

export const prerender = false;

export const GET: APIRoute = async ({ url }) => {
  const parametr = (nazev: string) => (url.searchParams.get(nazev) ?? '').slice(0, 100);
  const hlavicky = { 'cache-control': 'no-store' };
  try {
    const davka = sestavitDavku([...await nacistZObce(db), ...prispevkyTlampace], {
      typ: parametr('typ'), obdobi: parametr('obdobi'), hledat: parametr('hledat'), pred: parametr('pred'),
      bezTlampace: parametr('tlampac') === '0',
    }, new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Prague' }));
    return Response.json(davka, { headers: hlavicky });
  } catch (chyba) {
    console.error({ udalost: 'kukatko-chyba', hlaska: String(chyba).slice(0, 300) });
    return Response.json({ chyba: 'vnitrni-chyba' }, { status: 500, headers: hlavicky });
  }
};
