import { useEffect, useRef, useState } from "react";
import { ChevronDown, Cloud, HardDrive, KeyRound, LockKeyhole, Play, ShieldCheck } from "lucide-react";
import {
  aiSchema,
  allows,
  providers,
  providerIds,
  taskIds,
  tasks,
  type AI,
  type Catalog,
  type Profile,
  type Connections,
  type Provider,
  type RemoteProvider,
  type Route,
  type Task,
} from "../../packages/contracts";
import { api } from "./api";
import { ApiKeys } from "./api-key";
import "./ai.css";

const examples: Record<Task, string> = {
  transcribe: "Passer d’un enregistrement à un texte.",
  extract_pops: "Repérer les idées distinctes dans ce texte.",
  suggest_keyword: "Trouver le mot à afficher dans la constellation.",
  embed_pops: "Mesurer la proximité entre les phrases.",
  suggest_groups: "Proposer des regroupements de pops.",
  summarize_group: "Rédiger la carte d’une thématique.",
  edit_content: "Améliorer la rédaction à la demande.",
  fill_form: "Remplir les champs à partir des idées retenues.",
};
const modes = { off: "Désactivé", local: "En local", external: "API externe" };
type Mode = keyof typeof modes;
type Prompt =
  | { kind: "allow"; task?: Task }
  | { kind: "block" }
  | { kind: "probe"; task: Task }
  | { kind: "key"; provider: RemoteProvider };
type Probe = { task: Task; pending?: boolean; message: string; success?: boolean };

function services(task: Task, local: boolean) {
  return providerIds.filter((id) => providers[id].local === local && allows(task, id, false));
}
function selectedMode(route: Route | null): Mode {
  return route ? (providers[route.provider].local ? "local" : "external") : "off";
}
function nameFor(id: Provider, task: Task) {
  return id === "local" && task === "transcribe" ? "Transcription locale" : providers[id].label;
}

export function Models({
  draft,
  configured,
  dirty,
  change,
}: {
  draft: Profile;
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
  useEffect(() => {
    let current = true;
    api<Connections>("clients/" + draft.id + "/connections")
      .then((data) => {
        if (current) setConnections(data);
      })
      .catch(() => {
        if (current) setKeyError("Impossible de lire l’état des clés. Rechargez la page.");
      });
    return () => {
      current = false;
    };
  }, [draft.id]);
  useEffect(() => {
    if (prompt) modal.current?.showModal();
    else modal.current?.close();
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
    setRoute(task, { provider: services(task, mode === "local")[0]!, model: "" });
  }
  function allow(task?: Task) {
    const routes = { ...ai.routes };
    if (task) routes[task] = { provider: services(task, false)[0]!, model: "" };
    update({ localOnly: false, routes });
    close();
  }
  function block() {
    const routes = { ...ai.routes };
    for (const id of external) routes[id] = null;
    update({ localOnly: true, routes });
    close();
  }
  async function check(task: Task) {
    close();
    const token = ++request.current;
    setProbe({ task, pending: true, message: "Test en cours…" });
    try {
      await api("clients/" + draft.id + "/probe", "POST", {
        task,
        revision: draft.revision,
        confirmRemote: selectedMode(ai.routes[task]) === "external",
      });
      if (token === request.current)
        setProbe({ task, success: true, message: "Le modèle a répondu au test." });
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
          <p>
            Choisissez où traiter chaque action de l’atelier. Les tâches désactivées ne font aucun appel.
          </p>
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
              Un fournisseur comme OpenAI, Mistral ou Kimi reçoit les données de cette tâche. Une clé
              d’API est nécessaire.
            </p>
          </div>
        </div>
      </div>
      {taskIds.map((task) => {
        const row = ai.routes[task];
        const label = tasks[task].label;
        const mode = selectedMode(row);
        const local = mode === "local";
        const invalid = issues?.some((issue) => issue.path[1] === task);
        const keyStatus = row && !local ? connections?.[row.provider as RemoteProvider] : null;
        const ready =
          row &&
          (local ? configured[row.provider] : keyStatus === "server" || keyStatus === "temporary");
        return (
          <section className="ai-task" key={task} aria-labelledby={"task-" + task}>
            <div className="ai-row">
              <div>
                <h3 id={"task-" + task}>{label}</h3>
                <p>{examples[task]}</p>
              </div>
              <div className="modes" role="group" aria-label={"Traitement · " + label}>
                {(Object.keys(modes) as Mode[]).map((id) => (
                  <button key={id} aria-pressed={mode === id} onClick={() => choose(task, id)}>
                    {modes[id]}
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
                      onChange={(e) =>
                        setRoute(task, { provider: e.target.value as Provider, model: "" })
                      }
                    >
                      {services(task, local).map((id) => (
                        <option key={id} value={id}>
                          {nameFor(id, task)}
                        </option>
                      ))}
                    </select>
                    <ChevronDown />
                  </div>
                </div>
                <div>
                  <label htmlFor={"model-" + task}>Identifiant du modèle</label>
                  <input
                    id={"model-" + task}
                    aria-label={"Modèle · " + label}
                    maxLength={140}
                    spellCheck={false}
                    autoComplete="off"
                    value={row.model}
                    placeholder={local ? "Nom du modèle installé" : "Nom fourni par le service"}
                    aria-invalid={!!invalid && !!row.model}
                    onChange={(e) => setRoute(task, { ...row, model: e.target.value })}
                  />
                </div>
                <div className="ai-connect">
                  {ready ? (
                    tasks[task].kind === "audio" ? (
                      <span>Test audio indisponible</span>
                    ) : (
                      <button
                        className="key-button"
                        disabled={dirty || !!probe?.pending}
                        onClick={() => (local ? check(task) : setPrompt({ kind: "probe", task }))}
                      >
                        <Play /> Tester
                      </button>
                    )
                  ) : keyStatus === "missing" ? (
                    <button
                      className="key-button"
                      onClick={() => openKeys(row.provider as RemoteProvider)}
                    >
                      <KeyRound /> Ajouter une clé
                    </button>
                  ) : (
                    <span>
                      {local || keyStatus === "noEndpoint"
                        ? "Adresse à configurer"
                        : keyError || "Vérification…"}
                    </span>
                  )}
                </div>
                <p className="ai-help">
                  {row.provider === "ollama"
                    ? "Ollama doit être lancé sur la machine qui héberge Idéosphère."
                    : row.provider === "local"
                      ? configured.local
                        ? "Le logiciel local doit accepter les requêtes au format OpenAI."
                        : "Pour un autre logiciel, configurez son adresse dans LOCAL_AI_BASE_URL sur le serveur."
                      : keyStatus === "noEndpoint"
                        ? "Indiquez l’adresse HTTPS de ce fournisseur dans CUSTOM_AI_BASE_URL sur le serveur."
                        : keyStatus === "temporary"
                          ? "Clé temporaire pour ce client."
                          : keyStatus === "server"
                            ? "Clé configurée sur le serveur."
                            : "Une clé est nécessaire pour appeler ce fournisseur."}
                  {ready && dirty && tasks[task].kind !== "audio" ? " Enregistrez avant de tester." : ""}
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
          Enregistrer ne déclenche aucun appel. Le test utilise une phrase fictive. En cas d’échec, aucun
          autre fournisseur ne reçoit les données.
        </p>
      </div>
      <dialog ref={modal} aria-labelledby="modal-title" onCancel={close}>
        {prompt?.kind === "key" && connections && (
          <ApiKeys
            client={draft}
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
        {prompt?.kind === "allow" && (
          <>
            <h2 id="modal-title">Autoriser les API externes ?</h2>
            <p>
              Pour <strong>{draft.name}</strong>, seules les tâches réglées sur « API externe » pourront
              envoyer des données à un fournisseur. Les autres resteront inchangées.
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
            <p>Les tâches suivantes seront désactivées pour ce client après enregistrement.</p>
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
              Tester l’API de {providers[ai.routes[prompt.task]!.provider].label} ?
            </h2>
            <p>
              Le test envoie uniquement la phrase « Le jardin est ouvert le mercredi. » au modèle{" "}
              <strong>{ai.routes[prompt.task]!.model}</strong>. Cet appel peut être facturé.
            </p>
            <div className="prompt-actions">
              <button onClick={close}>Annuler</button>
              <button className="primary" onClick={() => check(prompt.task)}>
                Envoyer le test
              </button>
            </div>
          </>
        )}
      </dialog>
    </section>
  );
}
