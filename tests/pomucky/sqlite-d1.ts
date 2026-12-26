// D1 a Vectorize pro testy: skutečné SQL nad SQLite v paměti se stejnými migracemi jako ostrá databáze.
import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { PrikazD1, VazbaD1, VazbaVectorize } from '../../src/lib/odpovedi/cloudflare';

export function vytvorD1(soubor = ':memory:') {
  const sqlite = new DatabaseSync(soubor);
  for (const migrace of readdirSync('migrations').sort()) sqlite.exec(readFileSync(`migrations/${migrace}`, 'utf8'));
  // Po každém zápisu. Test tak vidí, co by viděl čtenář uprostřed aktualizace.
  let poZapisu = () => {};
  const spustit = (sql: string, hodnoty: unknown[]) => ({ results: sqlite.prepare(sql).all(...(hodnoty as SQLInputValue[])) });
  const priprav = (sql: string, hodnoty: unknown[] = []): PrikazD1 & { proved(): unknown } => ({
    bind: (...nove) => {
      if (nove.length > 100) throw new Error('D1 dovolí nejvýš 100 hodnot.');
      return priprav(sql, nove);
    },
    all: async <T,>() => {
      const vysledek = spustit(sql, hodnoty) as { results: T[] };
      if (!/^\s*SELECT/i.test(sql)) poZapisu();
      return vysledek;
    },
    run: async () => { spustit(sql, hodnoty); poZapisu(); },
    proved: () => spustit(sql, hodnoty),
  });
  const db: VazbaD1 = {
    prepare: (sql) => priprav(sql),
    async batch(prikazy) {
      sqlite.exec('BEGIN');
      try {
        const vysledky = prikazy.map((x) => (x as ReturnType<typeof priprav>).proved());
        sqlite.exec('COMMIT');
        poZapisu();
        return vysledky;
      } catch (chyba) {
        sqlite.exec('ROLLBACK');
        throw chyba;
      }
    },
  };
  return { db, sqlite, sledovat: (f: () => void) => { poZapisu = f; } };
}

export function vytvorVectorize() {
  const vektory = new Map<string, number[]>();
  const vazba: VazbaVectorize = {
    query: async () => ({ matches: [] }),
    upsert: async (davka) => { for (const v of davka) vektory.set(v.id, v.values); },
    deleteByIds: async (id) => { for (const i of id) vektory.delete(i); },
    describe: async () => ({ vectorCount: vektory.size }),
  };
  return { vazba, vektory };
}
