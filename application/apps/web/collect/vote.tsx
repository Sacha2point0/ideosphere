import { useState } from "react";
import { Check, Eye, EyeOff, Play, QrCode, RotateCcw, Square } from "lucide-react";
import { ranking, type Voting } from "../../../packages/contracts/poll";
import type { Activity } from "../../../packages/contracts/agenda";
import type { HostSession } from "../../../packages/contracts/collect";
import { api } from "../api";
import { variables } from "../preview";
import { Clock, Connection, message, useSession } from "./shared";
import { Invite } from "./controls";

function Invitation({ id, close }: { id: string; close: () => void }) {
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
  const [basis, setBasis] = useState<string>();
  const [excluded, exclude] = useState<number[]>([]);
  const [ideas, chooseIdeas] = useState<Record<string, number[]>>({});
  const [prepare, setup] = useState(false);
  const [previous, select] = useState("");
  const [invite, show] = useState(false);
  const [error, warn] = useState("");
  const [busy, lock] = useState(false);
  if (!data) return <p role="status">{failure || "Chargement des thèmes…"}</p>;
  const latest = data.rounds.at(-1);
  const live = latest?.state === "open";
  const pick = !latest || (prepare && latest.state === "revealed");
  const round = pick
    ? undefined
    : latest?.state === "revealed"
      ? (data.rounds.find((x) => x.id === previous) ?? latest)
      : latest;
  const signature = JSON.stringify(data.options.map((o) => [o.group, o.version]));
  const stale = basis !== undefined && basis !== signature;
  const choices = data.options
    .filter((o) => !excluded.includes(o.group))
    .map(({ group, version }) => ({ group, version, ideas: ideas[group + "-" + version] }));
  const entries = choices.reduce((n, x) => n + (x.ideas?.length ?? 1), 0);
  const incomplete = choices.some((x) => x.ideas?.length === 0);
  const disabled = busy || offline;
  const mismatch = data.planRevision !== revision;
  async function send(action: "open" | "close" | "reveal") {
    if (!data || busy) return;
    if (
      action === "open" &&
      data.openCollection &&
      !confirm(
        "Clôturer la collecte en cours et ouvrir le vote sur les téléphones ? Les contributions seront conservées.",
      )
    )
      return;
    if (
      action === "close" &&
      !confirm("Clôturer le vote ? Les bulletins non validés ne seront plus acceptés.")
    )
      return;
    lock(true);
    warn("");
    try {
      await api(
        path,
        "POST",
        action === "open"
          ? { action, revision, replace: data.openCollection, options: choices }
          : { action, id: round?.id },
      );
      select("");
      setup(false);
      show(false);
      refresh();
    } catch (e) {
      warn(message(e));
    } finally {
      reload();
      lock(false);
    }
  }
  const results = round && ranking(round);
  return (
    <>
      <div className="vote-stage live-theme" style={variables(data.theme)}>
        <Connection offline={offline} />
        <div className="vote-line">
          <strong>
            Gommettes · Tour {round ? data.rounds.indexOf(round) + 1 : data.rounds.length + 1}
          </strong>
          {live && round?.until && (
            <Clock
              offset={offset}
              session={{ minutes: round.minutes, timer: { remaining: 0, until: round.until } }}
            />
          )}
          {latest?.state === "revealed" && !pick && data.rounds.length > 1 && (
            <select aria-label="Tour affiché" value={round?.id} onChange={(e) => select(e.target.value)}>
              {data.rounds.map((r, i) => (
                <option value={r.id} key={r.id}>
                  Tour {i + 1}
                </option>
              ))}
            </select>
          )}
        </div>
        <h1>{round?.question || activity.prompt || activity.title}</h1>
        {pick ? (
          <>
            <div
              onClickCapture={() => {
                if (!basis) setBasis(signature);
              }}
            >
              <div className="vote-line">
                <span>
                  {choices.length} thème{choices.length > 1 ? "s" : ""} sélectionné
                  {choices.length > 1 ? "s" : ""} · {activity.points} point
                  {activity.points > 1 ? "s" : ""} par personne
                </span>
                <button
                  disabled={!data.options.length}
                  onClick={() => exclude(excluded.length ? [] : data.options.map((o) => o.group))}
                >
                  {excluded.length ? "Tout sélectionner" : "Tout désélectionner"}
                </button>
              </div>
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
                          exclude(
                            selected ? [...excluded, o.group] : excluded.filter((x) => x !== o.group),
                          )
                        }
                      >
                        <span>{selected && <Check />}</span>
                        {o.title}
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
                                change(
                                  indices.includes(i) ? indices.filter((x) => x !== i) : [...indices, i],
                                )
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
                    exclude([]);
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
            <div className="vote-actions vote-launch">
              <strong>{entries} choix sur le bulletin</strong>
              {latest && <button onClick={() => setup(false)}>Retour aux résultats</button>}
              <button
                className="dot-primary"
                disabled={
                  disabled || stale || incomplete || mismatch || !!data.problem || !choices.length
                }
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
              {round.state !== "revealed" ? (
                <>
                  <div className="vote-count" role="status">
                    <span>{round.state === "open" ? "Vote ouvert" : "Vote clôturé"}</span>
                    <b>{round.count}</b>bulletin{round.count > 1 ? "s" : ""} reçu
                    {round.count > 1 ? "s" : ""}
                    <small>
                      <EyeOff /> Résultats masqués
                    </small>
                  </div>
                  <div className="vote-actions">
                    {round.state === "open" ? (
                      <>
                        <button className="vote-secondary" onClick={() => show(true)}>
                          <QrCode />
                          QR code
                        </button>
                        <button
                          className="dot-primary"
                          disabled={disabled}
                          onClick={() => send("close")}
                        >
                          <Square />
                          Clôturer le vote
                        </button>
                      </>
                    ) : (
                      <button className="dot-primary" disabled={disabled} onClick={() => send("reveal")}>
                        <Eye />
                        Révéler les résultats
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <p>
                    {round.count} votant{round.count > 1 ? "s" : ""} · {round.count * round.points} point
                    {round.count * round.points > 1 ? "s" : ""} attribué
                    {round.count * round.points > 1 ? "s" : ""}
                  </p>
                  {!round.count ? (
                    <p>Aucun bulletin validé pendant ce tour.</p>
                  ) : (
                    results?.map(({ option, rank, score, tied }) => (
                      <div className="vote-result" key={option.group + "-" + option.idea}>
                        <b>
                          {rank}
                          {tied && <small>ex æquo</small>}
                        </b>
                        <div>
                          {option.parent && <span className="vote-parent">{option.parent}</span>}
                          {option.title}
                          <div className="vote-track">
                            <div style={{ width: (100 * score) / (results[0]?.score || 1) + "%" }} />
                          </div>
                        </div>
                        <strong>
                          {score} pt{score > 1 ? "s" : ""}
                        </strong>
                      </div>
                    ))
                  )}
                  <div className="vote-actions">
                    <button
                      className="vote-secondary"
                      onClick={() => {
                        setup(true);
                        setBasis(undefined);
                        select("");
                        exclude([]);
                        chooseIdeas({});
                      }}
                    >
                      <RotateCcw />
                      Nouveau tour
                    </button>
                  </div>
                </>
              )}
            </>
          )
        )}
        {(error || failure) && <p role="alert">{error || failure}</p>}
      </div>
      {live && invite && <Invitation id={id} close={() => show(false)} />}
    </>
  );
}
