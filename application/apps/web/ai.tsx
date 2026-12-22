import { useEffect, useRef, useState } from "react";
import { ChevronDown, Cloud, HardDrive, KeyRound, LockKeyhole, Play, ShieldCheck } from "lucide-react";
import {
  aiSchema,
  allows,
  collectTasks,
  providers,
  primaryProviders,
  providerIds,
  taskIds,
  tasks,
  localModels,
  type AI,
  type Catalog,
  type ModelSettings,
  type Connections,
  type Provider,
  type RemoteProvider,
  type Route,
  type Task,
} from "../../packages/contracts";
import { modelOptions, suggestion } from "../../packages/contracts/suggestions";
import { api } from "./api";
import { ApiKeys } from "./api-key";
import "./ai.css";

const examples: Record<Task, string> = {
  transcribe: "Passer d’un enregistrement à un texte.",
  extract_pops: "Créer les pops, leurs mots-clés et leurs citations à partir de la transcription.",
  suggest_keyword: "Choisir le mot-clé de chaque contribution écrite.",
  embed_pops: "Mesurer la proximité entre les phrases.",
  choose_illustration: "Choisir l’un des onze dessins à partir de la synthèse.",
  summarize_group: "Rédiger la carte d’une thématique.",
  edit_content: "Améliorer la rédaction à la demande.",
  fill_form: "Remplir les champs à partir des idées retenues.",
};
const modes = { off: "Désactivé", local: "En local", external: "API externe" };
type Mode = keyof typeof modes;
type Prompt =
  | { kind: "allow"; task?: Task }
  | { kind: "block" }
  | { kind: "preset" }
  | { kind: "probe"; task: Task }
  | { kind: "key"; provider: RemoteProvider };
type Probe = { task: Task; pending?: boolean; message: string; success?: boolean };

function services(task: Task, local: boolean) {
  return providerIds.filter((id) => providers[id].local === local && allows(task, id, false));
}
function selectedMode(route: Route | null): Mode {
  return route ? (providers[route.provider].local ? "local" : "external") : "off";
}

function modeLabel(task: Task, mode: Mode, route: Route | null) {
  if (mode === "off") return modes.off;
  const active = selectedMode(route) === mode;
  const target =
    active && route ? route : suggestion(task, mode === "local" ? services(task, true)[0] : undefined);
  if (task === "transcribe") {
    if (target.provider === "whisper") return "Whisper local";
    if (target.provider === "openai" && target.model === "gpt-transcribe") return "GPT-Transcribe";
  }
  if (task === "summarize_group" || task === "choose_illustration") {
    if (target.provider === "ollama" && target.model === localModels.chat) return "Qwen local";
    if (target.provider === "openai" && target.model === "gpt-6.2-sol") return "GPT-6.2 Sol";
  }
  return modes[mode];
}

type Capacity = { limit: number; effective: number; local: boolean };
function AudioCapacity({ revision }: { revision: number }) {
  const [value, setValue] = useState<Capacity>();
  const [saving, setSaving] = useState(false);
  const [error, warn] = useState("");
  const [saved, confirm] = useState(false);
  useEffect(() => {
    let mounted = true;
    api<Capacity>("models/audio-parallel")
      .then((result) => {
        if (mounted) setValue(result);
      })
      .catch(() => {
        if (mounted) warn("Impossible de charger le réglage audio.");
      });
    return () => {
      mounted = false;
    };
  }, [revision]);
  async function save(limit: number) {
    setSaving(true);
    warn("");
    confirm(false);
    try {
      setValue(await api<Capacity>("models/audio-parallel", "PUT", { limit }));
      confirm(true);
    } catch {
      warn("Réglage non enregistré. Réessayez.");
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className="audio-capacity" aria-labelledby="capacity-title">
      <div>
        <h3 id="capacity-title">Traitements audio simultanés</h3>
        <p id="capacity-description">
          Le direct et le différé partagent cette limite. Les lots de chaque prise restent dans l’ordre.
        </p>
        {value?.local && (
          <p>
            Avec une étape locale ou désactivée, une seule prise est traitée à la fois. Le réglage est
            conservé pour les API.
          </p>
        )}
        {error && (
          <p className="row-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <div>
        <select
          aria-label="Nombre maximal de traitements audio par API"
          aria-describedby="capacity-description"
          value={value?.limit ?? ""}
          disabled={!value || saving}
          onChange={(e) => void save(Number(e.target.value))}
        >
          {!value && <option value="">Chargement…</option>}
          {Array.from({ length: 10 }, (_, i) => (
            <option key={i} value={i + 1}>
              {i + 1} {i === 0 ? "prise" : "prises"}
            </option>
          ))}
        </select>
        <small role="status">
          {saving ? "Enregistrement…" : saved ? "Réglage enregistré" : "Enregistrement automatique"}
        </small>
      </div>
    </section>
  );
}

export function Models({
  draft,
  configured,
  dirty,
  change,
}: {
  draft: ModelSettings;
  configured: Catalog;
  dirty: boolean;
  change: (ai: AI) => void;
}) {
  const ai = draft.ai;
  const [probe, setProbe] = useState<Probe>();
  const [connections, setConnections] = useState<Connections>();
  const [keyError, setKeyError] = useState("");
  const [prompt, setPrompt] = useState<Prompt>();
  const modal = useRef<HTMLDialogElement>(null);
  const request = useRef(0);
  const external = taskIds.filter((t) => selectedMode(ai.routes[t]) === "external");
  const issues = aiSchema.safeParse(ai).error?.issues;
  const empty = taskIds.filter((t) => !ai.routes[t]);
  function applyPreset() {
    const routes = { ...ai.routes };
    for (const id of empty) routes[id] = suggestion(id);
    update({ localOnly: false, routes });
    close();
  }
  useEffect(() => {
    let current = true;
    api<Connections>("models/connections")
      .then((data) => {
        if (current) setConnections(data);
      })
      .catch(() => {
        if (current) setKeyError("Impossible de lire l’état des clés. Rechargez la page.");
      });
    return () => {
      current = false;
    };
  }, []);
  useEffect(() => {
    if (prompt) {
      modal.current?.showModal();
      if (prompt.kind === "preset" && modal.current) {
        modal.current.querySelector<HTMLElement>("#modal-title")?.focus({ preventScroll: true });
        modal.current.scrollTop = 0;
      }
    } else modal.current?.close();
  }, [prompt]);
  function close() {
    setPrompt(undefined);
  }
  function update(patch: Partial<AI>) {
    request.current++;
    setProbe(undefined);
    change({ ...ai, ...patch });
  }
  function setRoute(task: Task, route: Route | null) {
    update({ routes: { ...ai.routes, [task]: route } });
  }
  function choose(task: Task, mode: Mode) {
    if (selectedMode(ai.routes[task]) === mode) return;
    if (mode === "off") return setRoute(task, null);
    if (mode === "external" && ai.localOnly) return setPrompt({ kind: "allow", task });
    setRoute(task, mode === "local" ? suggestion(task, services(task, true)[0]!) : suggestion(task));
  }
  function allow(task?: Task) {
    const routes = { ...ai.routes };
    if (task) routes[task] = suggestion(task);
    update({ localOnly: false, routes });
    close();
  }
  function block() {
    const routes = { ...ai.routes };
    for (const id of external) routes[id] = collectTasks.includes(id) ? suggestion(id, "ollama") : null;
    update({ localOnly: true, routes });
    close();
  }
  async function check(task: Task) {
    close();
    const token = ++request.current;
    setProbe({ task, pending: true, message: "Test en cours…" });
    try {
      const result = await api<{ check?: "access" }>("models/probe", "POST", {
        task,
        revision: draft.revision,
        confirmRemote: selectedMode(ai.routes[task]) === "external",
      });
      if (token === request.current)
        setProbe({
          task,
          success: true,
          message:
            result.check === "access"
              ? "Modèle accessible. Aucun audio n’a été envoyé."
              : "Le modèle a répondu au test.",
        });
    } catch (e) {
      if (token === request.current) setProbe({ task, message: (e as Error).message });
    }
  }
  function openKeys(provider: RemoteProvider = "openai") {
    setPrompt({ kind: "key", provider });
  }
  return (
    <section className="models" aria-label="Intelligence artificielle">
      <div className="ai-title">
        <div>
          <h2>IA par tâche</h2>
          <p>Ces réglages s’appliquent à tous les ateliers, quelle que soit la charte graphique.</p>
        </div>
        <div className="ai-actions">
          <button className="key-button" onClick={() => openKeys()} disabled={!connections}>
            <KeyRound /> Clés d’API
          </button>
          <button
            className="policy"
            aria-label="Autoriser les API externes"
            role="switch"
            aria-checked={!ai.localOnly}
            onClick={() =>
              ai.localOnly
                ? setPrompt({ kind: "allow" })
                : external.length
                  ? setPrompt({ kind: "block" })
                  : block()
            }
          >
            <ShieldCheck /> API externes {ai.localOnly ? "bloquées" : "autorisées"}{" "}
            <span className="switch" />
          </button>
        </div>
      </div>
      {keyError && (
        <p className="row-error" role="alert">
          {keyError}
        </p>
      )}
      <div className="provider-strip" role="group" aria-label="Vos fournisseurs">
        {primaryProviders.map((id) => {
          const status = connections?.[id];
          return (
            <button key={id} disabled={!connections} onClick={() => openKeys(id)}>
              <span>{providers[id].label}</span>
              <span
                className="key-state"
                data-ready={status === "server" || status === "temporary" || status === "saved"}
              >
                <KeyRound />
                {status === "server"
                  ? "Clé du serveur"
                  : status === "saved"
                    ? "Sur ce Mac"
                    : status === "temporary"
                      ? "Clé temporaire"
                      : status === "missing"
                        ? "Ajouter la clé"
                        : "…"}
              </span>
            </button>
          );
        })}
      </div>
      <AudioCapacity revision={draft.revision} />
      <div className="ai-guide">
        <div>
          <HardDrive />
          <div>
            <h3>En local</h3>
            <p>
              Le modèle tourne sur la machine qui héberge Idéosphère, avec Ollama ou un autre logiciel
              installé sur place.
            </p>
          </div>
        </div>
        <div>
          <Cloud />
          <div>
            <h3>API externe</h3>
            <p>
              Une seule clé par fournisseur suffit pour toutes les tâches et tous les ateliers. Seul le
              fournisseur choisi reçoit les données de la tâche.
            </p>
          </div>
        </div>
      </div>
      {empty.length > 0 && (
        <div className="preset-line">
          <p>Choisir des modèles pour les tâches encore désactivées.</p>
          <button className="key-button" onClick={() => setPrompt({ kind: "preset" })}>
            Voir la répartition
          </button>
        </div>
      )}
      {taskIds.map((task) => {
        const row = ai.routes[task];
        const label = tasks[task].label;
        const mode = selectedMode(row);
        const local = mode === "local";
        const whisper = row?.provider === "whisper";
        const audio = task === "transcribe";
        const checkable = !audio || whisper || row?.provider === "gemini" || row?.provider === "openai";
        const invalid = issues?.some((issue) => issue.path[1] === task);
        const keyStatus = row && !local ? connections?.[row.provider as RemoteProvider] : null;
        const ready =
          row &&
          (local
            ? configured[row.provider]
            : keyStatus === "server" || keyStatus === "temporary" || keyStatus === "saved");
        return (
          <section className="ai-task" key={task} aria-labelledby={"task-" + task}>
            <div className="ai-row">
              <div>
                <h3 id={"task-" + task}>{label}</h3>
                <p>
                  {audio && row
                    ? local
                      ? "L’audio reste sur cette machine."
                      : "L’enregistrement est envoyé à " +
                        providers[row.provider].label +
                        " pour transcription."
                    : examples[task]}
                </p>
                {audio &&
                  local &&
                  ai.routes.extract_pops &&
                  !providers[ai.routes.extract_pops.provider].local && (
                    <p>
                      Le texte sera envoyé à {providers[ai.routes.extract_pops.provider].label} à
                      l’extraction des pops.
                    </p>
                  )}
              </div>
              <div className="modes" role="group" aria-label={"Traitement · " + label}>
                {(Object.keys(modes) as Mode[])
                  .filter((id) => id !== "off" || !collectTasks.includes(task))
                  .map((id) => (
                    <button key={id} aria-pressed={mode === id} onClick={() => choose(task, id)}>
                      {modeLabel(task, id, row)}
                    </button>
                  ))}
              </div>
            </div>
            {row && (
              <div className="ai-details">
                <div>
                  <label htmlFor={"provider-" + task}>{local ? "Logiciel local" : "Fournisseur"}</label>
                  <div className="select">
                    <select
                      id={"provider-" + task}
                      aria-label={"Fournisseur · " + label}
                      value={row.provider}
                      onChange={(e) => setRoute(task, suggestion(task, e.target.value as Provider))}
                    >
                      {local ? (
                        services(task, true).map((id) => (
                          <option key={id} value={id}>
                            {providers[id].label}
                          </option>
                        ))
                      ) : (
                        <>
                          <optgroup label="Vos fournisseurs">
                            {primaryProviders
                              .filter((id) => allows(task, id, false))
                              .map((id) => (
                                <option key={id} value={id}>
                                  {providers[id].label}
                                </option>
                              ))}
                          </optgroup>
                          <optgroup label="Autres fournisseurs">
                            {services(task, false)
                              .filter((id) => !primaryProviders.some((preferred) => preferred === id))
                              .map((id) => (
                                <option key={id} value={id}>
                                  {providers[id].label}
                                </option>
                              ))}
                          </optgroup>
                        </>
                      )}
                    </select>
                    <ChevronDown />
                  </div>
                </div>
                <div>
                  <label htmlFor={"model-" + task}>Identifiant du modèle</label>
                  <input
                    id={"model-" + task}
                    readOnly={whisper}
                    list={modelOptions(task, row.provider).length ? "choices-" + task : undefined}
                    aria-label={"Modèle · " + label}
                    maxLength={140}
                    spellCheck={false}
                    autoComplete="off"
                    value={row.model}
                    placeholder={local ? "Nom du modèle installé" : "Nom fourni par le service"}
                    aria-invalid={!!invalid && !!row.model}
                    onChange={(e) => setRoute(task, { ...row, model: e.target.value })}
                  />
                  <datalist id={"choices-" + task}>
                    {modelOptions(task, row.provider).map((id) => (
                      <option key={id} value={id} />
                    ))}
                  </datalist>
                </div>
                <div className="ai-connect">
                  {ready ? (
                    !checkable ? (
                      <span>Test audio indisponible</span>
                    ) : (
                      <button
                        className="key-button"
                        disabled={dirty || !!probe?.pending}
                        onClick={() => (local ? check(task) : setPrompt({ kind: "probe", task }))}
                      >
                        <Play /> {task === "transcribe" ? "Vérifier l’accès" : "Tester"}
                      </button>
                    )
                  ) : keyStatus === "missing" ? (
                    <span>Clé manquante</span>
                  ) : (
                    <span>
                      {whisper
                        ? "Whisper indisponible"
                        : local || keyStatus === "noEndpoint"
                          ? "Adresse à configurer"
                          : keyError || "Vérification…"}
                    </span>
                  )}
                </div>
                <p className="ai-help">
                  {whisper
                    ? ready
                      ? "Whisper Large v3 Turbo est installé."
                      : "Vérifiez whisper-cli, le modèle Large v3 Turbo et FFmpeg sur la machine."
                    : row.provider === "ollama"
                      ? "Ollama doit être lancé sur la machine qui héberge Idéosphère."
                      : row.provider === "local"
                        ? configured.local
                          ? "Le logiciel local doit accepter les requêtes au format OpenAI."
                          : "Pour un autre logiciel, configurez son adresse dans LOCAL_AI_BASE_URL sur le serveur."
                        : keyStatus === "noEndpoint"
                          ? "Indiquez l’adresse HTTPS de ce fournisseur dans CUSTOM_AI_BASE_URL sur le serveur."
                          : keyStatus === "missing"
                            ? "Renseignez ce fournisseur une seule fois dans « Clés d’API » en haut de page."
                            : ""}
                  {!whisper &&
                    !!modelOptions(task, row.provider).length &&
                    " Vous pouvez modifier le modèle proposé."}
                  {ready && dirty && checkable ? " Enregistrez avant de tester." : ""}
                </p>
                {invalid && !!row.model && (
                  <p className="row-error">
                    Vérifiez le nom du modèle. En local, utilisez un modèle sans relais cloud.
                  </p>
                )}
                {probe?.task === task && (
                  <p role="status" className={probe.success || probe.pending ? "row-info" : "row-error"}>
                    {probe.message}
                  </p>
                )}
              </div>
            )}
          </section>
        );
      })}
      <div className="notice">
        <LockKeyhole />
        <p>
          Enregistrer ne déclenche aucun appel. Les tests utilisent une phrase fictive ou vérifient
          l’accès au modèle sans envoyer d’audio. Aucun transfert automatique vers un autre fournisseur.
        </p>
      </div>
      <dialog
        className={prompt?.kind === "preset" ? "proposal" : undefined}
        ref={modal}
        aria-labelledby="modal-title"
        onCancel={close}
      >
        {prompt?.kind === "key" && connections && (
          <ApiKeys
            initial={prompt.provider}
            connections={connections}
            onChange={(value) => {
              setConnections(value);
              setProbe(undefined);
              request.current++;
            }}
            close={close}
          />
        )}
        {prompt?.kind === "preset" && (
          <>
            <h2 tabIndex={-1} id="modal-title">
              Répartition proposée
            </h2>
            <p>Seules les tâches désactivées seront modifiées.</p>
            <dl>
              {empty.map((id) => {
                const route = suggestion(id);
                return (
                  <div key={id}>
                    <dt>{tasks[id].label}</dt>
                    <dd>
                      {providers[route.provider].label}
                      <small>{route.model}</small>
                    </dd>
                  </div>
                );
              })}
            </dl>
            <p>
              Appliquer cette proposition autorise les API externes pour tous les ateliers. Les appels
              peuvent être facturés. Vous pourrez modifier ou annuler les choix avant d’enregistrer.
              Aucun appel n’est lancé ici.
            </p>
            <div className="prompt-actions">
              <button onClick={close}>Annuler</button>
              <button className="primary" onClick={applyPreset}>
                Appliquer aux réglages
              </button>
            </div>
          </>
        )}
        {prompt?.kind === "allow" && (
          <>
            <h2 id="modal-title">Autoriser les API externes ?</h2>
            <p>
              Pour tous les ateliers, seules les tâches réglées sur « API externe » pourront envoyer des
              données à un fournisseur. Les autres resteront inchangées.
            </p>
            <p>Les appels peuvent être facturés. Aucun envoi ne se fait à cette étape.</p>
            <div className="prompt-actions">
              <button onClick={close}>Annuler</button>
              <button className="primary" onClick={() => allow(prompt.task)}>
                Autoriser
              </button>
            </div>
          </>
        )}
        {prompt?.kind === "block" && (
          <>
            <h2 id="modal-title">Bloquer les API externes ?</h2>
            <p>
              Les quatre tâches de Collect qui utilisent une API externe repasseront sur Qwen avec
              Ollama. Les autres tâches externes seront désactivées.
            </p>
            <ul>
              {external.map((id) => (
                <li key={id}>{tasks[id].label}</li>
              ))}
            </ul>
            <div className="prompt-actions">
              <button onClick={close}>Annuler</button>
              <button className="primary" onClick={block}>
                Bloquer les API
              </button>
            </div>
          </>
        )}
        {prompt?.kind === "probe" && (
          <>
            <h2 id="modal-title">
              {prompt.task === "transcribe" ? "Vérifier l’accès au modèle" : "Tester la connexion"} avec{" "}
              {providers[ai.routes[prompt.task]!.provider].label} ?
            </h2>
            {prompt.task === "transcribe" ? (
              <p>
                Le fournisseur recevra une demande d’accès aux informations du modèle{" "}
                <strong>{ai.routes[prompt.task]!.model}</strong>. Aucun audio ne sera transmis.
              </p>
            ) : (
              <p>
                Le test envoie uniquement la phrase « Le jardin est ouvert le mercredi. » au modèle{" "}
                <strong>{ai.routes[prompt.task]!.model}</strong>. Cet appel peut être facturé.
              </p>
            )}
            <div className="prompt-actions">
              <button onClick={close}>Annuler</button>
              <button className="primary" onClick={() => check(prompt.task)}>
                {prompt.task === "transcribe" ? "Vérifier" : "Envoyer le test"}
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
