import { erase, liveBatch, trimLive } from "./voice-draft";
import { message } from "./shared";
type Props = { base: string; channel: string; token: string };
export class Uploader {
  private cursor = 0;
  private sending = false;
  private again = false;
  private finishing = false;
  private retry?: ReturnType<typeof setTimeout>;
  private disposed = false;
  constructor(
    private props: Props,
    private scope: string,
    private report: (value: string) => void,
    private done: () => void,
  ) {}
  dispose() {
    this.disposed = true;
    clearTimeout(this.retry);
  }
  async send(finish = false) {
    if (this.disposed) return;
    this.finishing ||= finish;
    if (this.sending) {
      this.again = true;
      return;
    }
    clearTimeout(this.retry);
    this.retry = undefined;
    this.sending = true;
    try {
      while (!this.disposed) {
        const pieces = await liveBatch(this.scope, this.cursor);
        if (!pieces.length && !this.finishing) return;
        if (!this.cursor && pieces.length) this.cursor = pieces[0]!.index;
        const id = pieces[0]?.id ?? this.recoveredId;
        if (!id || this.cursor % 6 || pieces.some((p, i) => p.id !== id || p.index !== this.cursor + i))
          throw Error("Sauvegarde incomplète. Conservez cette page.");
        this.recoveredId = id;
        const final = !!pieces.at(-1)?.final || pieces.length < 6;
        if (final && !this.finishing && !pieces.at(-1)?.final) return;
        const index = this.cursor / 6;
        const { base, channel, token } = this.props;
        if (this.disposed) return;
        const res = await fetch("/api/" + base + "/audio", {
          method: "POST",
          headers: {
            "Content-Type": "application/octet-stream",
            "X-Participant-Token": token,
            "X-Recording-Id": id,
            "X-Collection": channel,
            "X-Live-Index": String(index),
          },
          signal: AbortSignal.timeout(45000),
          body: new Blob([new Uint8Array([Number(final)]), ...pieces.map((p) => p.bytes)]),
        });
        const receipt = await res.json().catch(() => null);
        if (!res.ok) throw Error(receipt?.message || "Envoi interrompu.");
        if (receipt?.id !== id || receipt.index !== index || receipt.final !== final)
          throw Error("Réception non confirmée.");
        if (this.disposed) return;
        if (final) {
          await erase(this.scope);
          this.dispose();
          this.done();
          return;
        }
        if (this.cursor) await trimLive(this.scope, this.cursor);
        this.cursor += 6;
        const seconds = this.cursor * 5;
        this.report(
          "Reçu sur le Mac jusqu’à " +
            Math.floor(seconds / 60) +
            ":" +
            String(seconds % 60).padStart(2, "0"),
        );
      }
    } catch (e) {
      if (this.disposed) return;
      this.report(
        (e instanceof TypeError || e instanceof DOMException ? "Connexion interrompue." : message(e)) +
          " Nouvelle tentative automatique.",
      );
      this.retry = setTimeout(() => void this.send(finish), 6000);
    } finally {
      this.sending = false;
      if (this.again && !this.retry) {
        this.again = false;
        void this.send(finish);
      }
    }
  }
  private recoveredId = "";
}
