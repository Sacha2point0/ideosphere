import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties,
} from "react";
import { Pencil, RotateCw, Quote, X } from "lucide-react";
import type { Command, Pop } from "../../../packages/contracts/collect";
import { arrange, flow, inside, type Point } from "./layout";

type Props = {
  pops: Pop[];
  selected: Set<string>;
  select: (value: Set<string>) => void;
  command: (cmd: Command) => Promise<boolean>;
  edit: (pop: Pop) => void;
};
type Gesture = {
  start: Point;
  id?: string;
  node?: HTMLElement;
  points: Point[];
  moved: boolean;
  pointer: number;
};

export function Constellation({ pops, selected, select, command, edit }: Props) {
  const viewport = useRef<HTMLDivElement>(null),
    board = useRef<HTMLDivElement>(null);
  const [hover, setHover] = useState<string>();
  const [source, flip] = useState(false);
  const [path, line] = useState<Point[]>([]);
  const gesture = useRef<Gesture | null>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const [style, position] = useState<CSSProperties>({});
  const hide = useRef<number>(0);
  const suppress = useRef(false);
  const pop = pops.find((p) => p.id === hover);
  function clearHide() {
    window.clearTimeout(hide.current);
  }
  function close() {
    clearHide();
    setHover(undefined);
    flip(false);
  }
  function show(id: string) {
    if (gesture.current) return;
    clearHide();
    if (id !== hover) {
      setHover(id);
      flip(false);
    }
  }
  function defer() {
    clearHide();
    hide.current = window.setTimeout(close, 280);
  }
  useEffect(() => () => clearHide(), []);
  useLayoutEffect(() => {
    const root = board.current!,
      scroller = viewport.current!;
    let active = true;
    const layout = () => {
      if (!active) return;
      const w = scroller.clientWidth,
        h = scroller.clientHeight;
      if (!w || !h || !pops.length) return;
      const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-word]"));
      const min = w < 550 ? 19 : 21;
      let size = Math.max(
        min,
        Math.min(w < 550 ? 42 : 81, Math.sqrt((w * h) / Math.max(1, pops.length) / 12)),
      );
      let placed;
      do {
        root.style.setProperty("--size", size + "px");
        const items = nodes.map((node, i) => ({
          pop: pops[i]!,
          w: node.offsetWidth,
          h: node.offsetHeight,
        }));
        placed = arrange(items, w, h);
        if (placed) break;
        if (size === min) {
          placed = flow(items, w, h);
          break;
        }
        size = Math.max(min, Math.floor(size * 0.83));
      } while (true);
      root.style.height = placed.bottom + "px";
      nodes.forEach((node) => {
        const rect = placed.positions.get(node.dataset.word!)!;
        node.style.left = rect.x + "px";
        node.style.top = rect.y + "px";
        const direct = node.nextElementSibling;
        if (direct instanceof HTMLButtonElement && direct.classList.contains("detail-source")) {
          direct.style.left = rect.x + rect.w - 48 + "px";
          direct.style.top = rect.y + 4 + "px";
        }
      });
    };
    const observer = new ResizeObserver(layout);
    observer.observe(scroller);
    layout();
    void document.fonts.ready.then(layout);
    return () => {
      active = false;
      observer.disconnect();
    };
  }, [pops]);
  useLayoutEffect(() => {
    if (!pop || !tooltip.current) return;
    const target = document.getElementById("pop-" + pop.id);
    if (!target) return;
    const t = target.getBoundingClientRect(),
      box = tooltip.current.getBoundingClientRect();
    const left = Math.max(12, Math.min(innerWidth - box.width - 12, t.x + t.width / 2 - box.width / 2));
    const top =
      t.bottom + box.height + 16 < innerHeight ? t.bottom + 8 : Math.max(8, t.top - box.height - 8);
    position({ left, top });
  }, [pop, source]);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && (gesture.current || tooltip.current)) {
        e.preventDefault();
        close();
        line([]);
        if (gesture.current?.node) gesture.current.node.style.transform = "";
        gesture.current = null;
      }
    }
    window.addEventListener("keydown", escape, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", close);
    };
  }, []);
  function point(e: ReactPointerEvent) {
    const r = board.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || gesture.current || (e.target as HTMLElement).closest(".detail-source")) return;
    const node = (e.target as HTMLElement).closest<HTMLElement>("[data-word]") || undefined;
    if (!node && e.pointerType === "touch") return;
    const start = point(e);
    if (!node) close();
    gesture.current = {
      pointer: e.pointerId,
      start,
      points: [start],
      node,
      id: node?.dataset.word,
      moved: false,
    };
    suppress.current = false;
  }
  function drag(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    const current = point(e),
      dx = current.x - g.start.x,
      dy = current.y - g.start.y;
    if (!g.moved && Math.hypot(dx, dy) < 6) return;
    if (!g.moved) {
      close();
      g.moved = true;
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    if (g.node) g.node.style.transform = "translate(" + dx + "px," + dy + "px)";
    else {
      g.points.push(current);
      line([...g.points]);
    }
  }
  function end(e: ReactPointerEvent<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    gesture.current = null;
    if (g.node) g.node.style.transform = "";
    line([]);
    if (e.type === "pointercancel") return;
    if (!g.moved) {
      if (!g.node) select(new Set());
      else if (e.pointerType === "touch" && g.id) show(g.id);
      return;
    }
    suppress.current = true;
    if (g.node && g.id) {
      const n = g.node,
        current = point(e);
      const normalized = (v: number, maximum: number) =>
        Math.min(1, Math.max(0, (v - 6) / Math.max(1, maximum - 12)));
      void command({
        type: "position",
        id: g.id,
        x: normalized(
          n.offsetLeft + current.x - g.start.x,
          viewport.current!.clientWidth - n.offsetWidth,
        ),
        y: normalized(
          n.offsetTop + current.y - g.start.y,
          viewport.current!.clientHeight - n.offsetHeight,
        ),
      });
    } else {
      const ids = new Set<string>(e.shiftKey ? selected : []);
      for (const node of board.current!.querySelectorAll<HTMLElement>("[data-word]")) {
        if (
          inside(
            { x: node.offsetLeft + node.offsetWidth / 2, y: node.offsetTop + node.offsetHeight / 2 },
            g.points,
          )
        )
          ids.add(node.dataset.word!);
      }
      select(ids);
    }
  }
  return (
    <div className="space" ref={viewport} onScroll={close}>
      <div
        ref={board}
        className="word-surface"
        onPointerDown={down}
        onPointerMove={drag}
        onPointerUp={end}
        onPointerCancel={end}
        onPointerLeave={(e) => {
          if (gesture.current && !gesture.current.moved && e.pointerType === "mouse")
            gesture.current = null;
        }}
      >
        {pops.map((item, i) => (
          <Fragment key={item.id}>
            <button
              type="button"
              className={"live-word" + (item.detail ? " expanded" : "")}
              id={"pop-" + item.id}
              data-word={item.id}
              style={{ "--scale": [1, 0.97, 1.04, 0.99, 1.03][i % 5] } as CSSProperties}
              aria-label={item.keyword + " · Pop " + (i + 1) + (item.detail ? " · " + item.text : "")}
              aria-keyshortcuts="ArrowDown"
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  clearHide();
                  tooltip.current?.querySelector<HTMLButtonElement>(".source-toggle")?.focus();
                }
              }}
              aria-pressed={selected.has(item.id)}
              onPointerEnter={(e) => {
                if (e.pointerType === "mouse") show(item.id);
              }}
              onPointerLeave={defer}
              onFocus={() => show(item.id)}
              onBlur={defer}
              onClick={(e) => {
                if (suppress.current && e.detail !== 0) return;
                const next = new Set(selected);
                if (next.has(item.id)) next.delete(item.id);
                else next.add(item.id);
                select(next);
                show(item.id);
              }}
            >
              <span>{item.keyword}</span>
              {item.detail && <span className="live-phrase">{item.text}</span>}
            </button>
            {item.detail && (
              <button
                type="button"
                className="detail-source"
                aria-label={"Source du pop " + (i + 1)}
                title="Voir la source"
                onPointerEnter={clearHide}
                onPointerLeave={defer}
                onFocus={clearHide}
                onBlur={defer}
                onClick={() => {
                  show(item.id);
                  flip(true);
                }}
              >
                <Quote />
              </button>
            )}
          </Fragment>
        ))}
        {path.length > 1 && (
          <svg className="lasso" aria-hidden="true">
            <polygon points={path.map((p) => p.x + "," + p.y).join(" ")} />
          </svg>
        )}
      </div>
      {pop && (
        <div
          className="pop-dialog"
          ref={tooltip}
          style={style}
          onPointerEnter={clearHide}
          onPointerLeave={defer}
          onFocus={clearHide}
          onBlur={defer}
        >
          <div className="line">
            <strong>
              <Quote />
              {source ? "Source écrite" : "Pop " + (pops.indexOf(pop) + 1) + " · " + pop.keyword}
            </strong>
            <button onClick={close} aria-label="Fermer la bulle">
              <X />
            </button>
          </div>
          <p key={String(source)}>{source ? pop.source : pop.text}</p>
          {source && (
            <small>
              {pop.author} ·{" "}
              {new Date(pop.at).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" })}
            </small>
          )}
          <div className="line">
            <button
              onClick={() => {
                close();
                edit(pop);
              }}
            >
              <Pencil />
              Modifier
            </button>
            <button className="source-toggle" onClick={() => flip(!source)}>
              <RotateCw />
              {source ? "Retour" : "Source"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
