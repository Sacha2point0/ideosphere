import { WeatherHost } from "./weather";
import { games } from "../../../packages/contracts/agenda";
import { WorkshopTools, ToolMenu, GestureIndicator } from "./shortcuts";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Ellipsis,
  List,
  Maximize,
  Minimize,
  QrCode,
  Smartphone,
  UsersRound,
} from "lucide-react";
import { type AgendaState, summary, type Activity } from "../../../packages/contracts/agenda";
import { TimerControls } from "./controls";
import { adjustTimer, type Timer, type HostSession } from "../../../packages/contracts/collect";
import { api } from "../api";
import { createPortal } from "react-dom";
import { Atom, variables } from "../preview";
import { message, useSession, Waiting } from "./shared";
import { SheetHost } from "./sheets";
import { Vote, Invitation } from "./vote";
import { Projection } from "./projection";
import "./navigation.css";

// Use layout coordinates so that magnification never feeds back into the next
// pointer measurement. Keep the extra width inside the rail's two gutters.
function useDock(ref: React.RefObject<HTMLDivElement | null>, index: number, items: Activity[]) {
  const cursor = useRef<number | null>(null);
  useLayoutEffect(() => {
    const rail = ref.current!;
    const tabs = Array.from(rail.querySelectorAll("button"));
    const pill = rail.querySelector("i")!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");

    let frame = 0;

    function draw() {
      frame = 0;
      if (cursor.current === null || reduced.matches) return;
      const x = cursor.current - rail.getBoundingClientRect().left + rail.scrollLeft;
      const room = parseFloat(getComputedStyle(rail).paddingLeft);
      const widths = tabs.map((tab) => tab.offsetWidth);
      const growth = tabs.map((tab, i) => {
        const width = widths[i]!;
        const distance = Math.abs(x - tab.offsetLeft - width / 2);
        const t = Math.min(1, distance / (width / 2 + 195));
        return (width * 0.18 * (1 + Math.cos(Math.PI * t))) / 2;
      });
      const total = growth.reduce((sum, amount) => sum + amount, 0);
      const factor = Math.min(1, (2 * room) / (total || 1));
      let shift = (-total * factor) / 2;
      tabs.forEach((tab, i) => {
        const extra = growth[i]! * factor;
        const scale = extra / widths[i]!;
        for (const el of i === index ? [tab, pill] : [tab]) {
          el.style.setProperty("--dock-x", shift + extra / 2 + "px");
          el.style.setProperty("--dock-y", -20 * scale + "px");
          el.style.setProperty("--dock-scale", String(1 + scale));
        }
        shift += extra;
      });
    }
    function track(event: PointerEvent) {
      if (event.pointerType !== "mouse" || reduced.matches) return;
      cursor.current = event.clientX;
      if (!frame) frame = requestAnimationFrame(draw);
    }
    function clear() {
      cursor.current = null;
      reset();
    }
    function reset() {
      cancelAnimationFrame(frame);
      frame = 0;
      for (const el of [...tabs, pill]) {
        for (const property of ["--dock-x", "--dock-y", "--dock-scale"]) el.style.removeProperty(property);
      }
    }
    draw();
    rail.addEventListener("pointermove", track);
    rail.addEventListener("pointerleave", clear);
    rail.addEventListener("scroll", clear);
    window.addEventListener("blur", clear);
    reduced.addEventListener("change", clear);
    return () => {
      reset();
      rail.removeEventListener("pointermove", track);
      rail.removeEventListener("pointerleave", clear);
      rail.removeEventListener("scroll", clear);
      window.removeEventListener("blur", clear);
      reduced.removeEventListener("change", clear);
    };
  }, [ref, index, items]);
}

function Rail({
  items,
  index,
  live,
  move,
}: {
  items: Activity[];
  index: number;
  live?: string;
  move: (item: Activity) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useDock(ref, index, items);
  const [edges, set] = useState([false, false]);
  function scroll() {
    const el = ref.current!;
    set([el.scrollLeft > 2, el.scrollLeft + el.clientWidth < el.scrollWidth - 2]);
  }
  useLayoutEffect(() => {
    const el = ref.current!,
      tab = el.querySelector<HTMLElement>('[aria-current="step"]');
    if (!tab) return;
    function align() {
      if (!tab) return;
      el.style.setProperty("--pos", tab.offsetLeft + "px");
      el.style.setProperty("--size", tab.offsetWidth + "px");
      if (
        tab.offsetLeft < el.scrollLeft + 28 ||
        tab.offsetLeft + tab.offsetWidth > el.scrollLeft + el.clientWidth - 28
      )
        el.scrollTo({
          left: tab.offsetLeft + (tab.offsetWidth - el.clientWidth) / 2,
          behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
        });
      scroll();
    }
    align();
    const ro = new ResizeObserver(align);
    ro.observe(el);
    for (const child of el.children) ro.observe(child);
    return () => ro.disconnect();
  }, [items, index, live]);
  return (
    <nav className="workshop-nav" aria-label="Séquences de l’atelier">
      {edges[0] && (
        <button
          className="rail-scroll prev"
          aria-label="Voir les séquences précédentes"
          onClick={() => ref.current?.scrollBy({ left: -260 })}
        >
          <ChevronLeft />
        </button>
      )}
      <div
        className="sequence-rail"
        ref={ref}
        onScroll={scroll}
        onKeyDown={(e) => {
          if (e.defaultPrevented || e.shiftKey) return;
          const to = (
            {
              ArrowLeft: index - 1,
              ArrowRight: index + 1,
              Home: 0,
              End: items.length - 1,
            } as Record<string, number>
          )[e.key];
          if (to === undefined || !items[to]) return;
          e.preventDefault();
          move(items[to]);
          ref.current?.querySelectorAll("button")[to]?.focus({ preventScroll: true });
        }}
      >
        <i aria-hidden="true" />
        {items.map((item, i) => (
          <button
            key={item.id}
            tabIndex={i === Math.max(0, index) ? 0 : -1}
            aria-current={i === index ? "step" : undefined}
            onClick={() => move(item)}
            title={
              item.title +
              " · " +
              summary(item) +
              " · " +
              item.minutes +
              " min" +
              (live === item.id ? " · En direct sur les téléphones" : "")
            }
          >
            {i > 0 && <ChevronRight aria-hidden="true" />}
            <small>{String(i + 1).padStart(2, "0")}</small>
            <span>{item.title}</span>
            {live === item.id && <b role="img" aria-label="En direct sur les téléphones" />}
          </button>
        ))}
      </div>
      {edges[1] && (
        <button
          className="rail-scroll next"
          aria-label="Voir les séquences suivantes"
          onClick={() => ref.current?.scrollBy({ left: 260 })}
        >
          <ChevronRight />
        </button>
      )}
    </nav>
  );
}

function Access({ id, live }: { id: string; live: boolean }) {
  const { session, reload } = useSession<HostSession>("workshops/" + id, "host:" + id);
  return <AccessButtons id={id} session={session} live={live} reload={reload} />;
}
function AccessButtons({
  id,
  session,
  live,
  reload,
}: {
  id: string;
  session?: HostSession;
  live: boolean;
  reload: () => void;
}) {
  const [invite, show] = useState(false);
  return (
    <>
      <span className="people" title="Participants connectés à l’atelier">
        <UsersRound />
        {session?.participants ?? "…"}
      </span>
      <button
        className="live-btn workshop-qr"
        disabled={!live && !session?.sharing}
        title={
          live || session?.sharing
            ? "Inviter les participants"
            : "Lancez une activité pour activer le QR code"
        }
        onClick={() => show(true)}
      >
        <QrCode />
        <span>QR code</span>
      </button>
      {invite && (
        <Invitation
          id={id}
          close={() => {
            show(false);
            reload();
          }}
        />
      )}
    </>
  );
}

export function Player() {
  const query = new URLSearchParams(location.search);
  const initial = query.get("atelier");
  const [id, root] = useState(query.get("jouer"));
  const [activity, pick] = useState(query.get("sequence"));
  const [timers, setTimers] = useState<Map<string, Timer>>(() => new Map());
  const [agenda, set] = useState<AgendaState>();
  const [error, warn] = useState("");
  const [busy, wait] = useState(false);
  const [menu, slot] = useState<HTMLDivElement | null>(null);
  const [access, place] = useState<HTMLDivElement | null>(null);
  const more = useRef<HTMLDetailsElement>(null);
  const [full, expand] = useState(!!document.fullscreenElement);
  useEffect(() => {
    const update = () => expand(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", update);
    return () => document.removeEventListener("fullscreenchange", update);
  }, []);
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const n = ++request.current;
    try {
      const key = id;
      if (!key && initial) {
        const s = await api<HostSession>("workshops/" + initial);
        if (n !== request.current) return;
        pick(s.activityId ?? initial);
        root(s.agendaId ?? initial);
        return;
      }
      if (!key) throw Error("Atelier introuvable.");
      const data = await api<AgendaState>("workshops/" + key + "/agenda");
      if (n === request.current) {
        set(data);
        warn("");
      }
    } catch (e) {
      if (n === request.current) warn(message(e));
    }
  }, [id, initial]);
  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      request.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  useEffect(() => {
    function close(e: Event) {
      if (more.current && !more.current.contains(e.target as Node)) more.current.open = false;
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && more.current?.open) {
        more.current.open = false;
        more.current.querySelector("summary")?.focus();
      }
    }
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  if (!agenda || !id) return <Waiting error={error} retry={refresh} />;
  const items = agenda.plan.items,
    index = items.findIndex((a) => a.id === activity),
    current = items[index];
  const open = agenda.sessions.find((s) => s.status === "open");
  const live = agenda.voting ?? agenda.weather ?? agenda.sheet ?? open?.activity;
  const session = agenda.sessions.find((s) => s.activity === current?.id);
  const sharedSession = current?.kind === "collect" && session?.id === (open?.id ?? id);
  const plan = "/deroule.html?id=" + id + "&activity=" + encodeURIComponent(activity ?? "");
  function move(item: Activity) {
    if (item.id === activity || busy) return;
    pick(item.id);
    warn("");
    history.replaceState(null, "", "/?jouer=" + id + "&sequence=" + encodeURIComponent(item.id));
  }
  async function launch() {
    if (!current || busy || !agenda) return;
    if (agenda.voting) {
      warn("Clôturez le vote avant de diffuser cette collecte.");
      return;
    }
    wait(true);
    warn("");
    try {
      await api("workshops/" + id + "/agenda/open", "POST", {
        activity: current.id,
        revision: agenda.revision,
        replace: open?.id,
      });
      await refresh();
    } catch (e) {
      warn(message(e));
    } finally {
      wait(false);
    }
  }
  const canOpen = current?.kind === "collect" && (current.text || current.audio !== "off");
  const action =
    canOpen && current.id !== live ? (
      <button
        title={
          agenda.voting
            ? "Clôturez le vote avant de diffuser une collecte."
            : open
              ? "Clôturer la collecte en cours et diffuser « " + current.title + " »"
              : undefined
        }
        className="live-btn solid broadcast"
        disabled={busy || !!agenda.voting}
        onClick={launch}
      >
        <Smartphone />
        {agenda.voting
          ? "Vote en cours"
          : busy
            ? "Ouverture…"
            : open
              ? "Clôturer et diffuser"
              : "Diffuser sur les téléphones"}
      </button>
    ) : null;
  return (
    <WorkshopTools
      style={variables(agenda.colors)}
      move={(delta) => {
        const target = items[index + delta];
        if (target) move(target);
      }}
    >
      <header className="workshop-head">
        <a
          className="workshop-logo"
          href={plan}
          aria-label="Déroulé"
          title={agenda.plan.title + " · Modifier le déroulé"}
        >
          <Atom />
        </a>
        <Rail items={items} index={index} live={live} move={move} />
        <GestureIndicator />
        <div className="workshop-access" ref={place}>
          {!sharedSession && (
            <Access
              key={open?.id ?? id}
              id={open?.id ?? id}
              live={!!live || (current?.kind === "ice" && current.game === games[0])}
            />
          )}
        </div>
        <details ref={more} className="workshop-more">
          <summary title="Options de l’atelier" aria-label="Options de l’atelier">
            <Ellipsis />
          </summary>
          <div
            className="menu-list"
            onClick={(e) => {
              if ((e.target as Element).closest("a,button")) more.current!.open = false;
            }}
          >
            <a href="/#ateliers">
              <ArrowLeft />
              Ateliers
            </a>
            <a href={plan}>
              <List />
              Modifier le déroulé
            </a>
            <ToolMenu />
            <div ref={slot} />
            {document.fullscreenEnabled && (
              <button
                onClick={() =>
                  void (
                    document.fullscreenElement
                      ? document.exitFullscreen()
                      : document.documentElement.requestFullscreen()
                  ).catch(() => warn("Plein écran indisponible."))
                }
              >
                {full ? <Minimize /> : <Maximize />}
                {full ? "Quitter le plein écran" : "Plein écran"}
              </button>
            )}
          </div>
        </details>
      </header>
      {error && (
        <button role="alert" className="sequence-error" onClick={() => warn("")}>
          {error} ×
        </button>
      )}
      {current?.kind === "collect" && session ? (
        <Projection
          key={session.id}
          id={session.id}
          menu={menu}
          access={(s, reload) =>
            sharedSession && access
              ? createPortal(<AccessButtons id={s.id} session={s} live={!!live} reload={reload} />, access)
              : null
          }
          refresh={refresh}
          broadcast={action}
        />
      ) : (
        <main className="sequence-screen" key={activity}>
          {current?.kind === "ice" && current.game === games[0] ? (
            <WeatherHost id={id} activity={current} agenda={agenda} refresh={refresh} />
          ) : current?.kind === "sheet" ? (
            <SheetHost id={id} activity={current} agenda={agenda} refresh={refresh} />
          ) : current?.kind === "vote" ? (
            <Vote id={id} activity={current} revision={agenda.revision} refresh={refresh} />
          ) : current ? (
            <>
              <div className="instruction-tools">
                <strong>{summary(current)}</strong>
                {current.timer && current.kind !== "collect" && (
                  <TimerControls
                    offset={0}
                    session={{
                      minutes: current.minutes,
                      status: "open",
                      timer: timers.get(current.id) ?? { remaining: current.minutes * 60000, until: null },
                    }}
                    command={async ({ action }) => {
                      const now = Date.now();
                      setTimers((prev) =>
                        new Map(prev).set(
                          current.id,
                          adjustTimer(
                            prev.get(current.id) ?? { remaining: current.minutes * 60000, until: null },
                            current.minutes,
                            action,
                            now,
                          ),
                        ),
                      );
                      return true;
                    }}
                  />
                )}
              </div>
              <section>
                <strong>{current.minutes} min</strong>
                <h1>{current.title}</h1>
                <p>{current.prompt}</p>
                {action ? (
                  <>
                    {open && (
                      <p>La diffusion clôturera « {items.find((a) => a.id === open.activity)?.title} ».</p>
                    )}
                    {action}
                  </>
                ) : (
                  <small>
                    Consigne projetée · Participation sur téléphone indisponible pour cette séquence
                  </small>
                )}
              </section>
            </>
          ) : (
            <p>
              Cette séquence n’existe plus. <a href={plan}>Revenir au déroulé</a>
            </p>
          )}
        </main>
      )}
    </WorkshopTools>
  );
}
