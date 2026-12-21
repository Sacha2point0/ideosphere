import { useEffect, useRef, useState } from "react";
import { Mic, Square, X } from "lucide-react";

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
  instruction = false,
  disabled,
  lock,
  receive,
  keyboard,
}: {
  instruction?: boolean;
  disabled: boolean;
  lock: (busy: boolean) => void;
  receive: (transcript: string, mode: Mode) => void;
  keyboard: (mode: Mode) => void;
}) {
  const [state, set] = useState<
    "idle" | "checking" | "listening" | "stopping" | "download" | "installing" | "unavailable"
  >("idle");
  const [info, notice] = useState("");
  const [target, select] = useState<Mode>(instruction ? "instruction" : "insert");
  const recorder = useRef<Recognition | null>(null);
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
  async function start(mode: Mode) {
    const id = ++run.current;
    select(mode);
    lock(true);
    set("checking");
    notice("");
    try {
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
        finish(text ? "" : "Aucun texte reconnu. Réessayez.");
        if (text) receive(text, mode);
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
      if (id === run.current) finish("", "unavailable");
    }
  }
  return (
    <div className="dictation">
      {listening || state === "checking" || state === "installing" ? (
        <>
          <span role="status">
            {state === "listening"
              ? instruction
                ? "Dictez la consigne…"
                : "Dictez le texte…"
              : state === "stopping"
                ? "Transcription…"
                : state === "installing"
                  ? "Installation du français…"
                  : "Vérification de la dictée locale…"}
          </span>
          {state === "listening" && (
            <button
              className="subtle"
              onClick={() => {
                set("stopping");
                recorder.current?.stop();
              }}
            >
              <Square />
              Terminer
            </button>
          )}
          {state !== "installing" && (
            <button className="subtle" onClick={() => finish()}>
              <X />
              Annuler
            </button>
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
            La dictée locale est indisponible dans ce navigateur. Vous pouvez utiliser la dictée du
            clavier dans le champ.
          </span>
          <button className="subtle" disabled={disabled} onClick={() => keyboard(target)}>
            {target === "replace"
              ? "Sélectionner le texte"
              : target === "insert"
                ? "Revenir au curseur"
                : "Écrire la consigne"}
          </button>
        </>
      ) : instruction ? (
        <button
          className="subtle"
          disabled={disabled}
          title="Dicter la consigne"
          aria-label="Dicter la consigne"
          onClick={() => start("instruction")}
        >
          <Mic />
        </button>
      ) : (
        <>
          <button className="subtle" disabled={disabled} onClick={() => start("insert")}>
            <Mic />
            Insérer au curseur
          </button>
          <button className="subtle" disabled={disabled} onClick={() => start("replace")}>
            Remplacer le texte
          </button>
        </>
      )}
      {info && <span role="status">{info}</span>}
    </div>
  );
}
