import { BadRequestException } from "@nestjs/common";
import type { Store } from "./store";
import type { AIRouter } from "../../packages/ai";
import type { AudioStage } from "../../packages/contracts/audio";
import { Recordings } from "./audio";
import { loadRecording } from "./mobile-audio";

type Job = { id: string; session: string; model_revision: number };

// One automatic job at a time on the Mac. The durable receipt is also the job:
// retransmitting a fragment cannot enqueue a second paid transcription.
export class AutomaticAudio {
  private timer?: ReturnType<typeof setTimeout>;
  private running = false;
  private stopped = false;
  private again = false;
  private readonly drafts = new Recordings();
  constructor(
    private store: Store,
    private ai: AIRouter,
    private refresh: (session: string) => void,
    private publish: (
      session: string,
      ticket: string,
      indices: number[],
      drafts: Recordings,
    ) => Promise<unknown>,
  ) {}
  async start() {
    await this.store.query(`UPDATE mobile_recordings SET processing='queued'
      WHERE state='ready' AND processing IN ('transcribing','extracting')`);
    this.schedule();
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.timer);
  }
  schedule() {
    if (this.stopped || this.timer) return;
    if (this.running) {
      this.again = true;
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.running = true;
      this.drain()
        .catch(() => {
          if (!this.stopped) console.error("File audio momentanément indisponible.");
        })
        .finally(() => {
          this.running = false;
          if (this.again) {
            this.again = false;
            this.schedule();
          }
        });
    }, 150);
    this.timer.unref();
  }
  private async drain() {
    while (!this.stopped) {
      const [job] = await this.store.query<Job>(`UPDATE mobile_recordings SET processing='transcribing'
        WHERE id=(SELECT id FROM mobile_recordings WHERE state='ready' AND processing='queued'
          AND received>now()-interval '24 hours' ORDER BY received LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING id,session,model_revision`);
      if (!job) return;
      this.refresh(job.session);
      try {
        await this.process(job);
      } catch (error) {
        if (!this.stopped)
          await this.stage(job, error instanceof BadRequestException ? "settings" : "failed");
      }
    }
  }
  private async stage(job: Job, stage: AudioStage) {
    const rows = await this.store.query(
      `UPDATE mobile_recordings SET processing=$2
      WHERE id=$1 AND state='ready' AND received>now()-interval '24 hours' RETURNING id`,
      [job.id, stage],
    );
    this.refresh(job.session);
    return !!rows.length;
  }
  private async current(job: Job) {
    if (this.stopped) return false;
    const [active] = await this.store.query(
      `SELECT 1 FROM collect_sessions
      WHERE id=$1 AND data->>'status'='open' AND coalesce(data->>'inactive','false')='false'`,
      [job.session],
    );
    if (!active) throw Error();
    const settings = await this.store.getModels();
    if (
      settings.revision !== job.model_revision ||
      !settings.ai.routes.transcribe ||
      !settings.ai.routes.extract_pops
    ) {
      await this.stage(job, "settings");
      return false;
    }
    return settings;
  }
  private async process(job: Job) {
    const settings = await this.current(job);
    if (!settings) return;
    const mobile = await loadRecording(this.store, job.session, job.id);
    const { ticket } = await this.drafts.transcribe(this.ai, settings, job.session, undefined, mobile);
    try {
      if (!(await this.current(job)) || !(await this.stage(job, "extracting"))) return;
      const { pops } = await this.drafts.extract(this.ai, settings, job.session, {
        ticket,
        revision: settings.revision,
        confirmRemote: true,
      });
      if (!(await this.current(job))) return;
      if (!pops.length) return void (await this.stage(job, "empty"));
      // Keep the entire recording for recovery instead of silently losing an ungrounded idea.
      if (pops.some((p) => !p.verified)) return void (await this.stage(job, "unverified"));
      await this.publish(
        job.session,
        ticket,
        pops.map((_, i) => i),
        this.drafts,
      );
    } finally {
      this.drafts.discard(job.session, ticket);
    }
  }
}
