import type { IndexZdroju, ZapisIndexu } from './rozhrani';
import type { NalezenyUsek, TypDokumentu, Usek, WebZdroje, ZdrojovyDokument } from './typy';
import { nejnovejsiZapis, VZOR_NAZVU_ZAPISU } from './zapisy';

// Vlastní minimální popis vazeb D1 a Vectorize. Typy Workers by se tloukly s typy prohlížeče (src/env.d.ts).
export interface PrikazD1 {
  bind(...hodnoty: unknown[]): PrikazD1;
  all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  run(): Promise<unknown>;
}

export interface VazbaD1 {
  prepare(sql: string): PrikazD1;
  batch(prikazy: PrikazD1[]): Promise<unknown[]>;
}

export interface VazbaVectorize {
  query(vektor: number[], moznosti: { topK: number; returnValues?: boolean; returnMetadata?: 'none' }): Promise<{ matches: { id: string; score: number }[] }>;
  upsert(vektory: { id: string; values: number[] }[]): Promise<unknown>;
  deleteByIds(id: string[]): Promise<unknown>;
  describe(): Promise<{ vectorCount?: number; vectorsCount?: number }>;
}

interface RadekUseku {
  id: string;
  dokument_id: string;
  poradi: number;
  strana: number | null;
  hlavicka: string;
  text: string;
  url: string;
  nazev: string;
  web: WebZdroje;
  typ: TypDokumentu;
  zverejneno: string | null;
  zmeneno: string | null;
  mesic_nahrani: string | null;
  otisk: string;
  stazeno: string;
  nadrazeny_url: string | null;
}

interface RadekDokumentu {
  id: string;
  url: string;
  nazev: string;
  web: WebZdroje;
  typ: TypDokumentu;
  zverejneno: string | null;
  zmeneno: string | null;
  mesic_nahrani: string | null;
  otisk: string;
  stazeno: string;
  nadrazeny_url: string | null;
}

const SLOUPCE_DOKUMENTU = ['url', 'nazev', 'web', 'typ', 'zverejneno', 'zmeneno', 'mesicNahrani', 'otisk', 'stazeno', 'nadrazenyUrl'] as const;
const DAVKA_EMBEDDINGU = 50;
const DAVKA_MAZANI = 500;

function poDavkach<T>(polozky: T[], velikost: number) {
  const davky: T[][] = [];
  for (let i = 0; i < polozky.length; i += velikost) davky.push(polozky.slice(i, i + velikost));
  return davky;
}

export function vytvorIndexCloudflare(db: VazbaD1, vektory: VazbaVectorize): IndexZdroju & ZapisIndexu {
  const index: IndexZdroju & ZapisIndexu = {
    async hledatVektorem(vektor, pocet) {
      const { matches } = await vektory.query(vektor, { topK: pocet, returnValues: false, returnMetadata: 'none' });
      return matches.map((m) => ({ id: m.id, skore: m.score }));
    },

    async hledatSlovy(dotazFts, pocet) {
      const { results } = await db
        .prepare(`SELECT u.id AS id, bm25(usek_fts, 2.0, 1.0) AS skore
          FROM usek_fts JOIN usek u ON u.cislo = usek_fts.rowid
          WHERE usek_fts MATCH ?1 ORDER BY skore LIMIT ?2`)
        .bind(dotazFts, pocet)
        .all<{ id: string; skore: number }>();
      return results;
    },

    async nacistUseky(id) {
      if (!id.length) return [];
      const { results } = await db
        .prepare(`SELECT u.id, u.dokument_id, u.poradi, u.strana, u.hlavicka, u.text,
            d.url, d.nazev, d.web, d.typ, d.zverejneno, d.zmeneno, d.mesic_nahrani, d.otisk, d.stazeno, d.nadrazeny_url
          FROM usek u JOIN zdrojovy_dokument d ON d.id = u.dokument_id
          WHERE u.id IN (${id.map((_, i) => `?${i + 1}`).join(', ')})`)
        .bind(...id)
        .all<RadekUseku>();
      return results.map((r): NalezenyUsek => ({
        id: r.id,
        dokumentId: r.dokument_id,
        poradi: r.poradi,
        strana: r.strana,
        hlavicka: r.hlavicka,
        text: r.text,
        dokument: {
          id: r.dokument_id,
          url: r.url,
          nazev: r.nazev,
          web: r.web,
          typ: r.typ,
          zverejneno: r.zverejneno,
          zmeneno: r.zmeneno,
          mesicNahrani: r.mesic_nahrani,
          otisk: r.otisk,
          stazeno: r.stazeno,
          nadrazenyUrl: r.nadrazeny_url,
        },
      }));
    },

    async nejnovejsiZapis(organ, pocetUseku) {
      const { results: zapisy } = await db
        .prepare(`SELECT id, nazev FROM zdrojovy_dokument WHERE typ = 'pdf' AND nazev LIKE 'Zápis%' AND nazev LIKE ?1 LIMIT 400`)
        .bind(VZOR_NAZVU_ZAPISU[organ])
        .all<{ id: string; nazev: string }>();
      const zapis = nejnovejsiZapis(zapisy);
      if (!zapis) return [];
      const { results } = await db
        .prepare('SELECT id FROM usek WHERE dokument_id = ?1 ORDER BY poradi LIMIT ?2')
        .bind(zapis.id, pocetUseku)
        .all<{ id: string }>();
      return (await index.nacistUseky(results.map((r) => r.id))).sort((a, b) => a.poradi - b.poradi);
    },

    async nacistDokument(id) {
      const { results: [d] } = await db.prepare('SELECT * FROM zdrojovy_dokument WHERE id = ?1').bind(id).all<RadekDokumentu>();
      if (!d) return null;
      const { results } = await db
        .prepare('SELECT id, dokument_id AS dokumentId, poradi, strana, hlavicka, text FROM usek WHERE dokument_id = ?1 ORDER BY poradi')
        .bind(id)
        .all<Usek>();
      return {
        dokument: {
          id: d.id, url: d.url, nazev: d.nazev, web: d.web, typ: d.typ, zverejneno: d.zverejneno, zmeneno: d.zmeneno,
          mesicNahrani: d.mesic_nahrani, otisk: d.otisk, stazeno: d.stazeno, nadrazenyUrl: d.nadrazeny_url,
        },
        useky: results,
      };
    },

    async vymenitDokument(dokument, useky, spocitatVektory) {
      const stary = await index.nacistDokument(dokument.id);
      const stare = new Map(stary?.useky.map((u) => [u.id, u]));
      const zmenene = useky.filter((u) => {
        const puvodni = stare.get(u.id);
        return !puvodni || puvodni.text !== u.text || puvodni.hlavicka !== u.hlavicka || puvodni.strana !== u.strana;
      });
      const nove = new Set(useky.map((u) => u.id));
      const zanikle = [...stare.keys()].filter((id) => !nove.has(id));
      const stejnyDokument = stary && SLOUPCE_DOKUMENTU.every((s) => s === 'stazeno' || stary.dokument[s] === dokument[s]);
      if (stejnyDokument && !zmenene.length && !zanikle.length) return null;

      // 1. Vektory předem. Vektor úseku, který v D1 ještě není, hledání přeskočí, takže případný pád v této chvíli nevadí
      //    a opakování spočítá všechno znovu.
      for (const davka of poDavkach(zmenene, DAVKA_EMBEDDINGU)) {
        const hodnoty = await spocitatVektory(davka);
        await vektory.upsert(davka.map((u, i) => ({ id: u.id, values: hodnoty[i] })));
      }
      // 2. Dokument i všechny jeho úseky v jedné transakci (batch je v D1 transakce).
      await db.batch([
        db.prepare(`INSERT INTO zdrojovy_dokument (id, url, nazev, web, typ, zverejneno, zmeneno, mesic_nahrani, otisk, stazeno, nadrazeny_url)
            VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)
            ON CONFLICT (id) DO UPDATE SET nazev = ?3, web = ?4, typ = ?5, zverejneno = ?6, zmeneno = ?7, mesic_nahrani = ?8, otisk = ?9, stazeno = ?10, nadrazeny_url = ?11`)
          .bind(dokument.id, dokument.url, dokument.nazev, dokument.web, dokument.typ, dokument.zverejneno, dokument.zmeneno,
            dokument.mesicNahrani, dokument.otisk, dokument.stazeno, dokument.nadrazenyUrl),
        ...zmenene.map((u) => (stare.has(u.id)
          ? db.prepare('UPDATE usek SET strana = ?2, hlavicka = ?3, text = ?4 WHERE id = ?1').bind(u.id, u.strana, u.hlavicka, u.text)
          : db.prepare('INSERT INTO usek (id, dokument_id, poradi, strana, hlavicka, text) VALUES (?1, ?2, ?3, ?4, ?5, ?6)')
            .bind(u.id, u.dokumentId, u.poradi, u.strana, u.hlavicka, u.text))),
        db.prepare('INSERT OR IGNORE INTO vektor_ke_smazani (id) SELECT value FROM json_each(?1)').bind(JSON.stringify(zanikle)),
        db.prepare('DELETE FROM usek WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(zanikle)),
      ]);
      return zmenene.length;
    },

    async smazatDokument(id) {
      await db.batch([
        db.prepare('INSERT OR IGNORE INTO vektor_ke_smazani (id) SELECT id FROM usek WHERE dokument_id = ?1').bind(id),
        db.prepare('DELETE FROM usek WHERE dokument_id = ?1').bind(id),
        db.prepare('DELETE FROM zdrojovy_dokument WHERE id = ?1').bind(id),
      ]);
    },

    async uklidit() {
      // Úsek se stejným číslem mohl mezitím znovu vzniknout, jeho vektor zůstává.
      await db.prepare('DELETE FROM vektor_ke_smazani WHERE id IN (SELECT id FROM usek)').run();
      const { results } = await db.prepare('SELECT id FROM vektor_ke_smazani').all<{ id: string }>();
      for (const davka of poDavkach(results.map((r) => r.id), DAVKA_MAZANI)) {
        await vektory.deleteByIds(davka);
        await db.prepare('DELETE FROM vektor_ke_smazani WHERE id IN (SELECT value FROM json_each(?1))').bind(JSON.stringify(davka)).run();
      }
      return results.length;
    },

    async spocitat() {
      const [dokumentu, useku] = await db.batch([
        db.prepare('SELECT count(*) AS pocet FROM zdrojovy_dokument'),
        db.prepare('SELECT count(*) AS pocet FROM usek'),
      ]) as { results: { pocet: number }[] }[];
      const popis = await vektory.describe().catch(() => null);
      return {
        dokumentu: dokumentu.results[0].pocet,
        useku: useku.results[0].pocet,
        vektoru: popis?.vectorCount ?? popis?.vectorsCount ?? null,
      };
    },
  };
  return index;
}
