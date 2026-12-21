import { useState, useEffect, useRef } from "react";
import { ArrowDown, ArrowUp, Check, Plus, Quote, Trash2, ArrowLeft, Sparkles } from "lucide-react";
import { type HostSession } from "../../../packages/contracts/collect";
import {
  type ThemeVersion,
  type Content,
  type ThemeRequest,
  symbols,
  outdated,
} from "../../../packages/contracts/themes";
import { groupName } from "../../../packages/contracts/groups";
import { providers, type Bootstrap, type Profile } from "../../../packages/contracts";
import { Dialog, message } from "./shared";
import { api } from "../api";
import { emblems } from "./emblems";
import { tileColor } from "./bento";

export type Topic = ThemeVersion & { stale: boolean };
type Common = { session: HostSession; close: () => void };
const save = (session: HostSession, request: ThemeRequest) =>
  api<ThemeVersion>("workshops/" + session.id + "/themes", "POST", request);
const when = (time: number) =>
  new Date(time).toLocaleString("fr-FR", {
    day: "2-digit",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
const origin = (t: ThemeVersion) =>
  t.method === "draft" ? "Brouillon sans IA" : t.method === "model" ? t.model : "Correction manuelle";
export function Generate({
  session,
  only,
  close,
  created,
  reload,
}: Common & { only?: number; created: (ids: number[]) => void; reload: () => void }) {
  const [base] = useState(session);
  const byId = new Map(base.pops.map((p) => [p.id, p]));
  const groups = base.board.groups.filter((g) => !only || g.number === only);
  const [selected, select] = useState(
    () => new Set(groups.filter((g) => only || !base.themes?.[g.number]?.length).map((g) => g.number)),
  );
  const [profile, setProfile] = useState<Profile>();
  const [error, setError] = useState("");
  const [busy, progress] = useState("");
  const completed = useRef<number[]>([]);
  const [finished, finish] = useState(false);
  const stop = useRef(false);
  useEffect(() => {
    let active = true;
    api<Bootstrap>("settings")
      .then(({ profiles }) => {
        if (active) setProfile(profiles.find((p) => p.id === base.profileId));
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
      stop.current = true;
    };
  }, [base]);
  const route = profile?.ai.routes.summarize_group;
  const provider = route && providers[route.provider];
  const art = profile?.ai.routes.choose_illustration;
  const artist = art && providers[art.provider];
  const local = provider?.local && artist?.local;
  const chosen = groups.filter((g) => selected.has(g.number));
  const remaining = groups.filter((g) => !completed.current.includes(g.number));
  const allChosen = remaining.length === selected.size;
  const leave = () => {
    if (busy) {
      stop.current = true;
      finish(true);
    } else if (completed.current.length) created(completed.current);
    else close();
  };
  async function run() {
    if (busy || !chosen.length || !profile || !route || !art) return;
    stop.current = false;
    finish(false);
    setError("");
    try {
      for (const [i, g] of chosen.entries()) {
        if (stop.current) break;
        progress(groupName(g.number) + " · " + (i + 1) + " sur " + chosen.length);
        const common = {
          group: g.number,
          version: base.themes?.[g.number]?.at(-1)?.version ?? 0,
          members: Object.fromEntries(g.ids.map((id) => [id, byId.get(id)!.version])),
          title: base.title,
          question: base.question,
        };
        await save(base, {
          ...common,
          method: "model",
          profileRevision: profile.revision,
          confirmRemote: !local,
        });
        completed.current.push(g.number);
        select((prev) => {
          const next = new Set(prev);
          next.delete(g.number);
          return next;
        });
        reload();
      }
      created(completed.current);
    } catch (e) {
      setError(message(e));
      reload();
    } finally {
      progress("");
      finish(false);
    }
  }
  return (
    <Dialog
      wide
      title={only && base.themes?.[only] ? "Actualiser la synthèse" : "Synthétiser"}
      close={leave}
    >
      <p>
        Choisissez les groupes à traiter. Chaque synthèse crée une nouvelle version. Les précédentes
        restent consultables.
      </p>
      {!only && (
        <button
          className="subtle select-summaries"
          disabled={!!busy}
          onClick={() => select(new Set(allChosen ? [] : remaining.map((g) => g.number)))}
        >
          {allChosen ? "Tout décocher" : "Tout cocher"}
        </button>
      )}
      <div className="summaries-choices">
        {groups.map((g) => {
          const latest = base.themes?.[g.number]?.at(-1);
          const done = completed.current.includes(g.number);
          return (
            <label key={g.number} style={tileColor(g.number)}>
              <input
                type="checkbox"
                disabled={done || !!busy}
                checked={selected.has(g.number)}
                onChange={() => {
                  const s = new Set(selected);
                  if (s.has(g.number)) s.delete(g.number);
                  else s.add(g.number);
                  select(s);
                }}
              />
              <span>
                <b>
                  {groupName(g.number)} · {g.ids.length} pops
                </b>
                {done
                  ? "Enregistré"
                  : latest
                    ? latest.title +
                      " · " +
                      (outdated(latest, g, byId) ? "À actualiser" : "Version " + latest.version)
                    : g.ids.map((id) => byId.get(id)?.keyword).join(" · ")}
              </span>
            </label>
          );
        })}
      </div>
      {busy ? (
        <>
          <p role="status">{finished ? "Fin du groupe en cours…" : "Synthèse en cours · " + busy}</p>
          <button className="subtle" disabled={finished} onClick={leave}>
            Arrêter après ce groupe
          </button>
        </>
      ) : (
        <>
          {error && <p role="alert">{error}</p>}
          {route && provider && art && artist ? (
            <>
              <p>
                <strong>{route.model}</strong> ({provider.label}) synthétise les phrases de chaque groupe
                avec le titre et la question de l’atelier. Les champs auteur et source sont exclus.{" "}
                {art.model === route.model && art.provider === route.provider
                  ? "Le même modèle"
                  : art.model + " (" + artist.label + ")"}{" "}
                choisit ensuite l’illustration à partir du titre et du texte de la synthèse.
                {!local && " Cet envoi externe peut être facturé."}
              </p>
              <button className="primary" disabled={!selected.size} onClick={run}>
                <Sparkles />
                {local ? "Synthétiser en local" : "Confirmer l’envoi et synthétiser"} · {selected.size}
              </button>
            </>
          ) : profile ? (
            <p role="alert">
              Choisissez les modèles de synthèse et d’illustration dans les réglages IA.
            </p>
          ) : (
            !error && <p role="status">Lecture des réglages…</p>
          )}
          {!!completed.current.length && (
            <button className="subtle completed-themes" onClick={leave}>
              Voir les thèmes enregistrés
            </button>
          )}
        </>
      )}
    </Dialog>
  );
}

export function Sources({
  session,
  version,
  bullet,
  close,
}: Common & { version: ThemeVersion; bullet?: number }) {
  const [original, show] = useState(new Set<string>());
  const point = bullet === undefined ? undefined : version.bullets[bullet];
  const sources = version.sources.filter((s) => !point || point.ids.includes(s.id));
  const byId = new Map(session.pops.map((p) => [p.id, p]));
  return (
    <Dialog title="Sources" wide close={close}>
      <p>
        {point?.text ?? version.title} · Version {version.version}
      </p>
      <div className="theme-sources">
        {sources.map((s) => {
          const pop = byId.get(s.id),
            flipped = original.has(s.id);
          return (
            <article key={s.id}>
              <strong>
                {pop?.keyword || "Pop"}{" "}
                {pop?.deleted ? " · Retiré" : pop?.text !== s.text ? " · Phrase de cette version" : ""}
              </strong>
              <p>{flipped ? (pop?.source ?? "Saisie originale indisponible") : s.text}</p>
              {flipped && (
                <small>
                  {pop?.author || "Auteur non renseigné"} {pop && " · " + when(pop.at)}
                </small>
              )}
              <button
                className="subtle"
                aria-pressed={flipped}
                onClick={() => {
                  const next = new Set(original);
                  if (flipped) next.delete(s.id);
                  else next.add(s.id);
                  show(next);
                }}
              >
                {flipped ? (
                  <>
                    <ArrowLeft />
                    Retour
                  </>
                ) : (
                  <>
                    <Quote />
                    Source originale
                  </>
                )}
              </button>
            </article>
          );
        })}
      </div>
    </Dialog>
  );
}

export function Past({
  session,
  number,
  close,
  sources,
}: Common & { number?: number; sources: (v: ThemeVersion) => void }) {
  const active = new Set(session.board.groups.map((g) => g.number));
  const histories = Object.values(session.themes ?? {}).filter((list) =>
    number ? list[0]?.group === number : !active.has(list[0]!.group),
  );
  return (
    <Dialog wide title={number ? "Historique du thème" : "Thèmes archivés"} close={close}>
      <div className="theme-past">
        {histories.map((list) =>
          [...list].reverse().map((v) => (
            <details key={v.group + "-" + v.version}>
              <summary>
                <span>
                  {groupName(v.group)} · Version {v.version} · {when(v.at)}
                </span>
                <strong>{v.title}</strong>
              </summary>
              <p>
                {origin(v)}
                {v.illustrationModel && (
                  <>
                    <br />
                    Illustration « {symbols[v.symbol]} » · {v.illustrationModel}
                  </>
                )}
              </p>
              <ul>
                {v.bullets.map((b, i) => (
                  <li key={i}>{b.text}</li>
                ))}
              </ul>
              <p>{v.prose}</p>
              <button className="subtle" onClick={() => sources(v)}>
                <Quote />
                Sources de cette version
              </button>
            </details>
          )),
        )}
      </div>
    </Dialog>
  );
}

export function Editor({
  session,
  topic,
  close,
  reload,
}: Common & { topic: Topic; reload: () => void }) {
  const [value, set] = useState<Content>({
    title: topic.title,
    bullets: topic.bullets,
    prose: topic.prose,
    symbol: topic.symbol,
  });
  const [busy, saving] = useState(false),
    [error, report] = useState("");
  const bullets = value.bullets;
  function move(i: number, d: number) {
    const next = bullets.slice();
    next.splice(i + d, 0, next.splice(i, 1)[0]!);
    set({ ...value, bullets: next });
  }
  function patch(i: number, update: Partial<Content["bullets"][number]>) {
    set({ ...value, bullets: bullets.map((b, j) => (i === j ? { ...b, ...update } : b)) });
  }
  const valid =
    value.title.trim() && value.prose.trim() && bullets.every((b) => b.text.trim() && b.ids.length);
  async function submit() {
    if (!valid || busy) return;
    saving(true);
    report("");
    try {
      await save(session, {
        method: "edit",
        group: topic.group,
        version: topic.version,
        content: value,
      });
      reload();
      close();
    } catch (e) {
      report(message(e));
    } finally {
      saving(false);
    }
  }
  return (
    <Dialog
      title="Modifier le thème"
      wide
      close={() => {
        if (!busy) close();
      }}
    >
      <div className="theme-edit" style={tileColor(topic.group)}>
        <label>
          Titre
          <input
            maxLength={120}
            value={value.title}
            onChange={(e) => set({ ...value, title: e.target.value })}
          />
        </label>
        <div className="theme-art-preview">
          <span className="theme-mini">{emblems[value.symbol]}</span>
          <span>
            Illustration « {symbols[value.symbol]} »<br />
            <small>L’IA la choisit à chaque nouvelle synthèse.</small>
          </span>
        </div>
        <strong>Idées clés</strong>
        {bullets.map((b, i) => (
          <div className="bullet-edit" key={i}>
            <textarea
              aria-label={"Idée clé " + (i + 1)}
              maxLength={3000}
              value={b.text}
              onChange={(e) => patch(i, { text: e.target.value })}
            />
            <div>
              <button aria-label={"Monter l’idée " + (i + 1)} disabled={!i} onClick={() => move(i, -1)}>
                <ArrowUp />
              </button>
              <button
                aria-label={"Descendre l’idée " + (i + 1)}
                disabled={i === bullets.length - 1}
                onClick={() => move(i, 1)}
              >
                <ArrowDown />
              </button>
              <button
                aria-label={"Retirer l’idée " + (i + 1)}
                disabled={bullets.length <= 1}
                onClick={() => set({ ...value, bullets: bullets.filter((_, k) => k !== i) })}
              >
                <Trash2 />
              </button>
            </div>
            <details open={!b.ids.length || undefined}>
              <summary>
                {b.ids.length
                  ? b.ids.length + " source" + (b.ids.length > 1 ? "s" : "")
                  : "Choisir au moins une source"}
              </summary>
              {topic.sources.map((s) => (
                <label key={s.id}>
                  <input
                    type="checkbox"
                    checked={b.ids.includes(s.id)}
                    onChange={(e) =>
                      patch(i, {
                        ids: e.target.checked ? [...b.ids, s.id] : b.ids.filter((x) => x !== s.id),
                      })
                    }
                  />
                  {s.text}
                </label>
              ))}
            </details>
          </div>
        ))}
        <button
          className="subtle"
          onClick={() => set({ ...value, bullets: [...bullets, { text: "", ids: [] }] })}
        >
          <Plus />
          Ajouter une idée clé
        </button>
        <label>
          Version rédigée
          <textarea
            rows={6}
            value={value.prose}
            onChange={(e) => set({ ...value, prose: e.target.value })}
          />
        </label>
        {topic.stale && (
          <p>
            Cette correction conserve les sources de la version actuelle. Pour intégrer les nouveaux
            pops, actualisez la synthèse.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <button className="primary" disabled={!valid || busy} onClick={submit}>
          <Check />
          Enregistrer
        </button>
      </div>
    </Dialog>
  );
}
