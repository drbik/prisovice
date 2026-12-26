// Samostatný Worker prisovicke-ucho-hlidac: každou hodinu projde web obce a doplní databázi Ucha. Stránku Ucha neobsluhuje,
// takže chyba hlídání ani jeho nasazení se jí nedotkne. Nastavení je ve wrangler.hlidac.jsonc.
import { WorkflowEntrypoint, type KrokWorkflow } from 'cloudflare:workers';
import { vytvorStahovac } from '../../nastroje/index/sit';
import { ROZMERU_VEKTORU, vytvorCloudflareAi, type VazbaAi } from '../lib/ai/cloudflare';
import { vytvorIndexCloudflare, type VazbaD1, type VazbaVectorize } from '../lib/odpovedi/cloudflare';
import { spustitBeh } from './beh';
import { textPdf } from './pdf';
import type { Krok, Prostredi } from './typy';

interface Vazby {
  AI: VazbaAi & { toMarkdown(soubor: { name: string; blob: Blob }): Promise<{ format: string; data?: string }> };
  DB: VazbaD1;
  VECTORIZE: VazbaVectorize;
  HLIDANI: { create(moznosti: { id: string }): Promise<unknown> };
  EMAIL?: { send(zprava: { from: string; to: string; subject: string; text: string }): Promise<unknown> };
  // Workers Secrets. Bez nich jde upozornění jen do Workers Logs.
  SPRAVCE_EMAIL?: string;
  ODESILATEL_EMAIL?: string;
  // Jen lokálně v .dev.vars: místo Workers AI a Vectorize prázdné vektory.
  FALESNE_AI?: string;
}

const falesnyVectorize: VazbaVectorize = {
  query: async () => ({ matches: [] }),
  upsert: async () => null,
  deleteByIds: async () => null,
  describe: async () => ({}),
};

function vytvorProstredi(env: Vazby): Prostredi {
  const falesne = Boolean(env.FALESNE_AI);
  const ai = vytvorCloudflareAi(env.AI);
  return {
    db: env.DB,
    index: vytvorIndexCloudflare(env.DB, falesne ? falesnyVectorize : env.VECTORIZE),
    vektory: falesne ? async (texty) => texty.map(() => new Array<number>(ROZMERU_VEKTORU).fill(0)) : (texty) => ai.vektory(texty),
    stahovac: vytvorStahovac(),
    textPdf,
    async naMarkdown(nazev, data) {
      if (falesne) return null;
      const vysledek = await env.AI.toMarkdown({ name: nazev, blob: new Blob([data as Uint8Array<ArrayBuffer>]) });
      return vysledek.format === 'markdown' && vysledek.data ? vysledek.data : null;
    },
    async upozornit({ predmet, text }) {
      console.warn(`${predmet}\n${text}`);
      if (env.EMAIL && env.SPRAVCE_EMAIL && env.ODESILATEL_EMAIL) {
        await env.EMAIL.send({ from: env.ODESILATEL_EMAIL, to: env.SPRAVCE_EMAIL, subject: predmet, text });
      }
    },
    ted: () => new Date().toISOString(),
  };
}

export class HlidaniWebu extends WorkflowEntrypoint<Vazby> {
  async run(udalost: { instanceId: string }, krokWorkflow: KrokWorkflow) {
    const krok: Krok = (nazev, prace) =>
      krokWorkflow.do(nazev, { retries: { limit: 2, delay: '20 seconds', backoff: 'exponential' }, timeout: '15 minutes' }, prace);
    return spustitBeh(vytvorProstredi(this.env), krok, udalost.instanceId);
  }
}

export default {
  async scheduled(udalost: { scheduledTime: number }, env: Vazby) {
    // Čas spuštění jako číslo běhu: opakované doručení téže události druhý běh nezaloží.
    await env.HLIDANI.create({ id: `hlidani-${new Date(udalost.scheduledTime).toISOString().slice(0, 16).replace(/[:T]/g, '-')}` });
  },
};
