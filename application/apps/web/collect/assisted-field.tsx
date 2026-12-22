import { useEffect, useId, useRef, useState } from "react";
import { Check, Mic, Sparkles, X } from "lucide-react";
import { type ModelSettings, providers } from "../../../packages/contracts";
import { type Action, type Proposal } from "../../../packages/contracts/themes";
import { flushSync } from "react-dom";
import { Dictation, type DictationControl } from "./dictation";
import { message } from "./shared";
import "./assisted-field.css";

export type Tools = {
  models?: ModelSettings;
  error: string;
  open?: { id: string };
  show: (tool?: { id: string }) => void;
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
  const open = tools.open?.id === id;
  const input = useRef<HTMLInputElement | HTMLTextAreaElement | null>(null);
  const attrs = {
    id: uid,
    value,
    maxLength: limit,
    readOnly: tools.locked,
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => change(e.target.value),
    ref: (node: HTMLTextAreaElement | HTMLInputElement | null) => {
      input.current = node;
    },
  };
  return (
    <section className="assisted-field" data-active={open}>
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
          aria-expanded={open}
          onClick={() => {
            flushSync(() => tools.show({ id }));
            voice.current?.start();
          }}
        >
          <Mic />
        </button>
      </div>
      {rows === 1 ? <input {...attrs} /> : <textarea {...attrs} rows={rows} />}
      {open && (
        <FieldDictation
          voice={voice}
          tools={tools}
          change={change}
          sources={sources}
          propose={propose}
          value={value}
          rows={rows}
          limit={limit}
          keyboard={(mode) => {
            input.current?.focus();
            if (mode === "replace") input.current?.select();
          }}
        />
      )}
    </section>
  );
}

function FieldDictation({
  voice,
  tools,
  change,
  sources,
  propose,
  value,
  limit,
  rows,
  keyboard,
}: Omit<Props, "id" | "label" | "assisted"> & {
  voice: React.Ref<DictationControl>;
  keyboard: (mode: string) => void;
}) {
  const [result, display] = useState<Proposal>();
  const [confirm, ask] = useState("");
  const [pending, wait] = useState(false);
  const [error, warn] = useState("");
  const request = useRef<AbortController | null>(null);
  const review = useRef<HTMLDivElement>(null);
  const route = tools.models?.ai.routes.edit_content;
  const provider = route && providers[route.provider];
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    review.current?.scrollIntoView({ block: "nearest" });
  }, [result, confirm, pending, error]);
  function dismiss() {
    tools.lock(false);
    tools.show();
  }
  function apply(text: string, origin: string) {
    if (rows === 1) text = text.replace(/[\n\r]+/g, " ");
    if (text.length > limit) {
      warn("Le texte dépasse " + limit + " caractères. Raccourcissez la dictée.");
      return;
    }
    change(text, origin);
    dismiss();
  }
  async function run(instruction: string, approved = false) {
    if (pending) return;
    if (!provider) {
      warn(
        tools.error ||
          (!tools.models
            ? "Lecture des réglages en cours. Réessayez."
            : "Activez « Reformuler un texte » dans les réglages IA."),
      );
      return;
    }
    if (!sources.length) {
      warn("Sélectionnez une source pour cette idée avant d’utiliser l’IA.");
      return;
    }
    if (!value.trim() || value.length > 16000) {
      warn("L’IA a besoin d’un texte initial de 1 à 16 000 caractères.");
      return;
    }
    if (instruction.length > 600) {
      warn("Limitez la consigne à 600 caractères.");
      return;
    }
    warn("");
    if (!provider.local && !approved) {
      ask(instruction);
      return;
    }
    ask("");
    const controller = new AbortController();
    request.current = controller;
    wait(true);
    try {
      const answer = await propose(
        { action: "instruct", instruction, confirmRemote: approved },
        AbortSignal.any([controller.signal, AbortSignal.timeout(110000)]),
      );
      if (!controller.signal.aborted) display(answer);
    } catch (e) {
      if (!controller.signal.aborted) warn(message(e));
    } finally {
      if (request.current === controller) {
        request.current = null;
        wait(false);
      }
    }
  }
  return (
    <div className="writing-tools" ref={review}>
      <div hidden={!!(result || pending || confirm)}>
        <Dictation
          ref={voice}
          disabled={tools.locked}
          lock={tools.lock}
          receive={(text, mode) => (mode === "instruction" ? void run(text) : apply(text, "dictation"))}
          keyboard={keyboard}
          dismiss={dismiss}
        />
      </div>
      {pending ? (
        <div className="writing-wait">
          <span role="status">
            <Sparkles />
            Proposition en cours…
          </span>
          <button
            className="subtle"
            onClick={() => {
              request.current?.abort();
              request.current = null;
              wait(false);
            }}
          >
            <X />
            Annuler
          </button>
        </div>
      ) : confirm ? (
        <div className="writing-result">
          <strong>Confirmer l’envoi à {provider?.label}</strong>
          <p>
            Le texte, les pops associés, le contexte de l’atelier et la consigne seront transmis à{" "}
            {route?.model}. Cet appel peut être facturé.
          </p>
          <div className="writing-choices">
            <button className="subtle" onClick={() => ask("")}>
              Annuler
            </button>
            <button className="primary" onClick={() => run(confirm, true)}>
              Confirmer l’envoi
            </button>
          </div>
        </div>
      ) : result ? (
        <div className="writing-result">
          <strong>Proposition de l’IA</strong>
          <p role="status">{result.text}</p>
          <details>
            <summary>
              {result.references.length === 1 ? "1 pop cité" : result.references.length + " pops cités"}
            </summary>
            {sources
              .filter((s) => result.references.includes(s.id))
              .map((s) => (
                <blockquote key={s.id}>{s.text}</blockquote>
              ))}
          </details>
          <div className="writing-choices">
            <button className="subtle" onClick={() => display(undefined)}>
              Écarter
            </button>
            <button className="primary" onClick={() => apply(result.text, result.origin)}>
              <Check />
              Appliquer
            </button>
          </div>
        </div>
      ) : null}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
