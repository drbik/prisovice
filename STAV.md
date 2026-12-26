# Příšovické ucho · stav a předání

## Aktuálně

Pracovní větev `claude/hlavni-stranka-akce` nese indexaci hlavní stránky jako zdroje pozvánek a opravu cest na `C:\Users\tomas\Projekty\WEB_Prisovice`. Je commitnutá, zatím nepushnutá a nesloučená. Další krok: po zveřejnění příspěvku na webu obnovit index podle [docs/index-zdroju.md](docs/index-zdroju.md). Podklad zadání je v [docs/zadani-krok-8.md](docs/zadani-krok-8.md) a sled zkoušek v [plánu MVP](docs/plan-mvp.md).

## Deník

- 26. 12. 2026 · Na pokyn Tomáše nasazeno (verze ec3d0ab5): prisovice.drbik.cz má dvě obrazovky vedle sebe, Ucho na / a Tlampač na /tlampac/. /ucho neexistuje. Příspěvky Tlampače pro tuto adresu jsou v src/content/tlampac (kopie z webu, nový příspěvek se přidává sem; web má dál svůj Tlampač), místa na mapě v src/lib/tlampac/projekty.ts. Nepřenesené: tlačítko pro chat s podklady a analytika. Necommitnuto. Další krok: společná databáze pro Tlampač a Ucho; index Ucha čte Tlampač stále z webu.

- 13. 12. 2026 · Commitnuta oprava cest: `index:stahnout` čte karty webu z `Projekty\WEB_Prisovice`, zadání kroku 8 odkazuje na nové složky. Obě cesty na disku existují.

- 8. 12. 2026 · Společný vstup v AGENTS.md. Dosavadní pravidla včetně rozpracovaných oprav cest jsou v [projektových podkladech](docs/projektove-pokyny-a-rozhodnuti.md).

- 8. 12. 2026 · Nový Claude i Codex z kořene shodně určily test ukázek, web jen ke čtení, výslovný souhlas před nasazením a zápis do STAV.

- Místní test ukázek ověřil všech 20 citací a 22 vzorů čekajících dotazů.
