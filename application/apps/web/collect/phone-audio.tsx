import { useEffect, useRef, useState } from "react";
import { Mic, Square, ArrowUp, Check, Trash2, Download, RefreshCw } from "lucide-react";
import { audioLimit } from "../../../packages/contracts/audio";
import { message, newRequest } from "./shared";
import { recover, erase, savePiece, sendClip, type Clip } from "./voice-draft";
import "./phone-audio.css";

export function duration(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
}
export function levelMeter(stream: MediaStream, el: HTMLElement | null) {
  if (!el || !window.AudioContext) return;
  const context = new AudioContext();
  const analyser = context.createAnalyser();
  analyser.fftSize = 512;
  context.createMediaStreamSource(stream).connect(analyser);
  void context.resume().catch(() => {});
  const data = new Uint8Array(analyser.fftSize);
  const tick = setInterval(() => {
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (const n of data) sum += (n - 128) ** 2;
    el.style.setProperty("--volume", String(Math.min(1, Math.sqrt(sum / data.length) / 25)));
  }, 85);
  return () => {
    clearInterval(tick);
    void context.close().catch(() => {});
    el.style.removeProperty("--volume");
  };
}

export function PhoneAudio({
  base,
  token,
  channel,
  alias,
  visible,
  open,
  lock,
}: {
  base: string;
  token: string;
  channel: string;
  alias: string;
  visible: boolean;
  open: boolean;
  lock: (locked: boolean) => void;
}) {
  const scope = base + "." + channel + "." + token;
  const [phase, setPhase] = useState<
    "loading" | "idle" | "prompt" | "record" | "stopping" | "review" | "sending" | "sent"
  >("loading");
  const [clip, setClip] = useState<Clip>();
  const [url, setUrl] = useState("");
  const [elapsed, time] = useState(0);
  const [progress, setProgress] = useState(0);
  const [note, warn] = useState("");
  const [retry, setRetry] = useState(false);
  const player = useRef<HTMLAudioElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (visible && phase === "sent") panel.current?.scrollIntoView({ block: "nearest" });
  }, [visible, phase]);
  const meter = useRef<HTMLDivElement>(null);
  const stop = useRef<((reason?: string) => void) | undefined>(undefined);
  const generation = useRef(0);
  const active = phase === "record";
  const sending = phase === "sending";
  const busy = active || sending || phase === "prompt" || phase === "stopping";
  useEffect(() => {
    if (!visible || sending) player.current?.pause();
  }, [visible, sending]);
  const capable = !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";
  useEffect(() => {
    let live = true;
    recover(scope)
      .then((saved) => {
        if (!live) return;
        if (saved) {
          setClip(saved);
          setPhase("review");
          warn("Enregistrement retrouvé sur ce téléphone. Vérifiez la lecture avant l’envoi.");
        } else setPhase("idle");
      })
      .catch(() => {
        if (live) {
          warn("Sauvegarde locale indisponible. Gardez cette page ouverte jusqu’à l’envoi.");
          setPhase("idle");
        }
      });
    return () => {
      live = false;
      generation.current++;
      stop.current?.();
      lock(false);
    };
  }, [scope, lock]);
  useEffect(() => {
    if (!open) {
      generation.current++;
      stop.current?.("Collecte en pause. Votre enregistrement reste ici.");
      setPhase((p) => (p === "prompt" ? "idle" : p));
    }
  }, [open]);
  useEffect(() => {
    if (!clip) return;
    const link = URL.createObjectURL(clip.blob);
    setUrl(link);
    return () => URL.revokeObjectURL(link);
  }, [clip]);
  useEffect(() => {
    lock(busy);
    if (!busy) return;
    const leave = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = true;
    };
    window.addEventListener("beforeunload", leave);
    return () => window.removeEventListener("beforeunload", leave);
  }, [busy, lock]);
  useEffect(() => {
    if (!active) return;
    let live = true,
      wake: WakeLockSentinel | undefined;
    const request = async () => {
      if (document.hidden) {
        warn("Écran masqué. Vérifiez le son au retour, la prise a pu être interrompue.");
        return;
      }
      try {
        const handle = await navigator.wakeLock?.request("screen");
        if (!live) void handle?.release();
        else wake = handle;
      } catch {
        /* Screen lock remains optional. */
      }
    };
    void request();
    document.addEventListener("visibilitychange", request);
    return () => {
      live = false;
      document.removeEventListener("visibilitychange", request);
      void wake?.release();
    };
  }, [active]);
  async function begin() {
    if (!open || busy || clip) return;
    const version = ++generation.current;
    setPhase("prompt");
    warn("");
    time(0);
    setRetry(false);
    let stream: MediaStream | undefined;
    try {
      const mimeType = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm"].find((t) =>
        MediaRecorder.isTypeSupported(t),
      );
      if (!mimeType) throw Error("Ce navigateur ne propose ni WebM ni MP4.");
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 }, video: false });
      const release = () => stream?.getTracks().forEach((track) => track.stop());
      if (version !== generation.current) {
        release();
        return;
      }
      const recorder = new MediaRecorder(stream, { mimeType, audioBitsPerSecond: 48000 });
      const format = mimeType.includes("mp4") ? "mp4" : "webm";
      const id = newRequest();
      const parts: Blob[] = [];
      let capturedSeconds = 0;
      let size = 0,
        ended = false,
        failed = false;
      let writes = erase(scope)
        .then(() => {})
        .catch(() => {
          failed = true;
          warn("Pas de sauvegarde locale. Gardez cette page ouverte jusqu’à la fin de l’envoi.");
        });
      void navigator.storage
        ?.estimate?.()
        .then(({ quota, usage }) => {
          if (quota && usage !== undefined && quota - usage < audioLimit && !ended)
            warn("Espace limité sur ce téléphone. Privilégiez plusieurs prises courtes.");
        })
        .catch(() => {});
      const start = Date.now();
      const seconds = () => Math.max(0, Math.round((Date.now() - start) / 1000));
      let clearMeter: (() => void) | undefined;
      const finish = (reason?: string) => {
        if (ended) return;
        ended = true;
        if (reason) warn(reason);
        setPhase("stopping");
        if (recorder.state !== "inactive") recorder.stop();
        release();
      };
      recorder.ondataavailable = ({ data }) => {
        if (!data.size) return;
        const index = parts.length,
          at = Date.now(),
          duration = seconds();
        capturedSeconds = duration;
        parts.push(data);
        size += data.size;
        writes = writes
          .then(async () => {
            if (!failed)
              await savePiece({
                scope,
                id,
                index,
                at,
                seconds: duration,
                format,
                bytes: await data.arrayBuffer(),
              });
          })
          .catch(() => {
            failed = true;
            warn("Stockage insuffisant. Gardez la page ouverte et envoyez la prise avant de quitter.");
          });
        if (size >= audioLimit - 500000)
          finish("Limite de taille proche. Envoyez cette prise avant de poursuivre.");
      };
      recorder.onerror = () => finish("Prise interrompue. Vérifiez l’enregistrement.");
      recorder.onstop = async () => {
        clearInterval(tick);
        clearMeter?.();
        release();
        stop.current = undefined;
        await writes;
        if (!size) {
          warn("Aucun son enregistré. Vérifiez le micro et réessayez.");
          setPhase("idle");
          return;
        }
        setClip({ id, format, seconds: capturedSeconds, blob: new Blob(parts, { type: mimeType }) });
        setPhase("review");
      };
      recorder.start(5000);
      stop.current = finish;
      const tick = setInterval(() => time(seconds()), 250);
      for (const track of stream.getAudioTracks()) {
        track.onended = () => finish("Micro interrompu. Vérifiez cette prise.");
        track.onmute = () => warn("Micro interrompu. Vérifiez la prise avant l’envoi.");
      }
      try {
        clearMeter = levelMeter(stream, meter.current);
      } catch {
        warn("Indicateur sonore indisponible. Vérifiez la prise avant l’envoi.");
      }
      setPhase("record");
    } catch (error) {
      stream?.getTracks().forEach((track) => track.stop());
      if (version !== generation.current) return;
      warn(
        error instanceof DOMException
          ? "Micro indisponible. Autorisez le microphone dans le navigateur, puis réessayez."
          : message(error),
      );
      setPhase("idle");
    }
  }
  async function submit() {
    if (!clip || !open || busy) return;
    setPhase("sending");
    warn("");
    setProgress(0);
    try {
      await sendClip(base, token, channel, clip, setProgress);
      setClip(undefined);
      setPhase("sent");
      await erase(scope).catch(() =>
        warn("Audio reçu. Le navigateur n’a pas pu retirer sa copie locale."),
      );
    } catch (e) {
      setPhase("review");
      setRetry(true);
      warn(message(e));
    }
  }
  async function discard() {
    if (!confirm("Effacer cet enregistrement du téléphone ?")) return;
    setPhase("loading");
    warn("");
    await erase(scope).catch(() =>
      warn(
        "Vérifiez les données du site dans votre navigateur. L’effacement local n’a pas pu être confirmé.",
      ),
    );
    setClip(undefined);
    setPhase("idle");
    time(0);
  }
  return (
    <section className="guest-form phone-audio" hidden={!visible} aria-label="Enregistrement audio">
      <div className="voice-panel" ref={panel}>
        <strong>{alias}</strong>
        {phase === "sent" ? (
          <span className="voice-success">
            <Check aria-hidden="true" />
          </span>
        ) : (
          <span className="voice-time">{duration(clip?.seconds ?? elapsed)}</span>
        )}
        <div className="voice-meter" ref={meter} hidden={!active} aria-label="Niveau du microphone">
          <i />
        </div>
        <span role="status" className={phase === "sent" ? "voice-confirm" : undefined}>
          {phase === "loading"
            ? "Ouverture…"
            : phase === "prompt"
              ? "Autorisez le microphone"
              : active
                ? "Enregistrement en cours"
                : phase === "stopping"
                  ? "Préparation de la prise…"
                  : sending
                    ? "Envoi · " + progress + " %"
                    : phase === "sent"
                      ? "Audio bien envoyé !"
                      : clip
                        ? "À réécouter avant l’envoi"
                        : "Micro éteint"}
        </span>
        {clip && url && (
          <audio ref={player} controls preload="metadata" src={url} aria-label="Réécouter la prise" />
        )}
      </div>
      {!clip && !active && open && phase !== "sent" && (
        <p>
          Demandez l’accord du groupe. Après l’envoi, l’IA transcrit automatiquement l’audio et publie
          les idées sur l’écran de l’atelier. L’audio et le texte peuvent être transmis à un fournisseur
          externe.
        </p>
      )}
      {active && <p>Gardez cet écran ouvert. Ne verrouillez pas le téléphone.</p>}
      {clip && (
        <p>
          L’IA peut traiter cet audio à distance. Les idées seront affichées automatiquement. Après
          réception, le téléphone retire sa copie. Sur le Mac, la prise est effacée après publication ou
          au bout de 24 h.
        </p>
      )}
      {phase === "sent" && (
        <p>
          L’atelier a reçu votre enregistrement. Vous pouvez faire une nouvelle prise pendant la création
          des pops.
        </p>
      )}
      {note && <p role="alert">{note}</p>}
      {clip && !open && <p>Téléchargez une copie ou attendez la réouverture de la collecte.</p>}
      {clip && clip.blob.size > audioLimit && (
        <p role="alert">La prise dépasse 25 Mo. Téléchargez-la pour la remettre au facilitateur.</p>
      )}
      {!capable && !clip && (
        <p role="alert">Ouvrez le lien HTTPS dans Safari ou Chrome pour utiliser le micro.</p>
      )}
      {active ? (
        <button className="send-btn" onClick={() => stop.current?.()}>
          <Square fill="currentColor" />
          Arrêter
        </button>
      ) : clip ? (
        <>
          <button
            className="send-btn"
            onClick={submit}
            disabled={!open || busy || clip.blob.size > audioLimit}
          >
            {sending ? (
              "Envoi en cours…"
            ) : retry ? (
              <>
                <RefreshCw />
                Reprendre l’envoi
              </>
            ) : (
              <>
                <ArrowUp />
                Valider et envoyer
              </>
            )}
          </button>
          <div className="voice-actions">
            <a href={url} download={"prise." + clip.format}>
              <Download />
              Télécharger
            </a>
            <button disabled={busy} onClick={discard}>
              <Trash2 />
              Effacer
            </button>
          </div>
        </>
      ) : (
        open &&
        capable && (
          <button className="send-btn" disabled={busy || phase === "loading"} onClick={begin}>
            {phase === "sent" ? (
              <>
                <Mic />
                Nouvelle prise
              </>
            ) : (
              <>
                <Mic />
                Démarrer l’enregistrement
              </>
            )}
          </button>
        )
      )}
    </section>
  );
}
