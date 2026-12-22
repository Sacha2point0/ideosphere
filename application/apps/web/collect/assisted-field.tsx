import { useEffect, useId, useRef, useState } from "react";
import { ArrowUp, Check, Mic, Minimize2, Maximize2, RefreshCw, Sparkles, X } from "lucide-react";
import { type ModelSettings, providers } from "../../../packages/contracts";
import { actions, type Action, type Proposal } from "../../../packages/contracts/themes";
import { flushSync } from "react-dom";
import { Dictation, type DictationControl } from "./dictation";
import { message } from "./shared";
import "./assisted-field.css";

type Panel = "assistant" | "voice";
export type Tools = {
  models?: ModelSettings;
  error: string;
  open?: { id: string; panel: Panel };
  show: (tool?: { id: string; panel: Panel }) => void;
  locked: boolean;
  lock: (locked: boolean) => void;
};
type Request = { action: Action; instruction?: string; confirmRemote: boolean };
type Props = {
  id: string;
  label: string;
  value: string;
  rows: number;
  limit: number;
  tools: Tools;
  change: (value: string, origin?: string) => void;
  propose: (request: Request, signal: AbortSignal) => Promise<Proposal>;
  sources: { id: string; text: string }[];
  assisted?: boolean;
};
const shortcuts = [
  ["shorten", Minimize2],
  ["expand", Maximize2],
  ["rewrite", RefreshCw],
] as const;

export function AssistedField({
  id,
  label,
  value,
  rows,
  limit,
  tools,
  change,
  propose,
  sources,
  assisted,
}: Props) {
  const uid = useId();
  const voice = useRef<DictationControl>(null);
  const panel = tools.open?.id === id ? tools.open.panel : undefined;
  const [instruction, write] = useState("");
  const [confirm, ask] = useState<Action>();
  const [result, display] = useState<Proposal>();
  const [pending, wait] = useState(false);
  const [error, warn] = useState("");
  const request = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const prompt = useRef<HTMLInputElement>(null);
  const selection = useRef<[number, number]>([value.length, value.length]);
  const review = useRef<HTMLDivElement>(null);
  const route = tools.models?.ai.routes.edit_content;
  const provider = route && providers[route.provider];
  useEffect(
    () => () => {
      request.current?.abort();
    },
    [],
  );
  useEffect(() => {
    if (result || confirm || pending || panel === "voice")
      review.current?.scrollIntoView({ block: "nearest" });
  }, [result, confirm, pending, panel]);
  const blocked = !sources.length || !value.trim() || value.length > 16000;
  function reset() {
    request.current?.abort();
    request.current = null;
    ask(undefined);
    display(undefined);
    wait(false);
    warn("");
    tools.lock(false);
  }
  function toggle(target: Panel) {
    if (tools.locked) return;
    warn("");
    tools.show(panel === target ? undefined : { id, panel: target });
  }
  async function run(action: Action, approved = false) {
    if (!provider || blocked || pending) return;
    tools.lock(true);
    warn("");
    if (!provider.local && !approved) {
      ask(action);
      return;
    }
    ask(undefined);
    const controller = new AbortController();
    request.current = controller;
    wait(true);
    try {
      const answer = await propose(
        {
          action,
          confirmRemote: approved,
          ...(action === "instruct" ? { instruction: instruction.trim() } : {}),
        },
        AbortSignal.any([controller.signal, AbortSignal.timeout(110000)]),
      );
      if (!controller.signal.aborted) display(answer);
    } catch (e) {
      if (!controller.signal.aborted) {
        warn(message(e));
        tools.lock(false);
      }
    } finally {
      if (!controller.signal.aborted) {
        wait(false);
        request.current = null;
      }
    }
  }
  function dictate(text: string, mode: "insert" | "replace" | "instruction") {
    warn("");
    if (mode === "instruction") {
      if (text.length > 600) {
        warn("La consigne dépasse 600 caractères. Dictez une phrase plus courte.");
        return;
      }
      write(text);
      prompt.current?.focus();
      return;
    }
    const [start, end] = selection.current;
    const before = value.slice(0, start),
      after = value.slice(end);
    const joined =
      mode === "replace"
        ? text
        : before +
          (/\p{L}|\p{N}/u.test(before.slice(-1)) ? " " : "") +
          text +
          (/^[\p{L}\p{N}]/u.test(after) ? " " : "") +
          after;
    if (joined.length > limit) {
      warn("Cette dictée dépasse la limite de " + limit + " caractères. Raccourcissez le texte dicté.");
      return;
    }
    change(joined, "dictation");
    reset();
    tools.show();
  }
  function keyboard(mode: "insert" | "replace" | "instruction") {
    if (mode === "instruction") {
      prompt.current?.focus();
      return;
    }
    input.current?.focus();
    if (mode === "replace") input.current?.select();
    else input.current?.setSelectionRange(...selection.current);
  }
  const remember = (e: React.SyntheticEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    selection.current = [
      e.currentTarget.selectionStart ?? value.length,
      e.currentTarget.selectionEnd ?? value.length,
    ];
  };
  const attrs = {
    id: uid,
    value,
    maxLength: limit,
    readOnly: tools.locked,
    onSelect: remember,
    onBlur: remember,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
      change(e.target.value);
      warn("");
    },
    ref: (node: HTMLTextAreaElement | HTMLInputElement | null) => {
      input.current = node;
    },
  };
  return (
    <section className="assisted-field" data-active={!!panel}>
      <div className="field-heading">
        <label htmlFor={uid}>{label}</label>
        {assisted && (
          <span title="Modification à enregistrer" className="field-changed">
            <Check />
            Modifié
          </span>
        )}
        <button
          className="subtle"
          disabled={tools.locked}
          aria-label={"Dicter · " + label}
          title="Démarrer la dictée locale"
          aria-expanded={panel === "voice"}
          onClick={() => {
            warn("");
            flushSync(() => tools.show({ id, panel: "voice" }));
            voice.current?.start();
          }}
        >
          <Mic />
        </button>
        <button
          className="subtle"
          disabled={tools.locked}
          aria-label={"Assistant · " + label}
          aria-expanded={panel === "assistant"}
          onClick={() => toggle("assistant")}
        >
          <Sparkles />
          Assistant
        </button>
      </div>
      {rows === 1 ? <input {...attrs} /> : <textarea {...attrs} rows={rows} />}
      {panel && (
        <div className="writing-tools" ref={review}>
          {result ? (
            <div className="writing-result">
              <strong>Proposition</strong>
              <p role="status">{result.text}</p>
              {!!result.references.length && (
                <details>
                  <summary>
                    {result.references.length === 1
                      ? "1 pop cité"
                      : result.references.length + " pops cités"}
                  </summary>
                  {sources
                    .filter((s) => result.references.includes(s.id))
                    .map((s) => (
                      <blockquote key={s.id}>{s.text}</blockquote>
                    ))}
                </details>
              )}
              <div className="writing-choices">
                <button className="subtle" onClick={reset}>
                  Écarter
                </button>
                <button
                  className="primary"
                  onClick={() => {
                    change(result.text, result.origin);
                    reset();
                    tools.show();
                    write("");
                  }}
                >
                  <Check />
                  Appliquer
                </button>
              </div>
            </div>
          ) : pending ? (
            <div className="writing-wait">
              <span role="status">
                <Sparkles />
                Proposition en cours…
              </span>
              <button className="subtle" onClick={reset}>
                <X />
                Annuler
              </button>
            </div>
          ) : confirm ? (
            <div className="writing-result">
              <strong>Confirmer l’envoi à {provider?.label}</strong>
              <p>
                Le texte, les pops associés, le contexte de l’atelier et la consigne éventuelle seront
                transmis à {route?.model}. Cet appel peut être facturé.
              </p>
              <div className="writing-choices">
                <button className="subtle" onClick={reset}>
                  Annuler
                </button>
                <button className="primary" onClick={() => run(confirm, true)}>
                  Confirmer l’envoi
                </button>
              </div>
            </div>
          ) : panel === "voice" ? (
            <Dictation
              ref={voice}
              disabled={tools.locked}
              lock={tools.lock}
              receive={dictate}
              keyboard={keyboard}
              hasSelection={selection.current[0] !== selection.current[1]}
              dismiss={() => {
                warn("");
                tools.show();
              }}
            />
          ) : !tools.models ? (
            <p role="status">{tools.error || "Lecture des réglages…"}</p>
          ) : !route || !provider ? (
            <p>Activez « Reformuler un texte » dans les réglages IA pour utiliser l’assistant.</p>
          ) : (
            <>
              <div className="writing-actions">
                {shortcuts.map(([action, Icon]) => (
                  <button key={action} disabled={blocked || tools.locked} onClick={() => run(action)}>
                    <Icon />
                    {actions[action]}
                  </button>
                ))}
              </div>
              <div className="writing-prompt">
                <input
                  ref={prompt}
                  aria-label={"Consigne libre · " + label}
                  value={instruction}
                  disabled={tools.locked}
                  onChange={(e) => write(e.target.value)}
                  onKeyDown={(e) => {
                    if (
                      e.key === "Enter" &&
                      !e.nativeEvent.isComposing &&
                      instruction.trim() &&
                      !blocked &&
                      !tools.locked
                    ) {
                      e.preventDefault();
                      run("instruct");
                    }
                  }}
                  maxLength={600}
                  placeholder="Donner une consigne…"
                />
                <Dictation
                  instruction
                  disabled={tools.locked}
                  lock={tools.lock}
                  receive={dictate}
                  keyboard={keyboard}
                />
                <button
                  title="Proposer une version"
                  aria-label="Envoyer la consigne"
                  className="prompt-submit"
                  disabled={blocked || tools.locked || !instruction.trim()}
                  onClick={() => run("instruct")}
                >
                  <ArrowUp />
                </button>
              </div>
              <small>
                {!sources.length
                  ? "Choisissez d’abord une source pour cette idée."
                  : !value.trim()
                    ? "Écrivez ou dictez un premier texte."
                    : value.length > 16000
                      ? "Réduisez ce texte à 16 000 caractères pour utiliser l’assistant."
                      : (provider.local ? "En local" : provider.label) +
                        " · " +
                        route.model +
                        " · " +
                        sources.length +
                        (sources.length === 1 ? " pop source" : " pops sources")}
              </small>
            </>
          )}
          {error && <p role="alert">{error}</p>}
        </div>
      )}
    </section>
  );
}
