/// <reference types="astro/client" />

// Vazby popisují vlastní rozhraní. Typy Workers by se tloukly s typy prohlížeče v src/skripty.
declare module 'cloudflare:workers' {
  // Jen to, co z Workflows používá hlídání webu (src/hlidac/worker.ts).
  export interface KrokWorkflow {
    do<T>(nazev: string, nastaveni: { retries: { limit: number; delay: string; backoff?: 'constant' | 'linear' | 'exponential' }; timeout: string }, prace: () => Promise<T>): Promise<T>;
  }
  export abstract class WorkflowEntrypoint<Vazby> {
    constructor(ctx: unknown, env: Vazby);
    protected env: Vazby;
    abstract run(udalost: { instanceId: string; timestamp: Date }, krok: KrokWorkflow): Promise<unknown>;
  }
  export const env: {
    AI: import('./lib/ai/cloudflare').VazbaAi;
    PODANI_RATE_LIMITER: import('./lib/podani/ochrana').Limiter;
    // Přepis vzkazu a převyprávění odpovědi postavou (13. 11. 2026), 20 požadavků za minutu.
    STYL_RATE_LIMITER: import('./lib/podani/ochrana').Limiter;
    DB: import('./lib/odpovedi/cloudflare').VazbaD1;
    VECTORIZE: import('./lib/odpovedi/cloudflare').VazbaVectorize;
    // Jen lokálně v .dev.vars: stránka běží bez přihlášení ke Cloudflare.
    FALESNE_AI?: string;
    // Workers Secret: podpis odpovědí pro převyprávění mluvčím. Nikdy do repozitáře ani do výpisu.
    KLIC_PODPISU?: string;
  };
}

// pdfjs nemá typy pro soubor, který jinak běží jako samostatné vlákno.
declare module 'pdfjs-dist/legacy/build/pdf.worker.mjs';
