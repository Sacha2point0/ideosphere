import { useEffect, useRef, useState, useImperativeHandle, type Ref } from "react";
import { Check, Mic, Sparkles, Square, X } from "lucide-react";

import { macMicrophone, recordOnMac } from "./mac-dictation";

export type DictationControl = { start: () => void };
type Mode = "insert" | "replace" | "instruction";
type Options = { langs: string[]; processLocally: true };
type Recognition = {
  lang: string;
  processLocally: boolean;
  onresult: (event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void;
  onend: () => void;
  onerror: (event: { error: string }) => void;
  start: () => void;
  abort: () => void;
  stop: () => void;
};
type Speech = {
  new (): Recognition;
  available?: (options: Options) => Promise<string>;
  install?: (options: Options) => Promise<boolean>;
};

const options: Options = { langs: ["fr-FR"], processLocally: true };
const scope = window as Window & { SpeechRecognition?: Speech; webkitSpeechRecognition?: Speech };
const speech = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;

// Never fall back to a browser's default, potentially network-backed recognizer.
export function Dictation({
  ref,
  instruction = false,
  dismiss,
  disabled,
  lock,
  receive,
  keyboard,
}: {
  ref?: Ref<DictationControl>;
  instruction?: boolean;
  dismiss?: () => void;
  disabled: boolean;
  lock: (busy: boolean) => void;
  receive: (transcript: string, mode: Mode) => void;
  keyboard: (mode: Mode) => void;
}) {
  const [state, set] = useState<
    "idle" | "review" | "checking" | "listening" | "stopping" | "download" | "installing" | "unavailable"
  >("idle");
  const [info, notice] = useState("");
  const [text, edit] = useState("");
  const [seconds, time] = useState(0);
  const meter = useRef<HTMLSpanElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (state === "listening" || state === "review" || info)
      panel.current?.scrollIntoView({ block: "nearest" });
  }, [state, info]);
  const recorder = useRef<Pick<Recognition, "stop" | "abort"> | null>(null);
  useImperativeHandle(ref, () => ({ start: () => void start() }));
  function recognized(value: string) {
    finish();
    if (instruction) receive(value, "instruction");
    else {
      edit(value);
      set("review");
      lock(true);
    }
  }
  const run = useRef(0);
  useEffect(
    () => () => {
      run.current++;
      recorder.current?.abort();
    },
    [],
  );
  const listening = state === "listening" || state === "stopping";
  function finish(msg = "", next: typeof state = "idle") {
    run.current++;
    const active = recorder.current;
    recorder.current = null;
    active?.abort();
    lock(false);
    notice(msg);
    set(next);
  }
  async function install() {
    if (!speech?.install) return;
    const id = ++run.current;
    lock(true);
    set("installing");
    notice("");
    try {
      const ready = await speech.install(options);
      if (run.current === id)
        finish(
          ready ? "Français installé. Vous pouvez dicter." : "Installation annulée.",
          ready ? "idle" : "download",
        );
    } catch {
      if (run.current === id) finish("Installation indisponible.", "unavailable");
    }
  }
  async function start() {
    if (disabled || recorder.current) return;
    const id = ++run.current;
    time(0);
    lock(true);
    set("checking");
    notice("");
    try {
      const mic = macMicrophone();
      if (mic) {
        recorder.current = recordOnMac(mic, {
          ready: () => {
            if (id === run.current) set("listening");
          },
          progress: (db, elapsed) => {
            if (id !== run.current) return;
            time(elapsed);
            meter.current?.style.setProperty(
              "--voice-level",
              String(Math.max(0, Math.min(1, (db + 65) / 55))),
            );
          },
          transcribing: () => {
            if (id === run.current) set("stopping");
          },
          receive: (value) => {
            if (id === run.current) recognized(value);
          },
          error: (error) => {
            if (id === run.current) finish(error);
          },
        });
        return;
      }
      if (!speech?.available || !("processLocally" in speech.prototype))
        return finish("", "unavailable");
      const status = await speech.available(options);
      if (id !== run.current) return;
      if (status !== "available")
        return finish(
          "",
          speech.install && ["downloadable", "downloading"].includes(status)
            ? "download"
            : "unavailable",
        );
      const rec = new speech();
      rec.lang = "fr-FR";
      rec.processLocally = true;
      if (rec.processLocally !== true) return finish("", "unavailable");
      recorder.current = rec;
      rec.onresult = (e) => {
        if (id !== run.current) return;
        const text = Array.from(e.results, (r) => r[0]?.transcript ?? "")
          .join(" ")
          .trim();
        if (text) recognized(text);
        else finish("Aucun texte reconnu. Réessayez.");
      };
      rec.onerror = (event) => {
        if (id !== run.current) return;
        finish(
          event.error === "not-allowed"
            ? "Autorisez le micro dans le navigateur pour dicter."
            : event.error === "no-speech"
              ? "Aucune voix détectée. Réessayez."
              : "Dictée interrompue. Réessayez ou utilisez le clavier.",
        );
      };
      rec.onend = () => {
        if (id === run.current) finish("Aucun texte reconnu. Réessayez.");
      };
      set("listening");
      rec.start();
    } catch {
      if (id === run.current) finish("La dictée n’a pas pu démarrer. Vérifiez le microphone.");
    }
  }
  function cancel() {
    finish();
    edit("");
    dismiss?.();
  }
  if (state === "review")
    return (
      <div className="writing-result" ref={panel}>
        <strong>Texte dicté</strong>
        <textarea
          aria-label="Corriger le texte dicté"
          rows={3}
          value={text}
          onChange={(e) => edit(e.target.value)}
        />
        <div className="writing-choices">
          <button className="subtle" onClick={cancel}>
            Annuler
          </button>
          <button
            className="primary"
            title="Remplacer le texte du champ"
            disabled={!text.trim()}
            onClick={() => receive(text.trim(), "replace")}
          >
            <Check />
            Valider
          </button>
          <button
            className="dictation-ai"
            title="Utiliser la dictée comme consigne pour ce champ"
            disabled={!text.trim()}
            onClick={() => receive(text.trim(), "instruction")}
          >
            <Sparkles />
            IA
          </button>
        </div>
        <small>
          Valider remplace le texte du champ. IA utilise la dictée comme consigne et propose une
          modification.
        </small>
      </div>
    );
  return (
    <div className="dictation" ref={panel}>
      {listening || state === "checking" || state === "installing" ? (
        <>
          <span className="voice-status" role="status">
            {state === "listening" ? (
              <>
                <Mic />
                {instruction ? "Dictez la consigne…" : "Micro actif · Parlez…"}
              </>
            ) : state === "stopping" ? (
              "Transcription locale…"
            ) : state === "installing" ? (
              "Installation du français…"
            ) : macMicrophone() ? (
              "Ouverture du micro… Autorisez l’accès si le Mac le demande."
            ) : (
              "Vérification de la dictée locale…"
            )}
          </span>
          {state === "listening" && macMicrophone() && (
            <>
              <span ref={meter} className="dictation-level" aria-hidden="true">
                <i />
              </span>
              <time>
                {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
              </time>
            </>
          )}
          {state === "listening" && (
            <button
              className="primary"
              onClick={() => {
                set("stopping");
                try {
                  recorder.current?.stop();
                } catch {
                  finish("La dictée n’a pas pu se terminer. Réessayez.");
                }
              }}
            >
              <Square />
              Terminer
            </button>
          )}
          {state !== "installing" && (
            <button className="subtle" onClick={cancel}>
              <X />
              Annuler
            </button>
          )}
          {state === "listening" && macMicrophone() && (
            <small>
              Dictez en français puis cliquez sur « Terminer ». Arrêt automatique après une minute.
            </small>
          )}
        </>
      ) : state === "download" ? (
        <>
          <span>La dictée hors ligne nécessite le français sur cet appareil.</span>
          <button className="subtle" disabled={disabled} onClick={install}>
            Installer le français
          </button>
        </>
      ) : state === "unavailable" ? (
        <>
          <span role="status">
            La dictée locale est indisponible dans ce navigateur. Utilisez la dictée du clavier dans le
            champ.
          </span>
          <button
            className="subtle"
            disabled={disabled}
            onClick={() => {
              dismiss?.();
              keyboard(instruction ? "instruction" : "insert");
            }}
          >
            {instruction ? "Écrire la consigne" : "Revenir au curseur"}
          </button>
          {!instruction && (
            <button
              className="subtle"
              onClick={() => {
                dismiss?.();
                keyboard("replace");
              }}
            >
              Sélectionner le texte
            </button>
          )}
        </>
      ) : (
        <>
          <button
            className="subtle"
            disabled={disabled}
            title={instruction ? "Dicter la consigne" : "Démarrer la dictée"}
            aria-label={instruction ? "Dicter la consigne" : "Démarrer la dictée"}
            onClick={() => void start()}
          >
            <Mic />
            {!instruction && (info ? "Réessayer" : "Démarrer la dictée")}
          </button>
          {!instruction && (
            <button className="subtle" onClick={cancel}>
              Fermer
            </button>
          )}
        </>
      )}
      {info && <span role="status">{info}</span>}
    </div>
  );
}
