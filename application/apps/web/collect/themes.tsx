import { useState, useRef, useEffect, useLayoutEffect } from "react";
import {
  Archive,
  BookOpen,
  ChevronDown,
  History,
  Layers,
  List,
  Minus,
  Network,
  Pencil,
  Plus,
  Quote,
  RefreshCw,
  Scan,
  Sparkles,
} from "lucide-react";
import { variables } from "../preview";
import { type HostSession } from "../../../packages/contracts/collect";
import { displaySymbols } from "../../../packages/contracts/illustrations";
import { themeGroups, themeHistory, outdated, type ThemeVersion } from "../../../packages/contracts/themes";
import { api } from "../api";
import { HistoryButtons, historyKey, type Direction } from "./theme-history";
import { Connection, Dialog, message } from "./shared";
import { groupPaints, tileColor } from "./bento";
import { emblems } from "./emblems";
import { Generate, Editor, Past, Sources, type Topic } from "./theme-dialogs";
import { ThemeAssistant } from "./theme-assistant";
import { Deck } from "./theme-deck";
import "./themes.css";

type Modal =
  | { kind: "create" }
  | { kind: "history-error"; text: string }
  | { kind: "generate" | "history"; number?: number }
  | { kind: "edit" | "read" | "assistant"; topic: Topic }
  | {
      kind: "sources";
      version: ThemeVersion;
      bullet?: number;
      history?: { number?: number };
    };
type Props = {
  context: React.ReactNode;
  phases: React.ReactNode;
  session: HostSession;
  initialGroup?: number;
  back: () => void;
  reload: () => void;
  offline: boolean;
  animate: boolean;
};
type View = "Cartes" | "Classique" | "Carte mentale";
const views = [
  ["Cartes", Layers],
  ["Classique", List],
  ["Carte mentale", Network],
] as const;
function toggled(values: Set<number>, n: number) {
  const result = new Set(values);
  if (result.has(n)) result.delete(n);
  else result.add(n);
  return result;
}
export function Themes({ context, phases, session, initialGroup, back, reload, offline, animate }: Props) {
  const groups = themeGroups(session.board.groups, session.themes);
  const documents = session.themes ?? {};
  const byId = new Map(session.pops.filter((p) => !p.deleted).map((p) => [p.id, p]));
  const [view, setView] = useState<View>("Cartes");
  const [order, reorder] = useState<number[]>([]);
  const [active, focus] = useState(
    initialGroup && documents[initialGroup]?.length ? initialGroup : undefined,
  );
  const [modal, open] = useState<Modal | undefined>(
    initialGroup && !documents[initialGroup]?.length
      ? { kind: "generate", number: initialGroup }
      : undefined,
  );
  const [faces, turn] = useState(new Set<number>());
  const [folded, fold] = useState(new Set<number>());
  const [zoom, scale] = useState(1);
  const [reveal, setReveal] = useState<number>();
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapWidth, measure] = useState(1000);
  const mapDrag = useRef<{
    x: number;
    y: number;
    left: number;
    top: number;
  } | null>(null);
  const drawings = displaySymbols(groups, documents);
  const topics = groups.flatMap((g) => {
    const t = documents[g.number]?.at(-1);
    return t
      ? [
          {
            ...t,
            displaySymbol: drawings.get(g.number) ?? t.symbol,
            stale: outdated(t, g, byId),
          },
        ]
      : [];
  });
  const rank = new Map(order.map((n, i) => [n, i]));
  const ordered = [...topics].sort(
    (a, b) => (rank.get(a.group) ?? Infinity) - (rank.get(b.group) ?? Infinity),
  );
  const onDeck = view === "Cartes" && ordered.some((t) => t.group === active);
  const archives = Object.keys(documents).filter((k) => !groups.some((g) => g.number === Number(k)));
  const missing = groups.length - topics.length;
  const close = () => open(undefined);
  const sources = (t: ThemeVersion, bullet?: number) => open({ kind: "sources", version: t, bullet });
  const generate = (number?: number) => open({ kind: "generate", number });
  const [pending, setPending] = useState<{ group: number; version: number }>();
  const waiting = pending && documents[pending.group]?.at(-1)?.version === pending.version;
  const sending = useRef(false);
  async function step(t: Topic, direction: Direction) {
    if (
      sending.current ||
      waiting ||
      offline ||
      modal ||
      !themeHistory(documents[t.group] ?? [])[direction]
    )
      return;
    sending.current = true;
    setPending({ group: t.group, version: t.version });
    try {
      await api("workshops/" + session.id + "/themes", "POST", {
        method: direction,
        group: t.group,
        version: t.version,
      });
    } catch (error) {
      setPending(undefined);
      open({ kind: "history-error", text: message(error) });
    } finally {
      sending.current = false;
      reload();
    }
  }
  useEffect(() => {
    if (!onDeck || modal) return;
    const topic = ordered.find((t) => t.group === active);
    function key(e: KeyboardEvent) {
      const action = historyKey(e);
      if (
        !action ||
        !topic ||
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return;
      e.preventDefault();
      if (!e.repeat) void step(topic, action);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  const tools = (t: Topic, read = false) => {
    const history = themeHistory(documents[t.group] ?? []);
    return (
      <div className="theme-actions">
        {t.stale && (
          <button className="theme-stale" onClick={() => generate(t.group)}>
            <RefreshCw />À actualiser
          </button>
        )}
        {read && (!t.manual || t.prose) && (
          <button
            aria-label={"Version rédigée · " + t.title}
            title="Version rédigée"
            onClick={() => open({ kind: "read", topic: t })}
          >
            <BookOpen />
          </button>
        )}
        {!t.manual && (
          <button aria-label={"Sources · " + t.title} title="Sources" onClick={() => sources(t)}>
            <Quote />
            {!read && <span>Sources</span>}
          </button>
        )}
        <button
          aria-label={"Modifier · " + t.title}
          title="Modifier"
          onClick={() => open({ kind: "edit", topic: t })}
        >
          <Pencil />
          {!read && <span>Modifier</span>}
        </button>
        <HistoryButtons
          topic={t.title}
          undo={!waiting && !offline && !!history.undo}
          redo={!waiting && !offline && !!history.redo}
          move={(direction) => void step(t, direction)}
        />
        <button
          aria-label={"Historique · " + t.title}
          title="Historique"
          onClick={() => open({ kind: "history", number: t.group })}
        >
          <History />
        </button>
        {!t.stale && !t.manual && (
          <button
            aria-label={"Actualiser · " + t.title}
            title="Actualiser la synthèse"
            onClick={() => generate(t.group)}
          >
            <RefreshCw />
          </button>
        )}
      </div>
    );
  };
  const swap = (from: number, to: number) => {
    const next = ordered.map((t) => t.group);
    const i = next.indexOf(from),
      j = next.indexOf(to);
    if (i < 0 || j < 0) return;
    next[i] = to;
    next[j] = from;
    reorder(next);
  };
  const center = () => {
    const el = mapRef.current;
    if (el) {
      el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
      el.scrollTop = el.querySelector(".narrow") ? 0 : (el.scrollHeight - el.clientHeight) / 2;
    }
  };
  useLayoutEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => measure(el.clientWidth));
    ro.observe(el);
    measure(el.clientWidth);
    return () => ro.disconnect();
  }, [view, !!topics.length]);
  useLayoutEffect(() => {
    center();
  }, [zoom, mapWidth, view, !!topics.length]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !modal && !onDeck && !document.querySelector("dialog[open]")) back();
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [modal, onDeck, back]);
  useLayoutEffect(() => {
    if (!reveal || !documents[reveal]) return;
    document
      .querySelector(`[data-theme-number="${reveal}"]`)
      ?.scrollIntoView({ block: "nearest", inline: "nearest" });
    setReveal(undefined);
  }, [reveal, documents]);
  const node = (t: Topic, tree = false) => (
    <article
      key={t.group}
      data-theme-number={t.group}
      className={tree ? "branch" : "classic-row"}
      style={tileColor(t.group)}
    >
      <div className="topic-head">
        <button
          className="topic-title"
          aria-expanded={!folded.has(t.group)}
          onClick={() => fold(toggled(folded, t.group))}
        >
          <span className="theme-mini">{emblems[t.displaySymbol]}</span>
          <span>{t.title}</span>
          <ChevronDown />
        </button>
        {tools(t, true)}
      </div>
      {!folded.has(t.group) && (
        <ul>
          {t.bullets.map((b, i) => (
            <li key={i}>
              <button onClick={() => (t.manual ? open({ kind: "edit", topic: t }) : sources(t, i))}>
                {b.text}
              </button>
            </li>
          ))}
        </ul>
      )}
    </article>
  );
  const root = session.question || session.title;
  const narrow = mapWidth < 820 || topics.length < 2;
  return (
    <main
      className="collect-host live-theme themes-view"
      data-animate={animate}
      style={{ ...variables(session.theme), ...groupPaints(session.theme) }}
    >
      {context}
      <div className="theme-toolbar host-footer">
        {phases}
        {!!groups.length && (
          <button
            className="live-btn manual-add"
            title="Ajouter un thème"
            aria-label="Ajouter un thème"
            disabled={offline}
            onClick={() => open({ kind: "create" })}
          >
            <Plus />
            <span>Ajouter un thème</span>
          </button>
        )}
        {archives.length > 0 && (
          <button
            className="host-icon"
            title="Thèmes archivés"
            aria-label="Thèmes archivés"
            onClick={() => open({ kind: "history" })}
          >
            <Archive />
          </button>
        )}
        {topics.length > 0 && session.board.groups.length > 0 && (
          <button className="live-btn solid" onClick={() => generate()}>
            <Sparkles />
            Synthétiser{missing > 0 ? " · " + missing : ""}
          </button>
        )}
        {topics.length > 0 && (
          <nav aria-label="Vues des thèmes">
            {views.map(([name, Icon]) => (
              <button key={name} aria-pressed={name === view} onClick={() => setView(name)}>
                <Icon />
                {name}
              </button>
            ))}
          </nav>
        )}
        {view === "Carte mentale" && !!topics.length && (
          <div className="map-zoom">
            <button
              className="host-icon"
              aria-label="Réduire"
              disabled={zoom <= 0.6}
              onClick={() => scale(Math.max(0.6, zoom - 0.2))}
            >
              <Minus />
            </button>
            <button
              className="host-icon"
              aria-label="Recentrer"
              onClick={() => {
                scale(1);
                center();
              }}
            >
              <Scan />
            </button>
            <button
              className="host-icon"
              aria-label="Agrandir"
              disabled={zoom >= 1.8}
              onClick={() => scale(Math.min(1.8, zoom + 0.2))}
            >
              <Plus />
            </button>
          </div>
        )}
      </div>
      <Connection offline={offline} />
      {!topics.length ? (
        <div className="theme-empty">
          <div className="theme-sample" aria-hidden="true">
            {[1, 2, 3].map((n, i) => (
              <span key={n} style={tileColor(n)}>
                {emblems[[1, 0, 6][i]!]}
              </span>
            ))}
          </div>
          <h2>
            {groups.length
              ? groups.length + (groups.length === 1 ? " groupe à synthétiser" : " groupes à synthétiser")
              : "Votre premier thème"}
          </h2>
          <p>
            {groups.length
              ? "Chaque groupe peut devenir une carte avec ses idées clés, sa synthèse et ses sources."
              : "Ajoutez un thème à la main ou regroupez des pops pour les synthétiser."}
          </p>
          <button
            disabled={offline}
            className="live-btn solid"
            onClick={() => (groups.length ? generate() : open({ kind: "create" }))}
          >
            {groups.length ? (
              <>
                <Sparkles />
                Synthétiser
              </>
            ) : (
              "Ajouter un thème"
            )}
          </button>
        </div>
      ) : view === "Cartes" ? (
        <Deck
          topics={ordered}
          assist={(topic) => open({ kind: topic.manual ? "edit" : "assistant", topic })}
          active={active}
          focus={focus}
          swap={swap}
          faces={faces}
          flip={(n) => turn(toggled(faces, n))}
          sources={(t, i) => (t.manual ? open({ kind: "edit", topic: t }) : sources(t, i))}
          tools={tools}
          blocked={!!modal}
        />
      ) : view === "Classique" ? (
        <div className="theme-list">
          <section>{topics.map((t) => node(t))}</section>
        </div>
      ) : (
        <div
          className="mind-scroll"
          ref={mapRef}
          onPointerDown={(e) => {
            if (e.button !== 0 || (e.target as Element).closest("button")) return;
            mapDrag.current = {
              x: e.clientX,
              y: e.clientY,
              left: e.currentTarget.scrollLeft,
              top: e.currentTarget.scrollTop,
            };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const drag = mapDrag.current;
            if (drag) {
              e.currentTarget.scrollLeft = drag.left + drag.x - e.clientX;
              e.currentTarget.scrollTop = drag.top + drag.y - e.clientY;
            }
          }}
          onPointerUp={() => (mapDrag.current = null)}
          onPointerCancel={() => (mapDrag.current = null)}
        >
          <div
            className={"mind-tree" + (narrow ? " narrow" : "")}
            style={{
              zoom,
              width: narrow ? Math.max(284, mapWidth - 24) : Math.max(1000, mapWidth - 24),
            }}
          >
            <h2>{root}</h2>
            {(narrow ? [topics] : [topics.filter((_, i) => !(i % 2)), topics.filter((_, i) => i % 2)]).map(
              (branch, i) => (
                <section key={i}>{branch.map((t) => node(t, true))}</section>
              ),
            )}
          </div>
        </div>
      )}
      {!!topics.length && !onDeck && (
        <div className="theme-bottom">
          <span>{topics.reduce((s, t) => s + t.sources.length, 0)} pops sources</span>
          {view === "Cartes" ? (
            <span>Ouvrir une carte pour la lire · Glisser pour échanger deux cartes</span>
          ) : (
            <button
              className="live-btn"
              onClick={() => fold(folded.size ? new Set() : new Set(topics.map((t) => t.group)))}
            >
              {folded.size ? "Tout déplier" : "Tout replier"}
            </button>
          )}
        </div>
      )}
      {modal?.kind === "history-error" && (
        <Dialog title="Modification impossible" close={close}>
          <p role="alert">{modal.text}</p>
        </Dialog>
      )}
      {modal?.kind === "assistant" && (
        <ThemeAssistant
          session={session}
          topic={modal.topic}
          close={close}
          reload={() => {
            focus(modal.topic.group);
            reload();
          }}
        />
      )}
      {modal?.kind === "generate" && (
        <Generate
          session={session}
          only={modal.number}
          reload={reload}
          close={close}
          created={(ids) => {
            close();
            reload();
            setView("Cartes");
            focus(ids.length === 1 ? ids[0] : undefined);
            turn(new Set());
          }}
        />
      )}
      {modal?.kind === "create" && (
        <Editor
          session={session}
          close={close}
          reload={reload}
          created={(n) => {
            if (view === "Cartes") focus(n);
            else setReveal(n);
          }}
        />
      )}
      {modal?.kind === "edit" && (
        <Editor session={session} topic={modal.topic} close={close} reload={reload} />
      )}
      {modal?.kind === "sources" && (
        <Sources
          session={session}
          version={modal.version}
          bullet={modal.bullet}
          close={() => (modal.history ? open({ kind: "history", ...modal.history }) : close())}
        />
      )}
      {modal?.kind === "history" && (
        <Past
          reload={reload}
          session={session}
          number={modal.number}
          close={close}
          sources={(version) =>
            open({
              kind: "sources",
              version,
              history: { number: modal.number },
            })
          }
        />
      )}
      {modal?.kind === "read" && (
        <Dialog title="Version rédigée" wide close={close}>
          <div className="theme-text">
            <h3>{modal.topic.title}</h3>
            <p>{modal.topic.prose}</p>
            {!modal.topic.manual && (
              <button className="subtle" onClick={() => sources(modal.topic)}>
                <Quote />
                Sources
              </button>
            )}
          </div>
        </Dialog>
      )}
    </main>
  );
}
