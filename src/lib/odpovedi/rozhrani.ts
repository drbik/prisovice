import type { NalezenyUsek, Usek, ZdrojovyDokument } from './typy';
import type { OrganObce } from './zapisy';

export interface Shoda {
  id: string;
  // Vektory: kosinová podobnost (vyšší je lepší). Fulltext: bm25 (nižší je lepší).
  skore: number;
}

// Index je za vlastním rozhraním, aby šel hosting vyměnit a testy běžely bez Cloudflare (zásady v CLAUDE.md).
export interface IndexZdroju {
  hledatVektorem(vektor: number[], pocet: number): Promise<Shoda[]>;
  hledatSlovy(dotazFts: string, pocet: number): Promise<Shoda[]>;
  nacistUseky(id: string[]): Promise<NalezenyUsek[]>;
  // Prvních několik úseků nejnovějšího zápisu rady nebo zastupitelstva podle data zasedání (14. 11. 2026). Nepovinné:
  // bez něj se dotaz na „poslední zasedání“ hledá jako každý jiný.
  nejnovejsiZapis?(organ: OrganObce, pocetUseku: number): Promise<NalezenyUsek[]>;
}

// Zápis používá hlídání webu (src/hlidac) a ruční nahrání indexu (nastroje/index/nahrat.ts). Stránka index jen čte.
export interface ZapisIndexu {
  // Vymění dokument a jeho úseky najednou. Do té doby index vrací starou podobu, nikdy ne prázdno. `spocitatVektory`
  // dostane jen nové a změněné úseky. Vrací jejich počet, null znamená, že se nic nezměnilo.
  vymenitDokument(dokument: ZdrojovyDokument, useky: Usek[], spocitatVektory: (useky: Usek[]) => Promise<number[][]>): Promise<number | null>;
  smazatDokument(id: string): Promise<void>;
  // Smaže z Vectorize vektory úseků, které už v indexu nejsou.
  uklidit(): Promise<number>;
  nacistDokument(id: string): Promise<{ dokument: ZdrojovyDokument; useky: Usek[] } | null>;
  spocitat(): Promise<{ dokumentu: number; useku: number; vektoru: number | null }>;
}
