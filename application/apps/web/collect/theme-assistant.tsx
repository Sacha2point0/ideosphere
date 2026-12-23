import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, Sparkles, Minimize2, Maximize2, RefreshCw } from "lucide-react";
import { type ModelSettings, providers } from "../../../packages/contracts";
import type { HostSession } from "../../../packages/contracts/collect";
import { actions, type Action, type ThemeProposal } from "../../../packages/contracts/themes";
import { api } from "../api";
import { Dialog, message } from "./shared";
import { Dictation } from "./dictation";
const shortcuts = [
  ["shorten", Minimize2],
  ["expand", Maximize2],
  ["rewrite", RefreshCw],
] as const;
import { emblems } from "./emblems";
import { tileColor } from "./bento";
import type { Topic } from "./theme-dialogs";

export function ThemeAssistant({
  session,
  topic,
  close,
  reload,
}: {
  session: HostSession;
  topic: Topic;
  close: () => void;
  reload: () => void;
}) {
  const [basis] = useState(session);
  const [models, setModels] = useState<ModelSettings>();
  const [instruction, write] = useState("");
  const [recording, lock] = useState(false);
  const [busy, wait] = useState(false);
  const [saving, save] = useState(false);
  const [error, warn] = useState("");
  const [confirm, ask] = useState<Action>();
  const [proposal, display] = useState<ThemeProposal>();
  const [original, compare] = useState(false);
  const input = useRef<HTMLTextAreaElement>(null);
  const request = useRef<AbortController | null>(null);
  const route = models?.ai.routes.edit_content;
  const provider = route && providers[route.provider];
  useEffect(() => {
    const controller = new AbortController();
    api<ModelSettings>(
      "models",
      "GET",
      undefined,
      AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
    )
      .then(setModels)
      .catch((e) => {
        if (!controller.signal.aborted) warn(message(e));
      });
    return () => {
      controller.abort();
      request.current?.abort();
    };
  }, []);
  async function run(action: Action, approved = false) {
    if (!provider || !models || busy || recording) return;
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
      const answer = await api<ThemeProposal>(
        "workshops/" + basis.id + "/rewrite-theme",
        "POST",
        {
          group: topic.group,
          version: topic.version,
          modelRevision: models.revision,
          contextRevision: basis.contextRevision,
          action,
          confirmRemote: approved,
          ...(action === "instruct" ? { instruction: instruction.trim() } : {}),
        },
        AbortSignal.any([controller.signal, AbortSignal.timeout(110000)]),
      );
      if (!controller.signal.aborted) {
        compare(false);
        display(answer);
      }
    } catch (e) {
      if (!controller.signal.aborted) warn(message(e));
    } finally {
      if (request.current === controller) {
        request.current = null;
        wait(false);
      }
    }
  }
  async function apply() {
    if (!proposal || saving || original) return;
    save(true);
    warn("");
    try {
      await api("workshops/" + basis.id + "/themes", "POST", {
        group: topic.group,
        version: topic.version,
        method: "edit",
        ...proposal,
      });
      reload();
      close();
    } catch (e) {
      warn(message(e));
      save(false);
    }
  }
  const content = original ? topic : proposal?.content;
  return (
    <Dialog
      wide
      title="Assistant du thème"
      close={() => {
        if (!saving) close();
      }}
    >
      <div className="theme-assistant" style={tileColor(topic.group)}>
        <div className="theme-art-preview">
          <span className="theme-mini">{emblems[topic.displaySymbol]}</span>
          <span>
            <strong>{topic.title}</strong>
            <small>
              Version {topic.version} ·{" "}
              {topic.sources.length === 1 ? "1 pop source" : topic.sources.length + " pops sources"}
            </small>
          </span>
        </div>
        {error && <p role="alert">{error}</p>}
        {content ? (
          <>
            <div className="theme-compare">
              <button disabled={saving} aria-pressed={original} onClick={() => compare(true)}>
                Version actuelle
              </button>
              <button disabled={saving} aria-pressed={!original} onClick={() => compare(false)}>
                Proposition
              </button>
            </div>
            <section className="theme-proposal" aria-live="polite">
              <h3>{content.title}</h3>
              <ul>
                {content.bullets.map((b, i) => (
                  <li key={i}>
                    {b.text}
                    <details>
                      <summary>{b.ids.length === 1 ? "1 source" : b.ids.length + " sources"}</summary>
                      {topic.sources
                        .filter((s) => b.ids.includes(s.id))
                        .map((s) => (
                          <blockquote key={s.id}>{s.text}</blockquote>
                        ))}
                    </details>
                  </li>
                ))}
              </ul>
              <strong>Version rédigée</strong>
              <p>{content.prose}</p>
            </section>
            <div className="writing-choices">
              <button
                className="subtle"
                disabled={saving}
                onClick={() => {
                  display(undefined);
                  compare(false);
                  warn("");
                }}
              >
                Écarter
              </button>
              {original ? (
                <button className="primary" onClick={() => compare(false)}>
                  Revoir la proposition
                </button>
              ) : (
                <button className="primary" disabled={saving} onClick={apply}>
                  <Check />
                  {saving ? "Enregistrement…" : "Appliquer et enregistrer"}
                </button>
              )}
            </div>
          </>
        ) : busy ? (
          <div className="writing-wait">
            <span role="status">
              <Sparkles /> Révision du thème en cours…
            </span>
            <button
              className="subtle"
              onClick={() => {
                request.current?.abort();
                request.current = null;
                wait(false);
              }}
            >
              Annuler
            </button>
          </div>
        ) : confirm ? (
          <>
            <strong>
              {actions[confirm]} · {provider?.label}
            </strong>
            <p>
              Le thème, ses pops sources, le contexte de l’atelier et la consigne éventuelle seront
              transmis à {route?.model}. Cet appel peut être facturé.
            </p>
            <div className="writing-choices">
              <button className="subtle" onClick={() => ask(undefined)}>
                Annuler
              </button>
              <button className="primary" onClick={() => run(confirm, true)}>
                Confirmer l’envoi
              </button>
            </div>
          </>
        ) : !models ? (
          !error && <p role="status">Lecture des réglages…</p>
        ) : !provider || !route ? (
          <p>Activez « Reformuler un texte » dans les réglages IA.</p>
        ) : (
          <>
            <p>
              Modifiez ensemble le titre, les idées clés et la version rédigée. Vous pourrez comparer les
              deux versions avant d’enregistrer.
            </p>
            {topic.stale && (
              <p>
                Cette carte a changé de composition. L’assistant s’appuie sur les sources de la version
                affichée.
              </p>
            )}
            <div className="writing-actions">
              {shortcuts.map(([action, Icon]) => (
                <button
                  key={action}
                  disabled={recording || !!instruction.trim()}
                  onClick={() => run(action)}
                >
                  <Icon />
                  {actions[action]}
                </button>
              ))}
            </div>
            <label htmlFor="theme-instruction">Ou donnez une consigne</label>
            <div className="theme-instruction">
              <textarea
                id="theme-instruction"
                rows={3}
                enterKeyHint="send"
                ref={input}
                value={instruction}
                disabled={recording}
                maxLength={600}
                placeholder="Par exemple, reformule le thème en trois actions concrètes et raccourcis le titre."
                onKeyDown={(e) => {
                  if (
                    e.key !== "Enter" ||
                    e.shiftKey ||
                    e.nativeEvent.isComposing ||
                    e.nativeEvent.keyCode === 229
                  )
                    return;
                  e.preventDefault();
                  if (!e.repeat && instruction.trim()) void run("instruct");
                }}
                onChange={(e) => {
                  write(e.target.value);
                  warn("");
                }}
              />
              {!recording && instruction.trim() && (
                <button
                  type="button"
                  className="send-instruction"
                  aria-label="Envoyer la consigne"
                  title="Envoyer la consigne (Entrée)"
                  onClick={() => run("instruct")}
                >
                  <ArrowUp />
                </button>
              )}
            </div>
            <div className="theme-prompt-tools">
              <Dictation
                instruction
                disabled={recording}
                lock={lock}
                keyboard={() => input.current?.focus()}
                receive={(text) => {
                  if (text.length > 600) {
                    warn("Limitez la consigne à 600 caractères.");
                    return;
                  }
                  write(text);
                  warn("");
                }}
              />
              {!recording && (
                <small>
                  {provider.local ? "En local" : provider.label} · {route.model}
                </small>
              )}
            </div>
          </>
        )}
      </div>
    </Dialog>
  );
}
