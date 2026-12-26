-- Hlídání webu obce a průběžná aktualizace indexu (krok 1 návrhu z 26. 12. 2026, src/hlidac).

-- Co hlídač zná: stránky, aktuality, položky úřední desky, přílohy a obrázky. Číselný klíč drží pořadí, ve kterém se
-- položky objevily, podle něj se vybírá název přílohy odkázané z více míst.
CREATE TABLE sledovany_zdroj (
  cislo INTEGER PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  typ TEXT NOT NULL CHECK (typ IN ('stranka', 'aktualita', 'uredni-deska', 'eobec', 'priloha', 'obrazek', 'nezavisli')),
  -- Podle čeho se pozná změna (datum ze sitemapy, otisk). NULL znamená zpracovat při nejbližším běhu.
  znacka TEXT,
  stav TEXT NOT NULL CHECK (stav IN ('nove', 'zpracovano', 'obalka', 'bez-textu', 'bez-obsahu', 'duplicita', 'vypis', 'mimo-okno',
    'robots', 'cizi-domena', 'jiny-format', 'chyba', 'vynechano', 'zadrzeno', 'ceka-na-pocitac', 'ke-smazani', 'odstraneno')),
  duvod TEXT,
  nazev TEXT,
  datum TEXT,
  -- Kategorie WordPressu oddělené mezerou. U dokumentu staré desky (eobec) adresa stránky s výpisem.
  kategorie TEXT NOT NULL DEFAULT '',
  -- Kolik indexovatelných příloh stránka má. Podle toho se skládá název přílohy.
  priloh INTEGER NOT NULL DEFAULT 0,
  -- Otisk názvu, textu a příloh: rozliší skutečnou změnu od pouhého nového data v sitemapě.
  otisk TEXT,
  duplicita_url TEXT,
  -- Co musí udělat počítač: ocr (sken, obrázek), word (starý .doc), pdf (soubor, který cloud nepřečte).
  potreba TEXT CHECK (potreba IN ('ocr', 'word', 'pdf')),
  potreba_od TEXT,
  -- Rozhodnutí správce o zadržené položce. Hlídač ho nikdy sám nemění.
  rozhodnuti TEXT CHECK (rozhodnuti IN ('povoleno')),
  -- Kdy se obsah naposledy stáhl a zpracoval. NULL u přílohy znamená stáhnout znovu.
  stazeno TEXT,
  pokusu INTEGER NOT NULL DEFAULT 0,
  posledni_pokus TEXT
);
CREATE INDEX sledovany_zdroj_fronta ON sledovany_zdroj (typ, znacka);

-- Odkaz stránky na přílohu nebo na obrázek plakátu.
CREATE TABLE odkaz_zdroje (
  rodic TEXT NOT NULL,
  cil TEXT NOT NULL,
  druh TEXT NOT NULL CHECK (druh IN ('dokument', 'obrazek')),
  text TEXT NOT NULL DEFAULT '',
  poradi INTEGER NOT NULL,
  PRIMARY KEY (rodic, cil)
);
CREATE INDEX odkaz_zdroje_cil ON odkaz_zdroje (cil);

-- Surový text, který dodal počítač: OCR skenu po stranách, OCR obrázku (strana 0), text z Wordu (strana 0) a text strany
-- PDF. Prázdný text znamená, že počítač soubor zpracoval a nic v něm nenašel. Hlídač tabulku jen čte.
CREATE TABLE prevedeny_text (
  url TEXT NOT NULL,
  druh TEXT NOT NULL CHECK (druh IN ('ocr', 'word', 'pdf')),
  strana INTEGER NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (url, druh, strana)
);

-- Položky pro feed Novinky (krok 2). Zveřejnit se smí jen stav „zverejneno“.
CREATE TABLE polozka_feedu (
  url TEXT PRIMARY KEY,
  typ TEXT NOT NULL CHECK (typ IN ('aktualita', 'uredni-deska', 'rada', 'zastupitelstvo', 'rozhlas', 'stranka', 'dokument')),
  nazev TEXT NOT NULL,
  -- Datum zveřejnění, u změny stálé stránky datum změny.
  datum TEXT,
  zmena TEXT NOT NULL CHECK (zmena IN ('nova', 'zmenena')),
  stav TEXT NOT NULL CHECK (stav IN ('zpracovava-se', 'zverejneno', 'zadrzeno', 'odstraneno')),
  duvod TEXT,
  nalezeno TEXT NOT NULL,
  zmeneno TEXT NOT NULL
);
CREATE INDEX polozka_feedu_vypis ON polozka_feedu (stav, datum);

CREATE TABLE beh_hlidace (
  id TEXT PRIMARY KEY,
  zacatek TEXT NOT NULL,
  konec TEXT,
  stav TEXT NOT NULL CHECK (stav IN ('bezi', 'hotovo', 'chyba')),
  souhrn TEXT
);

-- Zdroje, které právě nejdou přečíst. Řádek zmizí, jakmile zdroj zase odpoví.
CREATE TABLE vypadek_zdroje (
  zdroj TEXT PRIMARY KEY,
  od TEXT NOT NULL,
  neuspechu INTEGER NOT NULL,
  chyba TEXT NOT NULL,
  upozorneno TEXT
);

-- Vektory zaniklých úseků. Mažou se až po zápisu do D1, a kdyby běh spadl, smaže je další.
CREATE TABLE vektor_ke_smazani (id TEXT PRIMARY KEY);
