import { useEffect, useRef, useState } from "react";
import { Mic, Square, Check, RefreshCw } from "lucide-react";
import { newRequest } from "./shared";
import { erase, liveBatch, saveLive } from "./voice-draft";
import { Uploader } from "./live-upload";
import type { PhoneAudio } from "./phone-audio";

type Props = React.ComponentProps<typeof PhoneAudio>;
type Phase = "loading" | "idle" | "prompt" | "record" | "sending" | "recover" | "sent" | "blocked";
function clock(n: number) {
  return Math.floor(n / 60) + ":" + String(n % 60).padStart(2, "0");
}

export function LivePhone(props: Props) {
  const { base, channel, token, open, visible, alias, lock } = props;
  const scope = base + "." + channel + "." + token + ".live";
  const [phase, set] = useState<Phase>("loading"),
    [elapsed, time] = useState(0),
    [status, report] = useState(""),
    [note, warn] = useState("");
  const meter = useRef<HTMLDivElement>(null),
    stop = useRef<((why?: string) => void) | undefined>(undefined);
  const queue = useRef<Uploader | undefined>(undefined),
    generation = useRef(0);
  const busy = phase === "prompt" || phase === "record" || phase === "sending";
  useEffect(() => {
    let here = true;
    set("loading");
    liveBatch(scope)
      .then((parts) => {
        if (!here) return;
        if (parts[0] && parts[0].at < Date.now() - 86400000) {
          set("blocked");
          warn("Prise expirée. Effacez la copie de ce téléphone avant de recommencer.");
          return;
        }
        set(parts.length ? "recover" : "idle");
      })
      .catch(() => {
        if (here) {
          set("blocked");
          warn("Sauvegarde locale indisponible. Vérifiez le stockage du navigateur.");
        }
      });
    return () => {
      here = false;
      generation.current++;
      stop.current?.();
      queue.current?.dispose();
      lock(false);
    };
  }, [scope, lock]);
  useEffect(() => {
    if (!open) {
      generation.current++;
      stop.current?.("Collecte fermée. Reprenez l’envoi à sa réouverture.");
      queue.current?.dispose();
      set((p) => (p === "prompt" ? "idle" : p === "sending" || p === "record" ? "recover" : p));
    }
  }, [open]);
  useEffect(() => {
    lock(busy);
    if (!busy) return;
    function leave(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [busy, lock]);
  useEffect(() => {
    if (phase !== "record") return;
    let wake: WakeLockSentinel | undefined,
      disposed = false;
    const visibility = async () => {
      if (document.hidden) {
        stop.current?.("Prise interrompue car la page a été masquée.");
        return;
      }
      try {
        wake = await navigator.wakeLock?.request("screen");
        if (disposed) await wake?.release();
      } catch {}
    };
    void visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", visibility);
      void wake?.release();
    };
  }, [phase]);
  function uploader() {
    queue.current?.dispose();
    return (queue.current = new Uploader(props, scope, report, () => {
      set("sent");
      report("Le Mac a reçu votre enregistrement. L’IA termine le traitement.");
    }));
  }
  async function start() {
    const gen = ++generation.current;
    time(0);
    set("prompt");
    warn("");
    report("");
    let ctx: AudioContext | undefined, stream: MediaStream | undefined;
    function release() {
      stream?.getTracks().forEach((t) => t.stop());
      if (ctx && ctx.state !== "closed") void ctx.close().catch(() => {});
    }
    try {
      ctx = new AudioContext();
      await ctx.resume();
      await ctx.audioWorklet.addModule("/voice-processor.js");
      if (gen !== generation.current) return release();
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
      if (gen !== generation.current) return release();
      const worker = new AudioWorkletNode(ctx, "voice-processor", {
        channelCount: 1,
        channelCountMode: "explicit",
      });
      const upload = uploader(),
        id = newRequest();
      let index = 0,
        ended = false,
        closing = false;
      let fallback: ReturnType<typeof setTimeout> | undefined;
      const began = Date.now();
      let lastSignal = Date.now();
      const tick = setInterval(() => {
        time(Math.floor((Date.now() - began) / 1000));
        if (Date.now() - lastSignal > 6000)
          finish("Micro interrompu. Vérifiez le téléphone avant de recommencer.");
      }, 500);
      function end() {
        ended = true;
        clearTimeout(fallback);
        clearInterval(tick);
        worker.disconnect();
        worker.port.close();
        release();
        if (generation.current === gen) {
          stop.current = undefined;
          set("sending");
        }
      }
      function finish(reason?: string) {
        if (ended || closing) return;
        closing = true;
        if (gen === generation.current) {
          if (reason) warn(reason);
          set("sending");
        }
        worker.port.postMessage("stop");
        fallback = setTimeout(() => {
          if (ended) return;
          end();
          if (gen === generation.current) {
            warn("Micro interrompu. Seuls les fragments sauvegardés sont disponibles.");
            if (index) void upload.send(true);
            else set("idle");
          }
        }, 1500);
      }
      stop.current = finish;
      worker.port.onmessage = ({ data }) => {
        if (ended) return;
        lastSignal = Date.now();
        if (data.level !== undefined) {
          meter.current?.style.setProperty("--volume", String(data.level));
          return;
        }
        const final = !!data.final;
        if (final) end();
        const i = index++;
        if (i === 720) {
          if (!final) end();
          data.bytes = new ArrayBuffer(0);
        }
        const last = final || i === 720;
        void saveLive({ scope, id, index: i, bytes: data.bytes, at: Date.now(), final: last })
          .then(() => {
            if (last || i % 6 === 5) void upload.send();
          })
          .catch(() => {
            if (!ended) end();
            upload.dispose();
            if (gen === generation.current) {
              set(i ? "recover" : "blocked");
              warn("Stockage indisponible. La fin de la prise n’a pas été sauvegardée.");
            }
          });
        if (i === 719) finish("Limite d’une heure atteinte.");
      };
      worker.onprocessorerror = () => finish("Capture interrompue.");
      const track = stream.getAudioTracks()[0]!;
      track.onended = track.onmute = () => finish("Micro interrompu.");
      ctx.onstatechange = () => {
        if (ctx?.state !== "running") finish("Le téléphone a interrompu le micro.");
      };
      ctx.createMediaStreamSource(stream).connect(worker).connect(ctx.destination);
      set("record");
      report("Premier envoi après 30 secondes");
    } catch {
      release();
      if (gen === generation.current) {
        set("idle");
        warn(
          "Micro indisponible. Vérifiez la connexion HTTPS, le navigateur et l’autorisation du micro.",
        );
      }
    }
  }
  return (
    <section className="guest-form phone-audio" hidden={!visible} aria-label="Audio en direct">
      <div className="voice-panel">
        <strong>{alias} · Audio en direct</strong>
        {phase === "sent" ? (
          <>
            <span className="voice-success">
              <Check />
            </span>
            <strong className="voice-confirm">Audio envoyé</strong>
          </>
        ) : phase === "recover" ? (
          <strong>Prise à terminer sur ce téléphone</strong>
        ) : (
          <span className="voice-time">{clock(elapsed)}</span>
        )}
        {phase === "record" && (
          <div className="voice-meter" ref={meter}>
            <i />
          </div>
        )}
        <span role="status">{phase === "prompt" ? "Ouverture du micro…" : status}</span>
      </div>
      {note && <p role="alert">{note}</p>}
      {(phase === "idle" || phase === "sent") && (
        <>
          <p>
            Le son est transmis toutes les 30 secondes. L’IA peut traiter votre voix en ligne et publier
            les idées pendant la discussion. Prévenez les personnes présentes.
          </p>
          <button className="send-btn" disabled={!open} onClick={() => void start()}>
            <Mic />
            Démarrer le direct
          </button>
        </>
      )}
      {phase === "record" && (
        <>
          <p>
            Gardez cette page ouverte, sans verrouiller le téléphone. Le son est sauvegardé ici toutes
            les 5 secondes.
          </p>
          <button className="send-btn" onClick={() => stop.current?.()}>
            <Square />
            Arrêter et envoyer
          </button>
        </>
      )}
      {phase === "sending" && <p role="status">Dernier envoi en cours… Gardez cette page ouverte.</p>}
      {phase === "recover" && (
        <button
          className="send-btn"
          disabled={!open}
          onClick={() => {
            set("sending");
            void uploader().send(true);
          }}
        >
          <RefreshCw />
          Terminer l’envoi
        </button>
      )}
      {phase === "blocked" && (
        <button
          className="send-btn"
          onClick={async () => {
            if (confirm("Effacer la prise locale non envoyée ?")) {
              await erase(scope);
              warn("");
              set("idle");
            }
          }}
        >
          Effacer la copie locale
        </button>
      )}
    </section>
  );
}
