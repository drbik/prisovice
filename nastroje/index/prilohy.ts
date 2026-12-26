// Čisté funkce o přílohách. Používá je ruční zpracování na počítači i hlídání webu v Cloudflare (src/hlidac).
import { createHash } from 'node:crypto';

export const sha1 = (text: string) => createHash('sha1').update(text).digest('hex');

// Přílohy, ze kterých index bere text. Word a ODT přibyly 10. 11. 2026 se souhlasem Tomáše.
// Excel, zip a další formáty se nestahují.
export type FormatPrilohy = 'pdf' | 'word';

export function formatPrilohy(url: string): FormatPrilohy | null {
  const cesta = new URL(url).pathname;
  if (/\.pdf$/i.test(cesta)) return 'pdf';
  if (/\.(?:docx?|odt)$/i.test(cesta)) return 'word';
  return null;
}

// Měsíc nahrání z adresy WordPressu /wp-content/uploads/RRRR/MM/.
export function mesicNahrani(url: string) {
  const shoda = /\/wp-content\/uploads\/(\d{4})\/(\d{2})\//.exec(url);
  return shoda ? `${shoda[1]}-${shoda[2]}` : null;
}
