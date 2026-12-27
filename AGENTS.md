# prisovice.drbik.cz

Projekt webu **prisovice.drbik.cz**, živého a aktivního webu o Příšovicích. Tomáš na něm sleduje činnost zvolených zastupitelů a dává ji k dispozici občanům. Web má tři části:

- **Ucho** (`/`) přijímá hlasové podněty a dotazy občanů. Odpověď z veřejného zdroje dokládá citací, jinak dotaz převezme správce.
- **Tlampač** (`/tlampac/`) přináší zprávy o dění v obci. Příspěvky jsou v `src/content/tlampac/`.
- **Kukátko** (`/kukatko/`) ukazuje novinky z webu obce, které sbírá hlídač.

Web se jmenuje prisovice.drbik.cz. „Ucho“ je jen název jedné stránky, ne celého webu. Repozitář na GitHubu je `drbik/prisovice`. Názvy místní složky a Workerů (`prisovicke-ucho`) jsou technické, zůstávají z doby, kdy web měl jen Ucho. Starší dokumenty v `docs/` někdy píší „ucho“ i o celém webu.

Složka `podcast/` je příprava podcastu, který poběží na počítači Bruno. Při práci na něm čti [podcast/AGENTS.md](podcast/AGENTS.md).

Před prací otevři [STAV.md](STAV.md) a zkontroluj pracovní strom.

## Vlastní web, oddělený od Nezávislých (Tomáš 27. 12. 2026)

- prisovice.drbik.cz je Tomášův vlastní projekt a má být úplně oddělený od webu nezavisli-prisovice.cz. Ten zůstává jen jako jednoduchá informativní stránka, která pomohla kandidátům ve volbách, a drží se funkční.
- Toto rozhodnutí má přednost před staršími místy v README, PRD, `docs/` a v podkladech, která web popisují jako nadstavbu webu Nezávislých, uvádějí je jako provozovatele, přebírají jejich vzhled nebo počítají s adresou `/ucho`.
- Nové vazby na web Nezávislých nepřidávej. Dosavadní (odkazy v příspěvcích Tlampače, 24 karet projektů v indexu a jejich označení u odpovědí) odstraňuj až na Tomášův pokyn.

## Větve a nasazení

- Hlavní větev je `main` a je v ní kód celého webu i hlídače. Nová práce vychází z ní a vrací se do ní.
- Nasazuje se z hlavní větve a jen na výslovný pokyn: web příkazem `npm run deploy` (Worker `prisovicke-ucho`), hlídač příkazem `npm run hlidac:deploy` (Worker `prisovicke-ucho-hlidac`). Nasazení ze starší větve by z webu odstranilo Kukátko nebo nový vzhled.

## Rozhodnutí, která platí při každé změně

- Rozsah MVP a produktová rozhodnutí ověř v [PRD](docs/PRD.md) a v [projektových podkladech](docs/projektove-pokyny-a-rozhodnuti.md). Před prací otevři část podkladů k dané úloze. Obsahují i schválené výjimky a rozhodnutí k úlohám.
- Při práci se zdroji, indexem, tématy nebo ukázkami čti v podkladech oddíly „Rozhodnutí“ k dané oblasti a její dokumentaci. Odpověď čerpá výhradně z doložených úryvků. Minimalizuj osobní údaje. V MVP se audio neukládá.
- Při zásahu do dosavadní vazby na web Nezávislých čti [oblasti a web](docs/oblasti-a-web.md). Zdroje ve vedlejším WEB_Prisovice jsou odsud jen ke čtení. Nasazení vyžaduje výslovný pokyn a patří do správného projektu.
- Před změnou architektury otevři v podkladech „Zásady pro kód“. Rozšíření MVP vyžaduje souhlas uživatele.

## Cloudflare

- Tomáš má placený tarif Workers Paid (5 USD měsíčně, potvrzeno 26. 12. 2026). Při návrhu řešení z něj vycházej: zvaž a zdůvodni, které související možnosti Cloudflare tarif nabízí (například Cron Triggers, Queues, Workflows, D1, Vectorize, R2, Workers AI) a proč je použít nebo ne, než navrhneš jinou službu nebo běh na vlastním počítači.
- Limity a ceny před rozhodnutím ověř v aktuální dokumentaci Cloudflare, mění se.

## Ověření

- Po změně ukázek nebo obnově indexu spusť z kořene `npx tsx nastroje/index/kontrola-ukazek.ts` s dostupnými závislostmi. Očekává se úspěšný výsledek, čekající dotaz má zůstat bez zdroje. Před ostrým spuštěním rozliš místní test a práci s reálnými daty.
- Pro lokální start čti [README](README.md). Při potřebě zkušebního přístupu z telefonu otevři „Zkouška z telefonu přes domácí síť“ v [podkladech](docs/projektove-pokyny-a-rozhodnuti.md).
- Při změně příkazu, cesty nebo odpovědnosti oprav dotčený pokyn ve stejné změně a ověř ho. Výsledek a další krok zapiš do [STAV.md](STAV.md).
