# prisovice.drbik.cz · stav a předání

## Aktuálně

Projekt webu **prisovice.drbik.cz**, vlastního webu Tomáše o Příšovicích. Má tři stránky: Ucho (`/`), Tlampač (`/tlampac/`) a Kukátko (`/kukatko/`). Od webu Nezávislých má být úplně oddělený, pravidla jsou v [AGENTS.md](AGENTS.md).

- **Hlavní větev** je `main` (do 27. 12. 2026 `ccr-0bd17529-03aszn`). Od 27. 12. 2026 je v ní sloučený nový vzhled, Kukátko i hlídač. Další práce i nasazení webu a hlídače vychází z ní.
- **Web** (Worker `prisovicke-ucho`) běží ve verzi ef004ffb se vzhledem Kyber.
- **[Hlídání webu obce](docs/hlidani-webu.md)** (Worker `prisovicke-ucho-hlidac`) běží každé dvě hodiny od 6 do 22, verze 1a888295. Zprávy správci chodí do Telegramu (@PrisoviceBot).
- **Zbývá:** ověřit první skutečnou novinku se shrnutím. Tomáš má rozhodnout o 24 kartách Nezávislých v indexu, o třech odkazech na jejich web v příspěvcích Tlampače a o `noindex`.
- **Podcast** (příprava): složka [podcast/](podcast/AGENTS.md) má zatím jen pokyny. Další krok je PRD s Tomášem.
- Podklad zadání indexu je v [docs/zadani-krok-8.md](docs/zadani-krok-8.md) a sled zkoušek v [plánu MVP](docs/plan-mvp.md).

**Návrat k původnímu vzhledu:** původní vzhled je pod značkou `vzhled-puvodni` (kód 4f2abb6, verze bd54caf2-078d-4e84-b9b3-a304911b48ed).

- Hned po nasazení: `npx wrangler rollback <předchozí verze>`. Data v D1 se nemění. Před nasazením sem proto zapiš verzi, která běžela těsně předtím.
- Později: vzít zpět jen commity vzhledu (`git revert`) a nasadit znovu. Samotné přepnutí verze by vrátilo i příspěvky Tlampače a opravy přidané mezitím.
- Změny vzhledu ukázat před nasazením Tomášovi místně. Nasadit jen na jeho výslovný pokyn.

## Nápady (neschválené)

- 26. 12. 2026 · Veřejný kanál v Telegramu s novinkami z webu obce, nápad Tomáše. Psal by do něj @PrisoviceBot jako správce kanálu. Návrh pravidel: jen nové položky se stavem `zverejneno` a s odkazem na původní stránku; chyby, zadržené položky a práce pro počítač zůstanou v soukromém chatu; popis kanálu řekne, že nejde o oficiální kanál obce. Doporučený postup: nejdřív pár týdnů sledovat novinky v soukromém chatu, potom rozhodnout. Je to rozšíření MVP, před prací je nutný souhlas Tomáše.

## Deník

- 27. 12. 2026 · Claude: na pokyn Tomáše založena složka `podcast/` s vlastním AGENTS.md. Podcast zůstává v tomto repozitáři. Na Brunovi nebude Node.js, a tedy ani Wrangler (dokumentace Cloudflare ho vyžaduje); s Cloudflare bude Bruno mluvit přes HTTPS API. Kód žádný, nic nenasazeno.

- 27. 12. 2026 · Claude: na pokyn Tomáše přejmenován repozitář na GitHubu z `drbik/prisovicke-ucho` na `drbik/prisovice`. Místní složka a Workery v Cloudflare se nemění. Jiné kopie: `git remote set-url origin https://github.com/drbik/prisovice.git`.

- 27. 12. 2026 · Claude: na pokyn Tomáše úklid větví. Hlavní větev přejmenována na `main`, sloučené větve a čtyři jejich pracovní složky smazány. PR 11 (`claude/odpoved-zasedani`, zápis odpovědi k čekajícímu tématu) Tomáš zrušil, je zavřený bez sloučení a větev je smazaná (poslední commit a4cb1aa). Zůstává jen místní `zaloha/hlidani-webu-pred-upravou`, tu nepushovat.

- 27. 12. 2026 · Claude: na pokyn Tomáše nasazen web (verze ef004ffb-5024-4a06-a63f-9ebda123d829, kód f988d04), bez migrace. **Těsně předtím běžela ff677592-7bf0-4d6a-93d6-c2136bb242d3**, návrat: `npx wrangler rollback ff677592-7bf0-4d6a-93d6-c2136bb242d3`. Web se jmenuje prisovice.drbik.cz a jako provozovatel i autor Tlampače je uveden Tomáš Drbohlav (obojí v `src/lib/web.ts`). Z příspěvku o volbách odstraněno poděkování. 338 testů, `astro check` a build bez chyb, tři stránky ověřeny na ostré adrese.

- 27. 12. 2026 · Claude: na pokyn Tomáše sloučeno do hlavní větve: nový vzhled (`claude/novy-vzhled`, s Kukátkem) a hlídač (`claude/hlidani-webu`). Web se v dokumentech jmenuje prisovice.drbik.cz, „Ucho“ je jen jedna ze tří stránek. Tomáš rozhodl, že web je jeho vlastní projekt, úplně oddělený od Nezávislých. Nic nenasazeno. Ověřeno: 338 testů, `astro check` a build bez chyb, zkušební sestavení hlídače, kontrola 20 ukázek. Odesláno na GitHub. Živá verze PRD v Claude Docs opravená není.

- 27. 12. 2026 · Claude: na pokyn Tomáše nasazen web Ucha (verze ff677592-7bf0-4d6a-93d6-c2136bb242d3, kód 09cd71d), bez migrace. **Těsně předtím běžela 270dcdff-7097-4138-b658-36334c3756f6**, návrat: `npx wrangler rollback 270dcdff-7097-4138-b658-36334c3756f6`. Ostré stránky /, /tlampac/ a /kukatko/ odpovídají, skripty povolují odkazy na nový Tlampač. Klikací citace u skutečné odpovědi nezkoušena.

- 27. 12. 2026 · Claude: citace na prisovice.drbik.cz/tlampac/ jsou povolené jako odkazy (hlídač od dneška indexuje Tlampač pod touto adresou). Mimo vzhled, samostatný commit. 339 testů, `astro check` a build bez chyb. **Web nenasazen.**

- 26. 12. 2026 · Claude: na výslovný pokyn Tomáše nasazen vzhled Kyber na zkoušku naživo (verze 270dcdff-7097-4138-b658-36334c3756f6, kód 66ae79f), jen Worker `prisovicke-ucho`, bez migrace. **Těsně předtím běžela bd54caf2-078d-4e84-b9b3-a304911b48ed**, návrat: `npx wrangler rollback bd54caf2-078d-4e84-b9b3-a304911b48ed`. Přidán přepínač světlého vzhledu (`public/vzhled.js`, `src/skripty/vzhled.ts`): výchozí je tmavý, volba zůstává v prohlížeči. Kontrast ve světlém nejméně 5,9 : 1 (měřeno před zesílením žluté u Ucha). Na ostré adrese ověřeno: tři stránky, 45 témat, Kukátko, přepínač i po novém načtení, šířka 1280 a 375 px. Vzkaz se na ostré adrese neposílal. Neověřeno: skutečný telefon, mikrofon, čtečka. Další krok: Tomáš vyzkouší a rozhodne, jestli vzhled zůstane.

- 26. 12. 2026 · Claude: na pokyn Tomáše postaven vzhled Kyber na větvi `claude/novy-vzhled` (kód 6ae91fa), nenasazeno. Logo s nápisem v hlavičce Tomáš nechtěl. Beze změny D1, API, odpovědí a hlídače. Změny chování: hlasy postav jsou v rozbalovacím seznamu se jmény, filtr typu je sbalený, Tlampač je bez mapy (rozhodl Tomáš, kód i obrázky mapy jsou odstraněné, zůstaly pod značkou `vzhled-puvodni`), stránky mimo obraz mají `inert`. Ověřeno místně na šířce 1280 a 375 px: 339 testů, sestavení, ostré CSP, kontrast nejméně 8,9 : 1, ovládací prvky od 44 px, písmo od 16 px, celý psaný vzkaz s falešnou AI. Neověřeno: skutečný telefon, nahrávání mikrofonem, čtečka. Další krok: Tomáš vzhled posoudí, potom případně nasazení na jeho pokyn. Verze pro návrat: bd54caf2.

- 26. 12. 2026 · Claude: šest návrhů redesignu prisovice.drbik.cz (Nahlas a čitelně, Rozhovor, Vývěska, Rozhlas, Rejstřík a na přání Tomáše Denní přehled, odlehčená verze vzhledu aidailybrief.ai), každý pro počítač i telefon: https://claude.ai/artifact/VMDzWcgmpN2mvFhT8aQvbF (soukromé plátno Tomáše). Zadání Tomáše: vzhled musí být úplně odlišný od nezavisli-prisovice.cz a v každém případě zůstane rolování stránek do strany s jasným oddělením stránek (sloupce vedle sebe odmítl jako nepřehledné). Líbí se mu efekty supabase.com, „trochu cyber“: na plátně je k tomu sedmý návrh „Kyber“. Tím se mění starší pravidlo „barvy a písma podle webu“ v podkladech a v PRD, přepsat ho až po výběru směru. Přístupnost živého webu: Tab prochází i skryté obrazovky, Tlampač a Kukátko nemají vlastní `main`, rámeček fokusu má na zeleném pozadí kontrast 2,5 : 1, filtry mají 36 px a přepínač obrazovek 34 px na výšku. Kód beze změny. Další krok: Tomáš vybere směr.

- 26. 12. 2026 · Na pokyn Tomáše nasazeno Kukátko (verze bd54caf2, kód 4f2abb6), jen Worker `prisovicke-ucho`, bez migrace. Ověřeno na ostré adrese: všech 402 zveřejněných položek a 3 příspěvky Tlampače, žádná z 64 nezveřejněných, vzhled na šířce 1280 a 375 px. První sekundy po nasazení vracelo `/api/kukatko` 404, než se verze rozšířila. Předchozí verze pro návrat: ec3d0ab5.

- 26. 12. 2026 · Postaven feed Kukátko (jméno vybral Tomáš): prostý seznam po dnech jako seznam změn u softwaru, zprávy ve stejném formátu jako v Telegramu, design později. Hledání bez diakritiky, typ, období, vypnutí Tlampače, donačítání po dávkách. Ukazuje jen stav `zverejneno`. Ověřeno místně se 402 zveřejněnými položkami přečtenými z ostré D1 (jen čtení) na šířce 1280 a 375 px, zkušební zadržená položka se neukázala. V názvech těch 402 položek se nenašlo jméno soukromé osoby. Starší položky shrnutí nemají. Tomáš rozhodl ukázat všechny starší položky. Kontrola jmen ve shrnutích (`src/hlidac/shrnuti.ts`) je jen odhad podle velkých písmen, Tomáš rozhodl nechat ji beze změny.

- 27. 12. 2026 · Na pokyn Tomáše nasazen hlídač (verze 1a888295, větev `claude/hlidani-webu`, bez migrace). První nasazení 3bb3da06 ukázalo chybu: přestěhované příspěvky Tlampače prošly jako duplicity starých a z indexu vypadly (asi 5 minut). Opraveno (maže se před ukládáním, test), u zdroje prisovice.drbik.cz/tlampac/ jednou ručně vynulována `znacka`. Ověřeno v ostré D1: 3 příspěvky Tlampače s novými adresami, 24 karet, dokumenty Podkladů pryč. Zbývá: odkazy na Tlampač budou na webu Ucha klikací až po přenesení změny do větve webu (`claude/novy-vzhled`).

- 27. 12. 2026 · Web Nezávislých na pokyn Tomáše zrušil Tlampač (je na prisovice.drbik.cz) i Podklady pro chat, obě adresy vracejí 404. Nasazený hlídač kvůli tomu v kroku „web Nezávislých“ končí chybou a neaktualizuje ani karty. Opraveno na `claude/hlidani-webu`: Tlampač se čte z prisovice.drbik.cz/tlampac/, Podklady se nestahují; 331 testů a `astro check` bez chyb. **Nenasazeno.** Po nasazení (`npm run hlidac:deploy`) hlídač z indexu odstraní čtyři dokumenty Podkladů a tři příspěvky Tlampače nahradí novými adresami. Citace na prisovice.drbik.cz budou na webu Ucha klikací, až se změna dostane do nasazované větve webu (`claude/novy-vzhled` ji nemá).

- 26. 12. 2026 · Se souhlasem Tomáše nasazeny migrace 0005 a 0006 a hlídač se zprávami o novinkách (verze 147ac7d1, kód bf747c9). Všech 466 dosavadních položek je označených jako ohlášené, obě tajemství Telegramu zůstala. Ruční běh v ostrém provozu skončil za 30 s bez chyby a bez novinek. Skutečná zpráva o novince a shrnutí v ostrém běhu se ověří při první změně webu, spuštění rozvrhem ve 22:17.

- 26. 12. 2026 · Zpráva o novinkách má formátovanou podobu (`sendRichMessage`) podle ukázky, kterou Tomáš viděl. Když ji Telegram odmítne (4xx), pošle se prostá, po výpadku ne. Slovo „automaticky“ u shrnutí Tomáš nechce. Model čte až 20 000 znaků. Nalezená chyba: PDF vložená do prohlížeče v rámu (`iframe`, 10 stránek obce) index neviděl. Nové už hlídač vezme, starých deset stránek se doplní, až se změní, nebo při novém sestavení indexu na počítači. Nenasazeno, čeká na souhlas s migracemi 0005 a 0006.

- 26. 12. 2026 · Shrnutí novinek zpřesněno podle Tomáše: až dvě věty, u žádosti na co se kdo ptá, u odpovědi co obec odpověděla, obě pod sebou podle čísla jednacího. Kontrola nově zahazuje i platy a model má druhý pokus. Zkouška na 32 skutečných položkách: shrnutí má 26 z 28, které mají text. Nenasazeno, čeká na souhlas s migracemi 0005 a 0006.

- 26. 12. 2026 · Na přání Tomáše zpráva o novinkách jednou větou řekne, o čem dokument je (`src/hlidac/shrnuti.ts`, migrace `0006_shrnuti_novinek.sql`). Zkouška na 32 skutečných položkách od 1. 10. 2026 (jen čtení ostré D1): použitelná věta u 25, bez textu 4, zahozené kontrolou 3. Nenasazeno. Verze bez shrnutí je commit 88a0c8e. Veřejný kanál by před zveřejněním shrnutí potřeboval přísnější kontrolu osobních údajů.

- 26. 12. 2026 · Bot @PrisoviceBot založen, tajné hodnoty jsou ve Workeru a zkušební zpráva dorazila (potvrdil Tomáš). Na jeho přání doplněna zpráva o nových položkách hned po kontrole, migrace `0005_ohlasene_novinky.sql`. Místně ověřeno (324 testů), nenasazeno.

- 26. 12. 2026 · Na pokyn Tomáše nasazeno hlídání webu (verze d2775f88): migrace 0004, `index:nahrat` (smazána jen dražební vyhláška, 584 dokumentů), Worker. První běh spuštěný ručně skončil za 32 s bez chyby. Spuštění budíkem, embeddingy a zápis do Vectorize z hlídače se ověří při prvním běhu podle rozvrhu a první změně webu. Stránka Ucha se znovu nenasazovala, oprava odkazu v ukázce 16 proto na webu ještě není.

- 26. 12. 2026 · Hlídání webu (krok 1): Worker `prisovicke-ucho-hlidac` s Cron Triggerem a Workflow, společná logika indexu v `nastroje/index/sestaveni.ts`, `index:nahrat` už index nemaže. Ověřeno: 317 testů, `astro check` a build bez chyb, kontrola ukázek zelená. Běh z výchozího stavu proti živému webu (jen čtení) nechal 584 z 585 dokumentů beze změny a odstranil jeden, dražební vyhlášku, kterou starší pravidlo propustilo. Ten samý běh prošel i ve `wrangler dev` s místní D1. Neověřeno, protože to jde až v Cloudflare: Workers AI (embeddingy, převod `.docx`), zápis do Vectorize a odeslání zprávy správci. Ukázka 16 a otázka Q10 míří na nový soubor zápisu rady ze 17. 9. 2026 (obec opravila číslo na 14/2026).
- 26. 12. 2026 · K rozhodnutí Tomáše: co s dříve zařazenými přílohami, které hlídač označil k posouzení. Sám je nesmaže. Seznam: `npm run hlidac -- zadrzene`.

- 26. 12. 2026 · Na pokyn Tomáše nasazeno (verze ec3d0ab5): prisovice.drbik.cz má dvě obrazovky vedle sebe, Ucho na / a Tlampač na /tlampac/. /ucho neexistuje. Příspěvky Tlampače pro tuto adresu jsou v src/content/tlampac (kopie z webu, nový příspěvek se přidává sem; web má dál svůj Tlampač), místa na mapě v src/lib/tlampac/projekty.ts. Nepřenesené: tlačítko pro chat s podklady a analytika. Necommitnuto. Další krok: společná databáze pro Tlampač a Ucho; index Ucha čte Tlampač stále z webu.

- 13. 12. 2026 · Commitnuta oprava cest: `index:stahnout` čte karty webu z `Projekty\WEB_Prisovice`, zadání kroku 8 odkazuje na nové složky. Obě cesty na disku existují.

- 8. 12. 2026 · Společný vstup v AGENTS.md. Dosavadní pravidla včetně rozpracovaných oprav cest jsou v [projektových podkladech](docs/projektove-pokyny-a-rozhodnuti.md).

- 8. 12. 2026 · Nový Claude i Codex z kořene shodně určily test ukázek, web jen ke čtení, výslovný souhlas před nasazením a zápis do STAV.

- Místní test ukázek ověřil všech 20 citací a 22 vzorů čekajících dotazů.
