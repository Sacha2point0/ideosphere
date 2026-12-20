import { useState, useMemo, useEffect } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  List,
  Magnet,
  Quote,
  RefreshCw,
  SquareSplitHorizontal,
} from "lucide-react";
import { providers, type Bootstrap, type Route } from "../../../packages/contracts";
import type { HostSession, Pop } from "../../../packages/contracts/collect";
import { vocabulary, type Proximity } from "../../../packages/contracts/proximity";
import { api } from "../api";
import type { Move } from "../../../packages/contracts/groups";
import { Dialog, message, read, remember } from "./shared";
import "./proximity.css";

type View = Proximity & {
  generation: number;
  versions: Record<string, number>;
  positions: Record<string, NonNullable<Pop["position"]>>;
  previous?: { version: number; positions: View["positions"] }[];
  method: string;
  context: number;
};
type Choice = { route: Route; revision: number; profileRevision: number; count: number };

// A change detector only. The local view does not retain the title or question.
function contextId(text: string) {
  let value = 0;
  for (const char of text) value = (Math.imul(value, 31) + char.codePointAt(0)!) | 0;
  return value;
}

export function useProximities(
  id: string,
  session: HostSession | undefined,
  active: (Pop & { ordinal: number })[],
  report: (error: string) => void,
) {
  const key = "collect.proximity.v1." + id;
  const [view, setView] = useState<View | null>(() => {
    const saved = read<View | null>(key, null);
    return saved &&
      Array.isArray(saved.areas) &&
      saved.areas.every(Array.isArray) &&
      saved.versions &&
      saved.positions &&
      saved.neighbors &&
      Object.values(saved.neighbors).every(Array.isArray) &&
      typeof saved.method === "string"
      ? saved
      : null;
  });
  const [choice, choose] = useState<Choice>();
  const [pending, busy] = useState(false);
  const [focus, inspect] = useState<string>();
  const context = session ? [session.question, session.title].join("\n") : "";
  useEffect(() => {
    remember(key, view);
  }, [key, view]);
  const projection = useMemo(() => {
    if (!view) return;
    const sameContext = view.context === contextId(context);
    const valid = new Set(
      active.filter((p) => sameContext && view.versions[p.id] === p.version).map((p) => p.id),
    );
    const areas = view.areas
      .map((line) => line.filter((i) => valid.has(i)))
      .filter((line) => line.length);
    const neighbors = Object.fromEntries(
      active.map((p) => [
        p.id,
        valid.has(p.id) ? (view.neighbors[p.id] ?? []).filter((i) => valid.has(i)) : [],
      ]),
    );
    const stale = valid.size !== active.length || valid.size !== Object.keys(view.versions).length;
    const pops = active.map((p) => ({ ...p, position: view.positions[p.id] }));
    return { areas, neighbors, stale, pops, method: view.method, generation: view.generation };
  }, [active, context, view]);
  function save(graph: Proximity, method: string) {
    setView({
      ...graph,
      method,
      context: contextId(context),
      positions: {},
      generation: Date.now(),
      versions: Object.fromEntries(active.map((p) => [p.id, p.version])),
    });
    if (!Object.values(graph.neighbors).some((row) => row.length))
      report("Aucune proximité nette. Vous pouvez sélectionner deux idées pour les comparer.");
  }
  function local() {
    choose(undefined);
    save(vocabulary(active, context), "Vocabulaire local");
  }
  async function start() {
    if (!session || pending || active.length < 2) return;
    report("");
    busy(true);
    try {
      const data = await api<Bootstrap>("settings");
      const profile = data.profiles.find((p) => p.id === session.profileId);
      if (!profile) throw new Error("Profil de l’atelier introuvable.");
      const route = profile.ai.routes.embed_pops;
      if (!route) local();
      else
        choose({
          route,
          profileRevision: profile.revision,
          revision: session.revision,
          count: active.length,
        });
    } catch (error) {
      report(message(error));
    } finally {
      busy(false);
    }
  }
  async function model() {
    if (!session || !choice || pending) return;
    const { revision, profileRevision, route } = choice;
    choose(undefined);
    if (session.revision !== revision) {
      report("L’atelier a changé. Relancez le rapprochement.");
      return;
    }
    busy(true);
    try {
      const graph = await api<Proximity>("workshops/" + id + "/proximity", "POST", {
        revision,
        profileRevision,
        confirmRemote: !providers[route.provider].local,
      });
      save(graph, providers[route.provider].label);
    } catch (error) {
      report(message(error));
    } finally {
      busy(false);
    }
  }
  const version = session?.board?.version ?? 0;
  const canUndo = view?.previous?.at(-1)?.version === version;
  function move(moves: Move[]) {
    setView((prev) => {
      if (!prev) return prev;
      const positions = { ...prev.positions };
      for (const { id, x, y } of moves) positions[id] = { x, y };
      const previous = [...(prev.previous ?? []), { version, positions: prev.positions }].slice(-30);
      return { ...prev, positions, previous };
    });
  }
  function undoMove() {
    setView((prev) => {
      const last = prev?.previous?.at(-1);
      return prev && last && last.version === version
        ? { ...prev, positions: last.positions, previous: prev.previous!.slice(0, -1) }
        : prev;
    });
  }
  const peers = focus && projection ? projection.neighbors[focus]?.slice(0, 3) : undefined;
  const find = (id: string) => active.find((p) => p.id === id);
  const hint = peers?.length
    ? "Proches de " + find(focus!)?.keyword + " · " + peers.map((id) => find(id)?.keyword).join(" · ")
    : undefined;
  const refreshLabel = projection?.stale ? "Actualiser les proximités" : "Recalculer les proximités";
  const controls = (active.length >= 2 || projection) && (
    <div className="near-controls" aria-busy={pending}>
      {projection && (
        <>
          <span className="near-method" title={projection.method}>
            Proximités <small>{projection.method}</small>
          </span>
          <button
            className="host-icon near-refresh"
            onClick={start}
            disabled={pending || active.length < 2}
            aria-label={refreshLabel}
            title={refreshLabel + " · " + projection.method}
          >
            <RefreshCw />
            {(projection.stale || pending) && <span>{pending ? "Calcul…" : "Actualiser"}</span>}
          </button>
        </>
      )}
      <button
        className="live-btn near-toggle"
        onClick={projection ? () => setView(null) : start}
        disabled={pending}
      >
        {projection ? (
          <>
            <ArrowLeft />
            Retour au nuage
          </>
        ) : (
          <>
            <Magnet />
            {pending ? "Calcul en cours…" : "Rapprocher par le sens"}
          </>
        )}
      </button>
    </div>
  );
  const dialog = choice && (
    <Dialog title="Rapprocher par le sens" close={() => choose(undefined)}>
      <p>
        Le modèle <strong>{choice.route.model}</strong> de {providers[choice.route.provider].label}{" "}
        recevra les {choice.count} phrases actuelles, la question et le titre de l’atelier. Les champs
        auteur et source sont exclus.{" "}
        {!providers[choice.route.provider].local && "Cet envoi externe peut être facturé."}
      </p>
      <button className="primary" onClick={model}>
        {providers[choice.route.provider].local
          ? "Utiliser le modèle local"
          : "Envoyer à " + providers[choice.route.provider].label}
      </button>
      <button className="subtle near-local" onClick={local}>
        Comparer le vocabulaire sans IA
      </button>
    </Dialog>
  );
  return { projection, controls, dialog, move, inspect, hint, undoMove, canUndo };
}

function Reading({ pop }: { pop: Pop }) {
  const [source, flip] = useState(false);
  return (
    <article className="idea-reading">
      <h3>{pop.keyword}</h3>
      <p>{source ? pop.source : pop.text}</p>
      {source && (
        <small>
          {pop.author} ·{" "}
          {new Date(pop.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
        </small>
      )}
      <button className="subtle" aria-pressed={source} onClick={() => flip(!source)}>
        {source ? (
          <>
            <ArrowLeftRight />
            Retour
          </>
        ) : (
          <>
            <Quote />
            Source
          </>
        )}
      </button>
    </article>
  );
}

export function Nearby({
  seed,
  others,
  compare,
  close,
}: {
  seed: Pop;
  others: Pop[];
  compare: (ids: string[]) => void;
  close: () => void;
}) {
  const [checked, check] = useState<string[]>([]);
  const chosen = others.filter((p) => checked.includes(p.id));
  return (
    <Dialog title="Idées proches" close={close} wide>
      <Reading pop={seed} />
      {others.length ? (
        <>
          <p className="near-question">Quelles idées souhaitez-vous comparer à « {seed.keyword} » ?</p>
          {others.map((p) => (
            <label key={p.id} className="near-choice">
              <input
                type="checkbox"
                checked={checked.includes(p.id)}
                onChange={(e) =>
                  check(e.target.checked ? [...checked, p.id] : checked.filter((id) => id !== p.id))
                }
              />
              <span>
                <strong>{p.keyword}</strong>
                {p.text}
              </span>
            </label>
          ))}
          <button
            className="primary"
            disabled={!chosen.length}
            onClick={() => compare([seed.id, ...chosen.map((p) => p.id)])}
          >
            <SquareSplitHorizontal />
            Comparer
          </button>
        </>
      ) : (
        <p>
          Aucune suggestion pour ce pop. Vous pouvez sélectionner une autre idée sur le plateau pour les
          comparer.
        </p>
      )}
    </Dialog>
  );
}

export function Compare({
  pops,
  close,
  detail,
}: {
  pops: Pop[];
  close: () => void;
  detail: () => void;
}) {
  return (
    <Dialog title="Comparer les idées" close={close} wide>
      <div className="idea-comparison">
        {pops.map((p) => (
          <Reading key={p.id} pop={p} />
        ))}
      </div>
      <button className="subtle compare-detail" onClick={detail}>
        <List />
        Afficher en détail sur le plateau
      </button>
    </Dialog>
  );
}
