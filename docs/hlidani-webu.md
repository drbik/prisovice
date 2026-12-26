# Hlídání webu obce

Krok 1 návrhu schváleného 26. 12. 2026. Jedna úloha v Cloudflare každou hodinu zjistí, co se na webu obce změnilo, a rovnou tím doplní databázi Ucha. Počítač k tomu není potřeba, čte jen to, co cloud neumí. **Zatím není nasazeno** (viz [Nasazení](#nasazení)).

## Jak běh probíhá

1. **Budík.** Cron Trigger v 17. minutě každé hodiny založí Workflow `prisovicke-ucho-hlidani` v samostatném Workeru `prisovicke-ucho-hlidac`. Dva běhy najednou neprojdou.
2. **Průzkum.** Stáhne sitemapy, výpis úřední desky, RSS rozhlasu a starou desku na e-obec.cz. Datum změny porovná s tabulkou `sledovany_zdroj`. Bez změny je to asi 20 požadavků, s rozestupem jedné sekundy.
3. **Změněné stránky** (nejvýš 120 za běh) a potom **jejich přílohy** (nejvýš 150 v jednom kole). Zbytek vezme další běh.
4. **Hlavní stránka obce a web Nezávislých** se čtou pokaždé, zapíše se jen změna.
5. **Úklid** smaže z indexu, co z webu zmizelo.
6. **Závěr** pustí hotové položky do feedu a pošle zprávu správci.

Pravidla pro čtení stránek, dělení na úseky a názvy dokumentů jsou společná s počítačem (`nastroje/index/sestaveni.ts`). Kód hlídače je v `src/hlidac`, tabulky v `migrations/0004_hlidani_webu.sql`.

**Index nikdy nezmizí.** Dokument se vymění najednou v jedné transakci D1: nejdřív se spočítají vektory změněných úseků, pak se přepíše text a teprve nakonec se smažou staré vektory.

## Co se nezveřejní

Pravidla jsou v `nastroje/index/soukromi.ts`.

- **Řízení soukromých osob** (dražby, exekuce, stavební řízení) se vynechá i s přílohami. Uvolnit nejde.
- **Nejistá položka** se zadrží: neznámý druh záznamu úřední desky, rodné číslo, datum narození, bydliště nebo dražební vyhláška v textu. Dříve zveřejněná podoba v indexu zůstává, dokud správce nerozhodne.

## Podklad pro feed (krok 2)

Tabulka `polozka_feedu` má typ, datum, název, odkaz, příznak nová/změněná a stav. **Feed smí ukázat jen stav `zverejneno`.** `zpracovava-se` čeká na přílohy, `zadrzeno` na správce, `odstraneno` z webu zmizelo.

## Co dělá počítač

Skeny, plakáty, staré `.doc` a PDF nad 12 MB cloud nepřečte. Označí je a dříve přečtený text nepřepíše. Na počítači:

```
npm run index:stahnout
npm run index:word
npm run index:ocr
npm run index:predat
```

Poslední příkaz předá texty do databáze a hlídač je při nejbližším běhu zařadí.

## Zprávy a příkazy správce

Zpráva přijde e-mailem, když zdroj selže třikrát po sobě (jednou, a pak při obnovení), běh spadne, položka opakovaně nejde zpracovat, z webu zmizí najednou víc než 20 dokumentů, nebo něco nového čeká na správce či počítač. Obsahuje jen počty a názvy zdrojů, nikdy název zadržené položky. Bez nastaveného e-mailu je zpráva jen ve Workers Logs.

Známé omezení: kdyby se úloha vůbec nespustila, zpráva nepřijde. Poslední běh ukáže příkaz `stav`.

| Příkaz (pracuje s ostrou databází) | Co udělá |
|---|---|
| `npm run hlidac -- stav` | poslední běhy, výpadky, co čeká na počítač |
| `npm run hlidac -- zadrzene` | zadržené položky a důvody |
| `npm run hlidac -- uvolnit <adresa>` | položku i přílohy zveřejní při nejbližším běhu |
| `npm run hlidac -- smazat-zmizele` | dokončí zastavené hromadné mazání |

## Proč tyto služby Cloudflare

Limity ověřené v dokumentaci 26. 12. 2026.

- **Workflows ano:** každý krok má vlastní opakování a vlastní čas procesoru, výpadek uprostřed nezahodí hotovou práci.
- **Samostatný Worker ano:** chyba hlídače ani čtečka PDF neovlivní stránku Ucha.
- **Workers AI ano:** embeddingy stejným modelem jako dosud (bge-m3) a převod `.docx` a `.odt`.
- **Queues ne:** web obce se má číst po jednom požadavku, pořadí a opakování dává Workflow.
- **R2 ne:** originály jsou na webu obce a text je v D1. Hodit se bude pro zvuk podcastu.

## Nasazení

Až po výslovném souhlasu Tomáše, přesně v tomto pořadí:

1. `npx wrangler d1 migrations apply prisovicke-ucho --remote` přidá tabulky. Stránky Ucha se to nedotkne.
2. `npm run index:stahnout`, `npm run index:word`, `npm run index:ocr`, `npm run index:zpracovat`.
3. `npm run index:nahrat` zapíše rozdíly a výchozí stav hlídače. Bez něj by první běhy stahovaly celý web znovu a texty ze skenů by neznaly.
4. E-mail (může přijít později): odesílací doménu zapnout v Cloudflare Email Service a nastavit `npx wrangler secret put SPRAVCE_EMAIL -c wrangler.hlidac.jsonc` a stejně `ODESILATEL_EMAIL`.
5. `npm run hlidac:deploy`. Po první celé hodině zkontrolovat `npm run hlidac -- stav`.

Od té chvíle `index:nahrat` odmítne běžet, protože databázi vlastní hlídač. Úplnou obnovu z počítače vynutí `npm run index:nahrat -- --obnovit`.
