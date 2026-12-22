import { BadRequestException } from "@nestjs/common";
import type { Store } from "./store";
import type { AudioPool } from "./audio-pool";
import type { AudioStage } from "../../packages/contracts/audio";
import { Recordings } from "./audio";
import { loadRecording } from "./mobile-audio";

type Job = { id: string; session: string; model_revision: number };

// The durable receipt is also the job. A repeated upload cannot enqueue a second transcription.
export class AutomaticAudio {
  constructor(
    private store: Store,
    private pool: AudioPool,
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
  }
  async claim() {
    const [job] = await this.store.query<Job>(`UPDATE mobile_recordings SET processing='transcribing'
      WHERE id=(SELECT b.id FROM mobile_recordings b WHERE b.state='ready' AND b.processing='queued'
        AND b.received>now()-interval '24 hours'
        AND NOT EXISTS(SELECT 1 FROM mobile_recordings p WHERE p.participant=b.participant AND p.state='ready'
          AND p.processing IN ('transcribing','extracting'))
        ORDER BY b.received,b.id LIMIT 1 FOR UPDATE SKIP LOCKED)
      RETURNING id,session,model_revision`);
    if (!job) return;
    return async () => {
      this.refresh(job.session);
      try {
        await this.process(job);
      } catch (error) {
        if (!this.pool.stopped)
          await this.stage(job, error instanceof BadRequestException ? "settings" : "failed");
      }
    };
  }
  private async stage(job: Job, stage: AudioStage) {
    const rows = await this.store.query(
      `UPDATE mobile_recordings SET processing=$2
      WHERE id=$1 AND state='ready' AND processing IN ('transcribing','extracting')
      AND received>now()-interval '24 hours' RETURNING id`,
      [job.id, stage],
    );
    this.refresh(job.session);
    return !!rows.length;
  }
  private async current(job: Job) {
    if (this.pool.stopped) return false;
    const [active] = await this.store.query(
      `SELECT 1 FROM collect_sessions s JOIN mobile_recordings r ON r.session=s.id
      WHERE s.id=$1 AND r.id=$2 AND r.state='ready' AND r.processing IN ('transcribing','extracting')
      AND r.received>now()-interval '24 hours' AND data->>'status'='open' AND coalesce(data->>'inactive','false')='false'`,
      [job.session, job.id],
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
    const drafts = new Recordings();
    const runner = this.pool.runner(job.session, job.id, () => this.current(job));
    const mobile = await loadRecording(this.store, job.session, job.id);
    const { ticket } = await drafts.transcribe(runner, settings, job.session, undefined, mobile);
    try {
      if (!(await this.current(job)) || !(await this.stage(job, "extracting"))) return;
      const { pops } = await drafts.extract(runner, settings, job.session, {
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
        drafts,
      );
    } finally {
      drafts.discard(job.session, ticket);
    }
  }
}
