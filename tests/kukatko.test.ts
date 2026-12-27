import { describe, expect, it } from 'vitest';
import { nacistZObce, prispevkyTlampace, sestavitDavku, type PolozkaKukatka } from '../src/lib/kukatko/feed';
import { vytvorD1 } from './pomucky/sqlite-d1';

const polozka = (datum: string, nazev: string, typ: PolozkaKukatka['typ'] = 'rada', shrnuti: string | null = null): PolozkaKukatka =>
  ({ typ, datum, nazev, shrnuti, url: `https://prisovice.cz/${encodeURIComponent(nazev)}` });

describe('Kukátko', () => {
  it('z databáze vydá jen zveřejněné novinky', async () => {
    const { db, sqlite } = vytvorD1();
    const vlozit = sqlite.prepare(`INSERT INTO polozka_feedu (url, typ, nazev, datum, zmena, stav, duvod, nalezeno, zmeneno, ohlaseno, shrnuti)
      VALUES (?, ?, ?, ?, ?, ?, NULL, '2026-12-26T10:00:00.000Z', '2026-12-26T10:00:00.000Z', ?, NULL)`);
    const pridat = (nazev: string, stav: string, typ = 'rada', zmena = 'nova', ohlaseno: string | null = null) =>
      vlozit.run(`https://prisovice.cz/${nazev}`, typ, nazev, '2026-12-22', zmena, stav, ohlaseno);
    pridat('verejna', 'zverejneno');
    pridat('zadrzena', 'zadrzeno');
    pridat('ceka', 'zpracovava-se');
    pridat('smazana', 'odstraneno');
    pridat('upravena-stranka', 'zverejneno', 'stranka', 'zmenena', '2026-12-26T10:00:00.000Z');
    pridat('upravena-po-ohlaseni', 'zverejneno', 'rada', 'zmenena', '2026-12-26T10:00:00.000Z');

    expect((await nacistZObce(db)).map((p) => p.nazev).sort()).toEqual(['upravena-po-ohlaseni', 'verejna']);
  });

  it('bez data vezme den, kdy položku našel', async () => {
    const { db, sqlite } = vytvorD1();
    sqlite.exec(`INSERT INTO polozka_feedu (url, typ, nazev, datum, zmena, stav, nalezeno, zmeneno)
      VALUES ('https://prisovice.cz/x', 'rada', 'x', NULL, 'nova', 'zverejneno', '2026-12-20T08:00:00.000Z', '2026-12-20T08:00:00.000Z')`);
    expect((await nacistZObce(db))[0].datum).toBe('2026-12-20');
  });

  it('skládá den jako zprávu v Telegramu a počítá jen položky z obce', () => {
    const { dny } = sestavitDavku([
      polozka('2026-12-22', 'Zápis', 'rada'),
      polozka('2026-12-22', 'Hlášení', 'rozhlas'),
      polozka('2026-12-22', 'Příspěvek', 'tlampac'),
    ], {}, '2026-12-26');
    expect(dny).toHaveLength(1);
    expect(dny[0].zObce).toBe(2);
    expect(dny[0].skupiny.map((s) => s.nadpis)).toEqual(['Rozhlas', 'Zápisy rady', 'Tlampač']);
  });

  it('filtruje podle typu, období, Tlampače a hledá bez diakritiky', () => {
    const vse = [
      polozka('2026-12-22', 'Oprava vodovodu', 'uredni-deska'),
      polozka('2026-10-01', 'Zápis rady', 'rada', 'Rada schválila opravu chodníku.'),
      polozka('2025-03-05', 'Starý zápis', 'rada'),
      polozka('2026-12-20', 'Příspěvek o vodovodu', 'tlampac'),
    ];
    const nazvy = (filtr: Parameters<typeof sestavitDavku>[1]) =>
      sestavitDavku(vse, filtr, '2026-12-26').dny.flatMap((d) => d.skupiny.flatMap((s) => s.polozky.map((p) => p.nazev)));
    expect(nazvy({ typ: 'rada' })).toEqual(['Zápis rady', 'Starý zápis']);
    expect(nazvy({ obdobi: '30' })).toEqual(['Oprava vodovodu', 'Příspěvek o vodovodu']);
    expect(nazvy({ obdobi: '2025' })).toEqual(['Starý zápis']);
    expect(nazvy({ bezTlampace: true, hledat: 'VODOVOD' })).toEqual(['Oprava vodovodu']);
    expect(nazvy({ hledat: 'chodniku' })).toEqual(['Zápis rady']);
  });

  it('dávkuje po celých dnech a nic nevynechá ani nezdvojí', () => {
    const vse = Array.from({ length: 70 }, (_, i) => polozka(`2026-11-${String(1 + Math.floor(i / 7)).padStart(2, '0')}`, `p${i}`));
    const videne: string[] = [];
    let pred: string | undefined;
    do {
      const davka = sestavitDavku(vse, { pred }, '2026-12-26');
      videne.push(...davka.dny.flatMap((d) => d.skupiny.flatMap((s) => s.polozky.map((p) => p.nazev))));
      pred = davka.dalsi ?? undefined;
    } while (pred);
    expect(videne).toHaveLength(70);
    expect(new Set(videne).size).toBe(70);
  });

  it('přečte z příspěvků Tlampače název, datum a kotvu', () => {
    expect(prispevkyTlampace.length).toBeGreaterThan(0);
    for (const p of prispevkyTlampace) {
      expect(p.nazev).not.toBe('');
      expect(p.datum).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(p.url).toMatch(/^\/tlampac\/#prispevek-[a-z0-9-]+$/);
    }
  });
});
