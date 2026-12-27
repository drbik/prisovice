// Karty projektů doplňuje o příspěvky Tlampače, které se od 27. 12. 2026 berou z prisovice.drbik.cz/tlampac/.
// Tady jsou jen čisté funkce, stahování dělá stahnout.ts a hlídač.
//
// Mimo index zůstává `akce-prisovice-timeline.md` z projektu webu (neveřejné záměry a neověřené údaje).
import type { HTMLElement } from 'node-html-parser';
import { cistyText, rozebratHtml, textPrvku } from './html';

export interface PrispevekTlampace {
  // Kotva příspěvku na stránce Tlampače, například prispevek-ustavujici-zasedani-2026.
  id: string;
  nazev: string;
  // Datum zveřejnění RRRR-MM-DD.
  datum: string;
  text: string;
}

// Příspěvky na stránce Tlampače: <article id="prispevek-…"> s datem v <time datetime>.
export function precistTlampac(html: string): PrispevekTlampace[] {
  const koren = rozebratHtml(html);
  return koren.querySelectorAll('article[id^="prispevek-"]').flatMap((clanek: HTMLElement) => {
    const id = clanek.getAttribute('id') ?? '';
    const datum = clanek.querySelector('time')?.getAttribute('datetime')?.slice(0, 10) ?? '';
    const nazev = cistyText(clanek.querySelector('h3') ?? clanek.querySelector('h2'));
    const telo = clanek.querySelector('.tlampac__text') ?? clanek;
    const text = textPrvku(telo);
    return id && /^\d{4}-\d{2}-\d{2}$/.test(datum) && nazev && text ? [{ id, nazev, datum, text }] : [];
  });
}

// Řádky Markdownu jako prostý text. Používá ho i převod .docx a .odt v cloudu, který vrací Markdown.
export function textMarkdownu(radky: string[]) {
  const vystup: string[] = [];
  for (const surovy of radky) {
    let radek = surovy.trim();
    // Oddělovač záhlaví tabulky: | --- | ---: |
    if (/^\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?$/.test(radek)) continue;
    radek = radek
      .replace(/^#{1,6}\s+/, '')
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/(?<![\w*])\*([^*\s][^*]*)\*(?![\w*])/g, '$1');
    if (radek.startsWith('|')) {
      radek = radek.replace(/^\|\s*/, '').replace(/\s*\|$/, '').split(/\s*\|\s*/).join(' | ');
    }
    vystup.push(radek.replace(/[\u00a0\u2007\u202f]/g, ' ').replace(/[ \t]+/g, ' ').trim());
  }
  return vystup.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
