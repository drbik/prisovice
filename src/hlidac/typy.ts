import type { Stahovac } from '../../nastroje/index/sit';
import type { StranaPdf } from '../../nastroje/index/pdf-text';
import type { VazbaD1 } from '../lib/odpovedi/cloudflare';
import type { IndexZdroju, ZapisIndexu } from '../lib/odpovedi/rozhrani';

// Všechno, co hlídač potřebuje zvenku. Testy sem dají SQLite a připravené stránky místo Cloudflare a sítě.
export interface Prostredi {
  db: VazbaD1;
  index: IndexZdroju & ZapisIndexu;
  vektory(texty: string[]): Promise<number[][]>;
  stahovac: Pick<Stahovac, 'stahnout'>;
  textPdf(data: Uint8Array): Promise<StranaPdf[]>;
  // Převod .docx a .odt na Markdown. null, když převod není k dispozici nebo soubor nepřečte.
  naMarkdown(nazev: string, data: Uint8Array): Promise<string | null>;
  // Odpověď jazykového modelu na pokyn pro shrnutí. Prázdný text, když model není k dispozici.
  generovat(zpravy: { role: 'system' | 'user'; content: string }[]): Promise<string>;
  upozornit(zprava: Zprava): Promise<void>;
  ted(): string;
}

// Část textu, která je klikací. Pozice jsou v jednotkách UTF-16, stejně jako v JavaScriptu i v Telegramu.
export interface OdkazVTextu { od: number; delka: number; url: string }
// `html` je formátovaná podoba celé zprávy i s nadpisem. Text je záloha, když ji Telegram odmítne.
export interface Zprava { predmet: string; text: string; odkazy?: OdkazVTextu[]; html?: string }

// Jeden krok běhu. Ve Workflow má vlastní opakování a výsledek se uloží, v testech se funkce jen zavolá.
export type Krok = <T>(nazev: string, prace: () => Promise<T>) => Promise<T>;

export type TypZdroje = 'stranka' | 'aktualita' | 'uredni-deska' | 'eobec' | 'priloha' | 'obrazek' | 'nezavisli';
export type StavZdroje =
  | 'nove' | 'zpracovano' | 'obalka' | 'bez-textu' | 'bez-obsahu' | 'duplicita' | 'vypis' | 'mimo-okno' | 'robots'
  | 'cizi-domena' | 'jiny-format' | 'chyba' | 'vynechano' | 'zadrzeno' | 'ceka-na-pocitac' | 'ke-smazani' | 'odstraneno';
export type Potreba = 'ocr' | 'word' | 'pdf';

export interface Zdroj {
  url: string;
  typ: TypZdroje;
  znacka: string | null;
  stav: StavZdroje;
  duvod: string | null;
  nazev: string | null;
  datum: string | null;
  kategorie: string;
  priloh: number;
  otisk: string | null;
  duplicita_url: string | null;
  potreba: Potreba | null;
  potreba_od: string | null;
  rozhodnuti: 'povoleno' | null;
  stazeno: string | null;
  pokusu: number;
  posledni_pokus: string | null;
}

export type TypPolozkyFeedu = 'aktualita' | 'uredni-deska' | 'rada' | 'zastupitelstvo' | 'rozhlas' | 'stranka' | 'dokument';
export type StavPolozkyFeedu = 'zpracovava-se' | 'zverejneno' | 'zadrzeno' | 'odstraneno';
