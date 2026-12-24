import { useZoom, shortcut } from "./shortcuts";
import {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  type ReactNode,
  type PointerEvent,
  type CSSProperties,
} from "react";
import {
  Pencil,
  Sparkles,
  ArrowUpRight,
  ArrowLeft,
  ArrowRight,
  FlipHorizontal,
  LayoutGrid,
} from "lucide-react";
import { type Topic } from "./theme-dialogs";
import { tileColor } from "./bento";
import { emblems } from "./emblems";

export const num = (n: number) => String(n).padStart(2, "0");
type Props = {
  topics: Topic[];
  active?: number;
  focus: (n?: number) => void;
  flip: (n: number) => void;
  faces: Set<number>;
  swap: (from: number, to: number) => void;
  sources: (t: Topic, i?: number) => void;
  assist: (t: Topic) => void;
  tools: (t: Topic) => ReactNode;
  blocked: boolean;
};
function Paper({
  t,
  back,
  reader,
  interactive,
  open,
  assist,
  flip,
  sources,
}: {
  t: Topic;
  back: boolean;
  reader: boolean;
  interactive: boolean;
  open: () => void;
  assist: Props["assist"];
  flip: () => void;
  sources: Props["sources"];
}) {
  const meta = (
    <div className="paper-meta">
      <b>{num(t.group)}</b>
      <span>
        {t.manual
          ? "Manuel"
          : t.stale
            ? "À actualiser"
            : t.sources.length + (t.sources.length === 1 ? " pop" : " pops")}
      </span>
      {!reader && <ArrowUpRight />}
    </div>
  );
  const title = <strong className="paper-title">{t.title}</strong>;
  return (
    <div
      className="topic-card"
      data-back={back}
      style={
        {
          ...tileColor(t.group),
          "--title-size":
            t.title.length > 74
              ? "7.3cqw"
              : t.title.length > 46
                ? "8.7cqw"
                : t.title.length > 29
                  ? "10.5cqw"
                  : "12.2cqw",
        } as CSSProperties
      }
    >
      <div className="paper-spin">
        <div className="paper-face paper-front" inert={back || !interactive}>
          {meta}
          <div className="paper-art">{emblems[t.displaySymbol]}</div>
          {title}
          {reader && (
            <div className="paper-ideas" tabIndex={0}>
              {t.bullets.map((b, i) => (
                <button onClick={() => sources(t, i)} key={i}>
                  {b.text}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="paper-face paper-back" inert={!back || !interactive}>
          {meta}
          {title}
          <div className="paper-prose" tabIndex={reader ? 0 : undefined}>
            {t.prose}
          </div>
        </div>
      </div>
      {!reader && (
        <button
          className="paper-open"
          aria-label={"Ouvrir le thème " + num(t.group) + " · " + t.title}
          onClick={open}
        />
      )}
      {interactive && !(reader && t.manual) && (
        <button
          className="paper-turn paper-assistant"
          title={t.manual ? "Modifier" : "Assistant du thème"}
          aria-label={(t.manual ? "Modifier le thème · " : "Assistant du thème · ") + t.title}
          onClick={() => assist(t)}
        >
          {t.manual ? <Pencil /> : <Sparkles />}
          <span>{t.manual ? "Modifier" : "Assistant"}</span>
        </button>
      )}
      {interactive && (!t.manual || t.prose) && (
        <button
          className="paper-turn"
          aria-label={(back ? "Retour au recto" : "Retourner la carte") + " · " + t.title}
          aria-pressed={back}
          onClick={flip}
        >
          {back ? "Retour au recto" : "Retourner"} <FlipHorizontal />
        </button>
      )}
    </div>
  );
}

export function Deck({ topics, active, focus, faces, flip, swap, sources, tools, assist, blocked }: Props) {
  const n = topics.length,
    index = topics.findIndex((t) => t.group === active),
    current = topics[index];
  const zoom = useZoom();
  const area = useRef<HTMLDivElement>(null);
  const [bounds, resize] = useState({ w: 1000, h: 700 });
  const drag = useRef<
    { id: number; x: number; y: number; group: number; node: HTMLElement; dragged: boolean } | undefined
  >(undefined);
  const skip = useRef(false),
    last = useRef(0);
  const oldScroll = useRef(0);
  const [shift, slide] = useState(0);
  useLayoutEffect(() => {
    const el = area.current!;
    const measure = () => resize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useLayoutEffect(() => {
    if (!current && area.current) area.current.scrollTop = oldScroll.current;
  }, [!!current]);
  useLayoutEffect(() => {
    const el = area.current!;
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    if (current) el.scrollTop = (el.scrollHeight - el.clientHeight) / 2;
  }, [zoom, !!current]);
  const width = bounds.w,
    height = bounds.h;
  // Balance the rows so a final card never gets stranded by a long first row.
  const capacity = width < 600 ? (width < 320 ? 1 : 2) : Math.min(8, Math.floor(width / 166));
  const rows = Math.ceil(n / capacity);
  const cols = Math.ceil(n / rows);
  const w =
    zoom *
    Math.min(
      335,
      (width / (cols + 0.22)) * 0.9,
      Math.max(width < 600 ? 132 : 142, (height - 12) / (rows * 1.74)),
    );
  const h = w * 1.52;
  const readW =
    zoom *
    Math.min(
      540,
      Math.max(
        Math.min(275, width * 0.89),
        Math.min(width * (width < 620 ? 0.91 : 0.58), (height - 28) / 1.22),
      ),
    );
  const readH = Math.min(readW * 1.37, zoom * Math.max(210, height - 22));
  const open = (num: number) => {
    oldScroll.current = area.current?.scrollTop ?? 0;
    focus(num);
  };
  const step = (d: number) => {
    if (n > 1) focus(topics[(index + d + n) % n]!.group);
  };
  useEffect(() => {
    if (!current || blocked) return;
    function key(e: KeyboardEvent) {
      if (!shortcut(e) || (e.shiftKey && e.key.toLowerCase() !== "r")) return;
      if (e.key === "Escape") focus(undefined);
      else if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (!e.repeat && e.key.toLowerCase() === "r" && (!current!.manual || current!.prose))
        flip(current!.group);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  });
  function down(e: PointerEvent<HTMLDivElement>, group: number) {
    if (e.button !== 0 || !e.isPrimary || (e.target as Element).closest("button:not(.paper-open)")) return;
    skip.current = false;
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      node: e.currentTarget,
      group,
      dragged: false,
    };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y;
    if (!d.dragged && (Math.hypot(dx, dy) < 7 || (current && Math.abs(dy) > Math.abs(dx)))) return;
    if (!d.dragged) {
      d.dragged = true;
      d.node.setPointerCapture(e.pointerId);
      d.node.dataset.dragging = "true";
    }
    if (current) slide(Math.max(-0.95, Math.min(0.95, dx / readW)));
    else d.node.style.translate = dx + "px " + dy + "px";
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    drag.current = undefined;
    if (!d.dragged) return;
    skip.current = true;
    setTimeout(() => {
      skip.current = false;
    }, 0);
    d.node.style.translate = "";
    delete d.node.dataset.dragging;
    slide(0);
    if (e.type === "pointercancel") return;
    if (current) {
      const dx = e.clientX - d.x;
      if (Math.abs(dx) > Math.min(readW * 0.15, 65)) step(dx < 0 ? 1 : -1);
    } else {
      const target = document
        .elementsFromPoint(e.clientX, e.clientY)
        .map((el) => el.closest<HTMLElement>("[data-card]"))
        .find((el) => el && el !== d.node);
      if (target) swap(d.group, Number(target.dataset.card));
    }
  }
  const events = { onPointerMove: move, onPointerUp: up, onPointerCancel: up };
  const paper = (t: Topic, reader = false, interactive = true) => (
    <Paper
      t={t}
      reader={reader}
      assist={assist}
      interactive={interactive}
      open={() => {
        if (!skip.current) open(t.group);
      }}
      back={faces.has(t.group)}
      flip={() => flip(t.group)}
      sources={sources}
    />
  );
  return (
    <>
      <div
        ref={area}
        className={"theme-deck" + (current ? " reading" : "")}
        onWheel={(e) => {
          if (
            !current ||
            blocked ||
            n === 1 ||
            e.ctrlKey ||
            (zoom > 1 && Math.abs(e.deltaY) > Math.abs(e.deltaX))
          )
            return;
          const target = (e.target as Element).closest<HTMLElement>(
            ".paper-ideas,.paper-prose,.paper-title",
          );
          if (
            target &&
            target.scrollHeight > target.clientHeight + 1 &&
            Math.abs(e.deltaY) > Math.abs(e.deltaX)
          )
            return;
          const amount = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
          if (Math.abs(amount) < (e.deltaMode === 0 ? 8 : 1) || performance.now() - last.current < 480)
            return;
          last.current = performance.now();
          step(Math.sign(amount));
        }}
      >
        {!current ? (
          <div
            className="theme-fan"
            style={{
              width: width * zoom,
              minHeight: Math.max(height, (h + Math.max(w * 0.22, 30)) * rows + 10),
            }}
          >
            {Array.from({ length: rows }, (_, r) => {
              const line = topics.slice(r * cols, (r + 1) * cols);
              return (
                <div className="fan-row" key={r} style={{ gap: w * 0.085 }}>
                  {line.map((t, i) => {
                    const offset = i - (line.length - 1) / 2;
                    const angle = offset * Math.min(6, 14 / line.length);
                    return (
                      <div
                        key={t.group}
                        data-card={t.group}
                        className="topic-frame"
                        onPointerDown={(e) => down(e, t.group)}
                        {...events}
                        style={
                          {
                            width: w,
                            height: h,
                            "--tilt": angle + "deg",
                            top: Math.abs(offset) * w * 0.048,
                          } as CSSProperties
                        }
                      >
                        {paper(t)}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
        ) : (
          <div
            className="theme-depth"
            data-sliding={!!shift}
            style={{
              width: width * zoom,
              height: Math.max(height, height * zoom),
              perspective: readW * 2.7,
            }}
            onPointerDown={(e) => down(e, current.group)}
            {...events}
          >
            {topics.map((t, i) => {
              let d = i - index;
              if (n > 2) {
                if (d > n / 2) d -= n;
                if (d < -n / 2) d += n;
              }
              // Two neighbours on each side are sufficient even during a drag.
              if (Math.abs(d) > 2) return null;
              const distance = d + shift;
              const away = Math.min(1.7, Math.abs(distance));
              const dir = Math.sign(distance);
              const pose =
                "translate3d(" +
                dir * readW * (1.17 * away - 0.095 * away ** 3) +
                "px,0," +
                -readW * 0.51 * away ** 2 +
                "px) rotateY(" +
                -dir * 47 * away +
                "deg)";
              return (
                <div
                  key={t.group}
                  className="depth-slot"
                  aria-hidden={i !== index}
                  inert={i !== index}
                  style={{
                    width: readW,
                    height: readH,
                    transform: pose,
                    zIndex: Math.round(100 - away * 40),
                    opacity: Math.max(0, Math.min(1, (1.48 - away) * 3.1)),
                    filter: "brightness(" + (1 - 0.39 * away) + ")",
                  }}
                >
                  {paper(t, true, i === index)}
                </div>
              );
            })}
          </div>
        )}
      </div>
      {current && (
        <div className="theme-reader-tools">
          <button className="live-btn" onClick={() => focus(undefined)}>
            <LayoutGrid />
            Ensemble
          </button>
          <div className="theme-steps">
            <button
              className="host-icon"
              aria-label="Thème précédent"
              disabled={n === 1}
              onClick={() => step(-1)}
            >
              <ArrowLeft />
            </button>
            <span aria-live="polite" aria-label={current.title}>
              {index + 1} / {n}
            </span>
            <button
              className="host-icon"
              aria-label="Thème suivant"
              disabled={n === 1}
              onClick={() => step(1)}
            >
              <ArrowRight />
            </button>
          </div>
          {tools(current)}
        </div>
      )}
    </>
  );
}
