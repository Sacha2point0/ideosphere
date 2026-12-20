import { useState } from "react";
import { ChevronDown, LockKeyhole, Play, ShieldCheck } from "lucide-react";
import {
  allows,
  aiSchema,
  providerIds,
  providers,
  tasks,
  taskIds,
  type AI,
  type Catalog,
  type Profile,
  type Provider,
  type Route,
  type Task,
} from "../../packages/contracts";
import { api } from "./api";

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
  const [probe, setProbe] = useState<{
    task: Task;
    pending?: boolean;
    message: string;
    success?: boolean;
  }>();
  const update = (patch: Partial<AI>) => {
    setProbe(undefined);
    change({ ...ai, ...patch });
  };
  const setRoute = (task: Task, route: Route | null) =>
    update({ routes: { ...ai.routes, [task]: route } });
  function toggle() {
    const routes = { ...ai.routes };
    const external = taskIds.filter((t) => routes[t] && !providers[routes[t]!.provider].local);
    if (!ai.localOnly && external.length) {
      if (
        !confirm(
          "Désactiver les " +
            external.length +
            " tâches reliées à un fournisseur externe ? Vous pourrez annuler avant d’enregistrer.",
        )
      )
        return;
      for (const id of external) routes[id] = null;
    }
    update({ localOnly: !ai.localOnly, routes });
  }
  async function check(task: Task, id: Provider) {
    const remote = !providers[id].local;
    if (
      remote &&
      !confirm(
        "Envoyer une phrase fictive au fournisseur " +
          providers[id].label +
          " ? Cet appel peut être facturé.",
      )
    )
      return;
    setProbe({ task, pending: true, message: "Test en cours…" });
    try {
      await api("clients/" + draft.id + "/probe", "POST", {
        task,
        revision: draft.revision,
        confirmRemote: remote,
      });
      setProbe({ task, success: true, message: "Le modèle répond." });
    } catch (error) {
      setProbe({ task, message: (error as Error).message });
    }
  }
  const issues = aiSchema.safeParse(ai).error?.issues;
  return (
    <section className="models" aria-label="Intelligence artificielle">
      <div className="ai-title">
        <div>
          <h2>Modèles par tâche</h2>
          <p>Choisissez un fournisseur et indiquez le nom exact du modèle pour chaque usage.</p>
        </div>
        <button role="switch" aria-checked={ai.localOnly} onClick={toggle}>
          <ShieldCheck /> Local uniquement <span className="switch" />
        </button>
      </div>
      <p className="privacy">
        {ai.localOnly
          ? "Seuls les services locaux sont disponibles. Aucun relais vers une API externe."
          : "Un fournisseur externe recevra les données des tâches qui lui sont confiées. Aucun relais automatique."}
      </p>
      <div className="model-head model-grid" aria-hidden="true">
        <span>Tâche</span>
        <span>Fournisseur</span>
        <span>Modèle</span>
        <span>Connexion</span>
      </div>
      {taskIds.map((task) => {
        const row = ai.routes[task],
          label = tasks[task].label;
        const invalid = issues?.some((issue) => issue.path[1] === task);
        return (
          <div key={task} className="model-row">
            <div className="model-grid">
              <h3>{label}</h3>
              <div className="select">
                <select
                  aria-label={"Fournisseur · " + label}
                  value={row?.provider || ""}
                  onChange={(event) =>
                    setRoute(
                      task,
                      event.target.value
                        ? { provider: event.target.value as Provider, model: "" }
                        : null,
                    )
                  }
                >
                  <option value="">Désactivé</option>
                  {providerIds
                    .filter((id) => allows(task, id, ai.localOnly))
                    .map((id) => (
                      <option key={id} value={id}>
                        {providers[id].label}
                      </option>
                    ))}
                </select>
                <ChevronDown />
              </div>
              {row ? (
                <input
                  aria-label={"Modèle · " + label}
                  maxLength={140}
                  spellCheck={false}
                  autoComplete="off"
                  value={row.model}
                  placeholder="Nom du modèle"
                  aria-invalid={!!invalid}
                  onChange={(event) => setRoute(task, { ...row, model: event.target.value })}
                />
              ) : (
                <span className="dash" aria-hidden="true">
                  —
                </span>
              )}
              <div className="connection">
                {!row ? null : !configured[row.provider] ? (
                  <span>À configurer sur le serveur</span>
                ) : tasks[task].kind === "audio" ? (
                  <span>Test audio à part</span>
                ) : (
                  <button
                    className="subtle"
                    disabled={dirty || !!probe?.pending}
                    onClick={() => check(task, row.provider)}
                  >
                    <Play /> Tester
                  </button>
                )}
              </div>
            </div>
            {invalid && (
              <p className="row-error">
                Indiquez un identifiant de modèle valide et compatible avec ce fournisseur.
              </p>
            )}
            {probe?.task === task && (
              <p role="status" className={probe.success || probe.pending ? "row-info" : "row-error"}>
                {probe.message}
              </p>
            )}
          </div>
        );
      })}
      <div className="notice">
        <LockKeyhole />
        <p>
          Les clés et les adresses restent sur le serveur. L’enregistrement ne déclenche aucun appel. Le
          test envoie une phrase fictive après enregistrement. Une adresse configurée ne garantit pas la
          disponibilité du modèle.
        </p>
      </div>
    </section>
  );
}
