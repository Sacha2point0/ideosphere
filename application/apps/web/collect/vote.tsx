import {ZoomBar} from "./shortcuts";
import { useState } from "react";
import { Check, Eye, EyeOff, Play, RotateCcw } from "lucide-react";
import { VoteResults } from "./vote-results";
import { PopSounds } from "./sounds";
import { groupPaints } from "./tile-color";
import { previousSelection, type Voting } from "../../../packages/contracts/poll";
import type { Activity } from "../../../packages/contracts/agenda";
import type { HostSession } from "../../../packages/contracts/collect";
import { api } from "../api";
import { variables } from "../preview";
import { Clock, Connection, message, useSession } from "./shared";
import { Invite } from "./controls";

export function Invitation({ id, close }: { id: string; close: () => void }) {
  const path = "workshops/" + id;
  const { session, reload, failure } = useSession<HostSession>(path, "host:" + id);
  const [error, warn] = useState("");
  if (!session) return <p role="status">{failure || "Ouverture…"}</p>;
  return (
    <Invite
      session={{ ...session, status: "open" }}
      close={close}
      error={error || failure}
      share={async (enabled, replace, address) => {
        warn("");
        try {
          await api(path + "/share", "POST", { enabled, replace, address });
          reload();
        } catch (e) {
          warn(message(e));
        }
      }}
    />
  );
}

export function Vote({
  id,
  activity,
  revision,
  refresh,
}: {
  id: string;
  activity: Activity;
  revision: number;
  refresh: () => void;
}) {
  const path = "workshops/" + id + "/agenda/vote/" + encodeURIComponent(activity.id);
  const { session: data, offline, failure, offset, reload } = useSession<Voting>(path, "host:" + id);
  const [limit, setLimit] = useState<number>();
  const [basis, setBasis] = useState<string>();
  const [custom, exclude] = useState<number[]>();
  const [ideas, chooseIdeas] = useState<Record<string, number[]>>({});
  const [prepare, setup] = useState(false);
  const [previous, select] = useState("");

  const [error, warn] = useState("");
  const [busy, lock] = useState(false);
  if (!data) return <p role="status">{failure || "Chargement des thèmes…"}</p>;
  const mentions = activity.method === "mentions";
  const latest = data.rounds.at(-1);
  const live = latest?.state === "open";
  const pick = !latest || prepare;
  const round = pick ? undefined : (data.rounds.find((x) => x.id === previous) ?? latest);
  const prior = data.rounds.find((x) => x.id === previous) ?? latest;
  const restore = pick && prior ? previousSelection(data.options, prior) : undefined;
  const saved = data.options.filter((o) => o.availability);
  const excluded = custom ?? saved.map((o) => o.group);
  const signature = JSON.stringify(data.options.map((o) => [o.group, o.version, o.availability]));
  const stale = basis !== undefined && basis !== signature;
  const choices = data.options
    .filter((o) => !excluded.includes(o.group))
    .map(({ group, version, availability }) => ({
      availability,
      group,
      version,
      ideas: ideas[group + "-" + version],
    }));
  const entries = choices.reduce((n, x) => n + (x.ideas?.length ?? 1), 0);
  const maximum = Math.min(entries, activity.points);
  const budget = Math.min(maximum, limit ?? maximum);
  const incomplete = choices.some((x) => x.ideas?.length === 0);
  const disabled = busy || offline;
  const mismatch = data.planRevision !== revision;
  async function send(action: "open" | "resume" | "reveal" | "hide") {
    if (!data || busy) return;
    if (action === "open" || action === "hide") {
      try {
        void PopSounds.prepare()
          .resume()
          .catch(() => {});
      } catch {
        /* Audio facultatif. */
      }
    }
    lock(true);
    warn("");
    try {
      await api(
        path,
        "POST",
        action === "open"
          ? {
              action,
              revision,
              replace: data.openCollection,
              options: choices,
              budget: mentions ? undefined : budget,
            }
          : action === "resume"
            ? { action, revision, replace: data.openCollection, id: latest?.id }
            : { action, id: round?.id },
      );
      if (action === "open" || action === "resume") select("");
      setup(false);

      refresh();
    } catch (e) {
      warn(message(e));
    } finally {
      reload();
      lock(false);
    }
  }

  return (
    <>
      <div className="vote-stage live-theme" style={{ ...variables(data.theme), ...groupPaints(data.theme) }}>
        <Connection offline={offline} />
        <div className="vote-line vote-heading">
          <h1>{round?.question || activity.prompt || activity.title}</h1>
          <strong>{mentions ? "Jugement majoritaire" : "Gommettes"} · Tour {round ? data.rounds.indexOf(round) + 1 : data.rounds.length + 1}</strong>
          {round?.state === "open" && round.until && (
            <Clock
              offset={offset}
              session={{
                minutes: round.minutes,
                timer: { remaining: 0, until: round.until },
              }}
            />
          )}
          {!pick && data.rounds.length > 1 && (
            <select aria-label="Tour affiché" value={round?.id} onChange={(e) => select(e.target.value)}>
              {data.rounds.map((r, i) => (
                <option value={r.id} key={r.id}>
                  Tour {i + 1}
                </option>
              ))}
            </select>
          )}
        </div>
        {pick ? (
          <>
            <div
              onClickCapture={() => {
                if (!basis) setBasis(signature);
              }}
            >
              <div className="vote-line">
                <span>
                  {choices.length} sur {data.options.length} thème{data.options.length > 1 ? "s" : ""} sélectionné
                  {choices.length > 1 ? "s" : ""} · {mentions ? "Une mention par choix" : budget + " point" + (budget > 1 ? "s" : "") + " par personne"}
                </span>
                {prior && restore && (
                  <button
                    onClick={() => {
                      exclude(restore.excluded);
                      chooseIdeas(restore.ideas);
                      setLimit(prior.points);
                    }}
                  >
                    Reprendre les choix du tour {data.rounds.indexOf(prior) + 1}
                  </button>
                )}
                <button
                  disabled={!data.options.length}
                  onClick={() => exclude(excluded.length ? [] : data.options.map((o) => o.group))}
                >
                  {excluded.length ? "Tout sélectionner" : "Tout désélectionner"}
                </button>
              </div>
              {prior && !restore && (
                <p>Les thèmes ont changé depuis ce tour. Choisissez les éléments à soumettre au vote.</p>
              )}
              {!!saved.length && (
                <p>Les thèmes archivés ou dont le groupe a changé restent disponibles dans leur dernière version enregistrée.</p>
              )}
              {data.options.map((o) => {
                const key = o.group + "-" + o.version;
                const selected = !excluded.includes(o.group);
                const indices = ideas[key];
                const all = o.bullets.map((_, i) => i);
                function change(values?: number[]) {
                  const next = { ...ideas };
                  if (values) next[key] = values;
                  else delete next[key];
                  chooseIdeas(next);
                }
                return (
                  <div key={key} className="vote-theme">
                    <div className="vote-line">
                      <button
                        className="vote-option"
                        type="button"
                        aria-pressed={selected}
                        onClick={() =>
                          exclude(selected ? [...excluded, o.group] : excluded.filter((x) => x !== o.group))
                        }
                      >
                        <span>{selected && <Check />}</span>
                        {o.title}
                        {o.availability && (
                          <small>{o.availability === "archived" ? "Archivé" : "Groupe modifié"}</small>
                        )}
                      </button>
                      {selected && (
                        <div className="vote-level" role="group" aria-label={"Voter sur " + o.title}>
                          <button aria-pressed={!indices} onClick={() => change()}>
                            Thème entier
                          </button>
                          <button
                            aria-pressed={!!indices}
                            disabled={!all.length}
                            onClick={() => {
                              if (!indices) change(all);
                            }}
                          >
                            Idées clés
                          </button>
                        </div>
                      )}
                    </div>
                    {selected && indices && (
                      <div className="vote-ideas">
                        <button
                          className="vote-subset"
                          onClick={() => change(indices.length === all.length ? [] : all)}
                        >
                          {indices.length === all.length
                            ? "Décocher toutes les idées"
                            : "Cocher toutes les idées"}
                        </button>
                        {o.bullets.map((text, i) => (
                          <label key={i}>
                            <input
                              type="checkbox"
                              checked={indices.includes(i)}
                              onChange={() =>
                                change(indices.includes(i) ? indices.filter((x) => x !== i) : [...indices, i])
                              }
                            />
                            {text}
                          </label>
                        ))}
                        {!indices.length && (
                          <p role="status">Cochez au moins une idée ou désélectionnez ce thème.</p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            {stale && (
              <p role="alert">
                La collecte a changé.{" "}
                <button
                  onClick={() => {
                    setBasis(signature);
                    exclude(undefined);
                    chooseIdeas({});
                  }}
                >
                  Reprendre la sélection avec les thèmes à jour
                </button>
              </p>
            )}
            {(data.problem || !data.options.length) && (
              <p role="status">
                {data.problem ||
                  "Aucun thème à jour dans la collecte choisie. Créez ou actualisez les thèmes avant de voter."}
              </p>
            )}
            {mismatch && (
              <button
                onClick={() => {
                  refresh();
                  reload();
                }}
              >
                Actualiser le déroulé
              </button>
            )}
            {mentions && <p className="vote-rule">{activity.scale.split("\n").filter(Boolean).join(" · ")}</p>}
            {!mentions && entries > 0 && (
              <div className="vote-line vote-budget">
                <label>
                  Points par personne pour ce tour{" "}
                  <select
                    disabled={disabled || maximum === 1}
                    value={budget}
                    onChange={(e) => setLimit(Number(e.target.value))}
                  >
                    {Array.from({ length: maximum }, (_, i) => (
                      <option key={i} value={i + 1}>
                        {i + 1}
                      </option>
                    ))}
                  </select>
                </label>
                <span>
                  {budget === entries && entries > 1
                    ? "Avec ce réglage, chaque personne devra cocher tous les choix."
                    : "Un seul point par choix."}
                </span>
              </div>
            )}
            <div className="vote-actions vote-launch"><ZoomBar/>
              <strong>{entries} choix sur le bulletin</strong>
              {latest && <button onClick={() => setup(false)}>Retour aux résultats</button>}
              <button
                className="dot-primary"
                disabled={disabled || stale || incomplete || mismatch || !!data.problem || !choices.length}
                onClick={() => send("open")}
              >
                <Play />
                Ouvrir le vote
              </button>
            </div>
          </>
        ) : (
          round && (
            <>
              <VoteResults key={round.id} round={round} />
              <div className="vote-actions poll-bar"><ZoomBar/>
                {round.state === "open" ? (
                  <strong>Vote en direct</strong>
                ) : !live && round === latest ? (
                  <button className="vote-secondary" disabled={disabled || mismatch} onClick={() => send("resume")}>
                    <Play /> Reprendre le vote
                  </button>
                ) : (
                  <strong>Tour précédent</strong>
                )}
                <button
                  className="dot-primary"
                  disabled={disabled}
                  onClick={() => send((round.scores || round.distributions) ? "hide" : "reveal")}
                >
                  {(round.scores || round.distributions) ? (
                    <>
                      <EyeOff />
                      Masquer les votes
                    </>
                  ) : (
                    <>
                      <Eye />
                      Afficher les votes
                    </>
                  )}
                </button>
                <button
                  className="vote-secondary"
                  disabled={disabled}
                  onClick={(event) => {
                    event.currentTarget.closest(".sequence-screen")?.scrollTo(0, 0);
                    reload();
                    setup(true);
                    setLimit(undefined);
                    setBasis(undefined);
                    exclude(undefined);
                    chooseIdeas({});
                  }}
                >
                  <RotateCcw />
                  Nouveau tour
                </button>
              </div>
            </>
          )
        )}
        {(error || failure) && <p role="alert">{error || failure}</p>}
      </div>
    </>
  );
}
