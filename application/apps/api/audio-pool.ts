import { setTimeout as sleep } from "node:timers/promises";
import { AIRouter, RateLimitError } from "../../packages/ai";
import { providers } from "../../packages/contracts";
import type { Store } from "./store";

type Source = { claim(): Promise<undefined | (() => Promise<void>)> };
export type AudioRunner = Pick<AIRouter, "run">;

// The two durable queues share a single capacity. Only claims are serialized,
// never the providers' network calls. Filling a free slot doesn't await a slow group.
export class AudioPool {
  private timer?: ReturnType<typeof setTimeout>;
  private filling = false;
  private again = false;
  private active = 0;
  private next = 0;
  private sources: Source[] = [];
  private shutdown = new AbortController();
  private cooldown = new Map<string, number>();
  private paused = new Set<string>();

  constructor(
    private store: Store,
    private ai: AIRouter,
    private refresh: (id: string) => void,
  ) {}
  start(...sources: Source[]) {
    this.sources = sources;
    this.schedule();
  }
  stop() {
    this.shutdown.abort();
    clearTimeout(this.timer);
  }
  get stopped() {
    return this.shutdown.signal.aborted;
  }
  async settings() {
    const [row] = await this.store.query<{ limit: number }>(
      `SELECT coalesce(audio_parallel,4) AS "limit" FROM model_settings WHERE singleton`,
    );
    const { ai } = await this.store.getModels();
    const local = [ai.routes.transcribe, ai.routes.extract_pops].some(
      (r) => !r || providers[r.provider].local,
    );
    return { limit: row!.limit, effective: local ? 1 : row!.limit, local };
  }
  async configure(limit: number) {
    await this.store.query("UPDATE model_settings SET audio_parallel=$1 WHERE singleton", [limit]);
    this.schedule();
    return this.settings();
  }
  schedule(delay = 75) {
    if (this.stopped || this.timer || !this.sources.length) return;
    if (this.filling) {
      this.again = true;
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.filling = true;
      let retryDelay = 0;
      this.fill()
        .catch(() => {
          if (!this.stopped) {
            console.error("File audio indisponible.");
            this.again = true;
            retryDelay = 3000;
          }
        })
        .finally(() => {
          this.filling = false;
          if (this.again) {
            this.again = false;
            this.schedule(retryDelay);
          }
        });
    }, delay);
    this.timer.unref();
  }
  private async fill() {
    const { effective } = await this.settings();
    while (!this.stopped && this.active < effective) {
      let run;
      for (let i = 0; i < this.sources.length && !run; i++) {
        const source = this.sources[this.next]!;
        this.next = (this.next + 1) % this.sources.length;
        run = await source.claim();
      }
      if (!run || this.stopped) return;
      this.active++;
      void run()
        .catch(() => {
          if (!this.stopped) console.error("Traitement audio interrompu.");
        })
        .finally(() => {
          this.active--;
          this.schedule(0);
        });
    }
  }

  isPaused(id: string) {
    return this.paused.has(id);
  }
  // Only retry an explicit rate refusal. Never replay a timeout with unknown billing.
  runner(session: string, id: string, valid: () => Promise<unknown>): AudioRunner {
    return {
      run: async (settings, task, input) => {
        const key = settings.routes[task]!.provider + "." + task;
        for (let attempt = 0; ; attempt++) {
          while ((this.cooldown.get(key) ?? 0) > Date.now()) {
            // A long provider embargo should not occupy every worker indefinitely.
            if (this.cooldown.get(key)! - Date.now() > 120000) throw new RateLimitError(null);
            this.paused.add(id);
            this.refresh(session);
            try {
              const delay = Math.max(0, this.cooldown.get(key)! - Date.now());
              await sleep(delay + Math.floor(Math.random() * 250), undefined, {
                signal: this.shutdown.signal,
              });
              if (!(await valid())) throw Error();
            } finally {
              this.paused.delete(id);
              this.refresh(session);
            }
          }
          if (this.stopped) throw Error();
          try {
            return await this.ai.run(settings, task, input);
          } catch (e) {
            if (!(e instanceof RateLimitError)) throw e;
            const delay = Math.max(1000 * 2 ** attempt, e.retryMs);
            this.cooldown.set(key, Math.max(this.cooldown.get(key) ?? 0, Date.now() + delay));
            if (attempt >= 2) throw e;
          }
        }
      },
    };
  }
}
