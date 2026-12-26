-- Kdy správce dostal zprávu o nové položce. NULL znamená ještě neohlášeno. Dosavadní položky se zpětně nehlásí.
ALTER TABLE polozka_feedu ADD COLUMN ohlaseno TEXT;
UPDATE polozka_feedu SET ohlaseno = nalezeno;
