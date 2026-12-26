// Co se nesmí zveřejnit samo (rozhodnutí 9. 11. a 26. 12. 2026). Řízení soukromých osob se vynechávají. Položka, u které si
// pravidla nejsou jistá, se zadrží a čeká na správce. Pravidla jsou schválně přísná: zadržet navíc je lepší než zveřejnit.
import { jeRizeniSoukromeOsoby } from './nastaveni';
import type { TypPolozky } from './wordpress';

export type Posudek = { vysledek: 'v-poradku' } | { vysledek: 'soukrome' | 'nejiste'; duvod: string };

const V_PORADKU: Posudek = { vysledek: 'v-poradku' };

// Druhy záznamů úřední desky, které se zveřejní samy. Vychází z názvů 370 záznamů z let 2022 až 2026. Co tu není
// (povolení staveb, vyrozumění o řízení, holá „Veřejná vyhláška“), čeká na správce.
const ZNAME_ZAZNAMY = new RegExp([
  String.raw`zápis\b.*(?:rady|zastupitelstva)`, 'pozvánk', String.raw`rozpoč(?:e?t|tov)`, 'střednědob', String.raw`závěrečn\S+ úč`,
  'dodávky elekt', 'odstávk', String.raw`vol(?:by|eb)`, 'OVK', String.raw`úprav\S* provozu`, 'uzavírk', 'opatření obecn[éí] povahy', 'OOP',
  String.raw`územní\S* plán`, 'územního rozvoje', 'předpisného seznamu', String.raw`vodn(?:é|ého) a stočn`, 'právního předpisu', 'obecně závazn',
  'OZV', 'nařízení obce', String.raw`záměr`, 'výroční zpráva', String.raw`\bEIA\b`, 'zjišťovacího řízení', String.raw`106/199`, 'lesních hosp',
  'odpad', 'provozní řád', 'porostů?', 'dotac', String.raw`(?<!\p{L})RO (?:č|\d)`,
].join('|'), 'iu');

// Údaje, podle kterých jde poznat konkrétní fyzickou osobu.
const OSOBNI_UDAJE: [RegExp, string][] = [
  [/(?:r\.\s?č\.|rodné\s+číslo|rodného\s+čísla)\s*:?\s*\d{6}/iu, 'rodné číslo'],
  [/(?<!\p{L})nar(?:\.|ozen[ýáa]?)\s*(?:dne\s*)?:?\s*\d{1,2}\.\s?\d{1,2}\.\s?(?:19|20)\d{2}/iu, 'datum narození'],
  [/(?<!\p{L})bytem\s*:?\s+\p{Lu}/u, 'bydliště'],
  [/exekutorsk\S+\s+úřad|dražební\s+vyhlášk/iu, 'exekuce nebo dražba'],
];

export function posouditText(text: string): Posudek {
  const nalez = OSOBNI_UDAJE.find(([vzor]) => vzor.test(text));
  return nalez ? { vysledek: 'nejiste', duvod: `v textu může být ${nalez[1]}` } : V_PORADKU;
}

export function posouditZaznam({ typ, nazev, kategorie, text }: { typ: TypPolozky; nazev: string; kategorie: readonly string[]; text: string }): Posudek {
  if (typ === 'uredni-deska') {
    if (jeRizeniSoukromeOsoby(nazev, kategorie)) return { vysledek: 'soukrome', duvod: 'řízení soukromé osoby' };
    if (!ZNAME_ZAZNAMY.test(nazev.replace(/\s+/g, ' '))) return { vysledek: 'nejiste', duvod: 'neznámý druh záznamu úřední desky' };
  }
  return posouditText(`${nazev}\n${text}`);
}
