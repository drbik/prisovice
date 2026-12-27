// Manifest aplikace (PWA, 13. 11. 2026): web jde přidat na plochu telefonu s Androidem i iPhonu a otevírá se
// jako samostatná aplikace. Endpoint místo souboru v public,
// aby adresy ikon doplnilo sestavení.
import type { APIRoute } from 'astro';
import { NAZEV_WEBU } from '../lib/web';
import ikona192 from '../ikony/ucho-192.png';
import ikona512 from '../ikony/ucho-512.png';

export const prerender = true;

const zaklad = import.meta.env.BASE_URL.replace(/\/?$/, '/');

export const GET: APIRoute = () => new Response(JSON.stringify({
  id: zaklad,
  name: NAZEV_WEBU,
  short_name: 'Příšovice',
  description: 'Dění v Příšovicích: Ucho, Tlampač a Kukátko.',
  lang: 'cs',
  start_url: zaklad,
  scope: zaklad,
  display: 'standalone',
  orientation: 'portrait',
  background_color: '#08080b',
  theme_color: '#08080b',
  icons: [
    { src: ikona192.src, sizes: '192x192', type: 'image/png', purpose: 'any' },
    { src: ikona512.src, sizes: '512x512', type: 'image/png', purpose: 'any' },
    { src: ikona512.src, sizes: '512x512', type: 'image/png', purpose: 'maskable' },
  ],
}), { headers: { 'content-type': 'application/manifest+json; charset=utf-8' } });
