import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type CSSProperties,
} from "react";
import { Quote } from "lucide-react";
import { MovingLetters, PopBubble, type Preview } from "./pop-bubble";
import { positionBubble } from "./bubble-placement";
import { cloudLayout, measureWords, toneIndex } from "./word-cloud";
import { contrast, original, type Theme } from "../../../packages/contracts";
import type { Command, Pop } from "../../../packages/contracts/collect";
import type { Proximity } from "../../../packages/contracts/proximity";
import { arrange, flow, inside, type Point } from "./layout";

type Props = {
  animate: boolean;
  theme: Theme;
  pops: (Pop & { ordinal: number })[];
  selected: Set<string>;
  select: (value: Set<string>) => void;
  command: (cmd: Command) => Promise<boolean>;
  edit: (pop: Pop) => void;
  projection?: Proximity & { generation: number };
  inspect: (id?: string) => void;
};
type Gesture = {
  start: Point;
  id?: string;
  node?: HTMLElement;
  points: Point[];
  moved: boolean;
  pointer: number;
};

const lilacs = ["#ebb0ff", "#e796ff", "#f2caff", "#d989f4", "#f8ddff", "#e894ff", "#df92f9"];
function tones(theme: Theme) {
  if (
    theme.words.toUpperCase() === original.words &&
    theme.background.toUpperCase() === original.background
  )
    return lilacs;
  const toward =
    contrast("#FFFFFF", theme.background) > contrast("#000000", theme.background) ? "white" : "black";
  return [16, 3, 33, 0, 49, 6, 10].map(
    (percent) => "color-mix(in srgb, var(--word), " + toward + " " + percent + "%)",
  );
}

function travel(node: HTMLElement, before: DOMRect, n: number, forward: boolean) {
  const after = node.getBoundingClientRect();
  const dx = before.x + before.width / 2 - after.x - after.width / 2;
  const dy = before.y + before.height / 2 - after.y - after.height / 2;
  const distance = Math.hypot(dx, dy);
  if (distance < 3 || !after.height) return;
  const wave = Math.min(45, distance * 0.065) * Math.sin(n * 0.93);
  const scale = Math.max(0.65, Math.min(1.42, before.height / after.height));
  return node.animate(
    [
      { translate: dx + "px " + dy + "px", scale: String(scale), opacity: 1 },
      {
        translate: dx * 0.46 + wave * 0.5 + "px " + (dy * 0.46 + wave) + "px",
        scale: ".73",
        opacity: 0.37,
        offset: 0.49,
      },
      { translate: "0px 0px", scale: "1", opacity: 1 },
    ],
    {
      duration: forward ? 1190 : 810,
      delay: ((n * 43) % 17) * 10,
      easing: "cubic-bezier(.39,.02,.18,1)",
      fill: "backwards",
    },
  );
}

export function Constellation({
  animate,
  theme,
  pops,
  selected,
  select,
  command,
  edit,
  projection,
  inspect,
}: Props) {
  const palette = tones(theme);
  const viewport = useRef<HTMLDivElement>(null),
    board = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const motion = animate && !reduced;
  const [path, line] = useState<Point[]>([]);
  const gesture = useRef<Gesture | null>(null);
  const tooltip = useRef<HTMLElement>(null);
  const timer = useRef(0);
  const suppress = useRef(false);
  const pop = pops.find((p) => p.id === preview?.id);
  const reading = preview?.leaving ? undefined : pop;
  const peers = reading && projection?.neighbors[reading.id]?.slice(0, 3);
  const generation = useRef<number | null>(null);
  useEffect(() => {
    inspect(reading?.id);
    return () => inspect(undefined);
  }, [reading?.id, inspect]);
  const stay = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = 0;
  }, []);
  const close = useCallback(() => {
    stay();
    setPreview(undefined);
  }, [stay]);
  function show(id: string, back?: boolean, touch = false) {
    if (gesture.current) return;
    stay();
    setPreview((last) => {
      if (last?.id === id && !last.leaving) return back === undefined ? last : { ...last, back };
      return { id, back: !!back, swap: !!last && !last.leaving, touch };
    });
  }
  function hover(id: string) {
    if (gesture.current) return;
    stay();
    if (reading?.id === id) return;
    timer.current = window.setTimeout(() => show(id), reading ? 115 : 155);
  }
  function defer() {
    stay();
    if (!reading) return;
    timer.current = window.setTimeout(() => {
      timer.current = 0;
      setPreview((last) => (motion && last ? { ...last, leaving: true } : undefined));
    }, 200);
  }
  useEffect(() => {
    if (!preview?.leaving) return;
    const finish = window.setTimeout(
      () => setPreview((last) => (last?.leaving ? undefined : last)),
      190,
    );
    return () => clearTimeout(finish);
  }, [preview?.leaving]);
  useEffect(() => {
    if (preview && !pop) close();
  }, [preview, pop, close]);
  useEffect(() => {
    const preference = matchMedia("(prefers-reduced-motion: reduce)");
    const change = () => setReduced(preference.matches);
    preference.addEventListener("change", change);
    return () => {
      stay();
      preference.removeEventListener("change", change);
    };
  }, [stay]);
  function reposition() {
    if (tooltip.current && viewport.current) positionBubble(tooltip.current, viewport.current);
  }
  function scroll() {
    const word = document.activeElement;
    if (
      word instanceof HTMLElement &&
      word.dataset.word === reading?.id &&
      reading &&
      word.matches(":focus-visible")
    ) {
      const bounds = viewport.current!.getBoundingClientRect();
      const rect = word.getBoundingClientRect();
      if (rect.bottom > bounds.top && rect.top < bounds.bottom) {
        reposition();
        return;
      }
    }
    close();
  }
  useLayoutEffect(() => {
    const root = board.current!,
      scroller = viewport.current!;
    const details = pops.filter((p) => p.detail).length;
    const dense =
      !projection && details >= Math.min(pops.length, Math.max(7, Math.ceil(pops.length * 0.4)));
    const animations: Animation[] = [];
    let lastSize = "";
    let active = true;
    const layout = () => {
      if (!active) return;
      const w = scroller.clientWidth,
        h = scroller.clientHeight;
      if (!w || !h || !pops.length) return;
      const key = [w, h, innerWidth <= 700, document.fonts.status].join("/");
      if (key === lastSize) return;
      const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-word]"));
      const current = projection?.generation ?? 0;
      const moving = motion && generation.current !== null && generation.current !== current;
      const targets = moving
        ? Array.from(root.querySelectorAll<HTMLElement>("[data-word],.detail-source"))
        : [];
      const before = targets.map((el) => el.getBoundingClientRect());
      generation.current = current;
      if (moving) close();
      const words = !dense && measureWords(pops, nodes);
      const cloud = words ? cloudLayout(words, w, h, innerWidth <= 700, projection?.areas) : null;
      root.toggleAttribute("data-cloud", !!cloud);
      // A dense document of open ideas uses the normal card sizes and can scroll.
      const placeDetails = () => {
        const min = w < 550 ? 19 : 21;
        let size = Math.max(
          min,
          Math.min(w < 550 ? 42 : 81, Math.sqrt((w * h) / Math.max(1, pops.length) / 12)),
        );
        do {
          root.style.setProperty("--size", size + "px");
          const items = nodes.map((node, i) => ({
            pop: pops[i]!,
            w: node.offsetWidth,
            h: node.offsetHeight,
          }));
          if (projection) {
            const order = new Map(projection.areas.flat().map((id, i) => [id, i]));
            items.sort((a, b) => (order.get(a.pop.id) ?? Infinity) - (order.get(b.pop.id) ?? Infinity));
            return flow(items, w, h);
          }
          const result = arrange(items, w, h);
          if (result) return result;
          if (size === min) return flow(items, w, h);
          size = Math.max(min, Math.floor(size * 0.83));
        } while (true);
      };
      const placed = cloud ?? placeDetails();
      root.style.height = placed.bottom + "px";
      nodes.forEach((node) => {
        const rect = placed.positions.get(node.dataset.word!)!;
        node.style.left = rect.x + "px";
        node.style.top = rect.y + "px";
        const word = cloud?.positions.get(node.dataset.word!);
        if (word) {
          node.style.setProperty("--cloud-width", word.w + "px");
          node.style.setProperty("--cloud-height", word.h + "px");
          node.style.setProperty("--cloud-size", word.font + "px");
          node.style.setProperty("--squeeze", String(word.squeeze));
        }
        const direct = node.nextElementSibling;
        if (direct instanceof HTMLButtonElement && direct.classList.contains("detail-source")) {
          direct.style.left = rect.x + rect.w - 48 + "px";
          direct.style.top = rect.y + 4 + "px";
        }
      });
      targets.forEach((node, i) => {
        const animation = travel(node, before[i]!, i + 1, !!projection);
        if (animation) animations.push(animation);
      });
      reposition();
      lastSize = key;
    };
    const observer = new ResizeObserver(layout);
    observer.observe(scroller);
    layout();
    if (document.fonts.status === "loading")
      void document.fonts.ready.then(() => {
        lastSize = "";
        layout();
      });
    return () => {
      active = false;
      animations.forEach((a) => a.cancel());
      observer.disconnect();
    };
  }, [pops, theme.heading, theme.body, projection, motion, close]);
  useLayoutEffect(reposition, [pop, preview?.touch]);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && (gesture.current || tooltip.current || timer.current)) {
        e.preventDefault();
        if (tooltip.current?.contains(document.activeElement))
          document
            .getElementById("pop-" + tooltip.current.dataset.anchor)
            ?.focus({ preventScroll: true });
        close();
        line([]);
        if (gesture.current?.node) gesture.current.node.style.transform = "";
        gesture.current = null;
      }
    }
    function outside(e: PointerEvent) {
      if (!(e.target instanceof Element) || !e.target.closest(".pop-dialog,[data-word],.detail-source"))
        close();
    }
    window.addEventListener("keydown", escape, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    document.addEventListener("visibilitychange", close);
    document.addEventListener("pointerdown", outside, true);
    return () => {
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
      document.removeEventListener("visibilitychange", close);
      document.removeEventListener("pointerdown", outside, true);
    };
  }, [close]);
  function point(e: ReactPointerEvent) {
    const r = board.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }
  function down(e: ReactPointerEvent<HTMLDivElement>) {
    if (e.button !== 0 || gesture.current || (e.target as HTMLElement).closest(".detail-source")) return;
    const node = (e.target as HTMLElement).closest<HTMLElement>("[data-word]") || undefined;
    if (!node && e.pointerType === "touch") return;
    const start = point(e);
    if (!node || node.dataset.word !== reading?.id) close();
    else stay();
    gesture.current = {
      pointer: e.pointerId,
      start,
      points: [start],
      node,
      id: node?.dataset.word,
      moved: false,
    };
    suppress.current = false;
    if (node?.dataset.word && e.pointerType === "touch") {
      const id = node.dataset.word;
      const hold = gesture.current;
      timer.current = window.setTimeout(() => {
        if (gesture.current !== hold || hold.moved) return;
        suppress.current = true;
        setPreview({ id, back: false, touch: true, swap: false });
      }, 360);
    }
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
    if (e.type === "pointercancel") {
      close();
      return;
    }
    if (!g.moved) {
      if (!g.node) select(new Set());
      else if (e.pointerType === "touch" && g.id) show(g.id, undefined, true);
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
          board.current!.clientWidth -
            (board.current!.hasAttribute("data-cloud") ? 4 : 0) -
            n.offsetWidth,
        ),
        y: normalized(n.offsetTop + current.y - g.start.y, board.current!.clientHeight - n.offsetHeight),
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
    <div className="space" data-motion={motion} ref={viewport} onScroll={scroll}>
      <div
        ref={board}
        className={"word-surface" + (reading ? " reading-pop" : "")}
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
              className={
                "live-word" +
                (peers?.includes(item.id) ? " near-peer" : "") +
                (item.detail ? " expanded" : "") +
                (reading === item ? " reading-this" : "")
              }
              id={"pop-" + item.id}
              data-word={item.id}
              style={
                {
                  "--scale": [1, 0.97, 1.04, 0.99, 1.03][i % 5],
                  "--tone": palette[toneIndex(item.ordinal)],
                } as CSSProperties
              }
              aria-label={item.keyword + " · Pop " + (i + 1) + (item.detail ? " · " + item.text : "")}
              aria-keyshortcuts="ArrowDown Enter"
              aria-expanded={reading === item}
              aria-controls={reading === item ? "pop-bubble" : undefined}
              aria-describedby={
                reading === item
                  ? preview?.back
                    ? "bubble-source bubble-author"
                    : "bubble-idea"
                  : undefined
              }
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (!e.repeat) show(item.id, reading === item ? !preview?.back : true);
                } else if (e.key === "ArrowDown" && reading === item) {
                  e.preventDefault();
                  stay();
                  tooltip.current
                    ?.querySelector<HTMLButtonElement>(".pop-face:not([inert]) .source-toggle")
                    ?.focus({ preventScroll: true });
                }
              }}
              aria-pressed={selected.has(item.id)}
              onPointerEnter={(e) => {
                if (e.pointerType !== "touch" && !e.buttons) hover(item.id);
              }}
              onPointerLeave={(e) => {
                if (e.pointerType !== "touch") defer();
              }}
              onContextMenu={(e) => {
                if (gesture.current || preview?.touch) e.preventDefault();
              }}
              onFocus={(e) => {
                if (e.currentTarget.matches(":focus-visible")) show(item.id);
              }}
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
              <span className={item.detail ? undefined : "live-keyword"}>
                {item.keyword}
                {reading === item && !item.detail && motion && (
                  <MovingLetters word={item.keyword} number={item.ordinal} />
                )}
              </span>
              {item.detail && <span className="live-phrase">{item.text}</span>}
            </button>
            {item.detail && (
              <button
                type="button"
                className="detail-source"
                aria-label={"Source du pop " + (i + 1)}
                title="Voir la source"
                onPointerEnter={stay}
                onPointerLeave={(e) => {
                  if (e.pointerType !== "touch") defer();
                }}
                onFocus={stay}
                onBlur={defer}
                onClick={() => show(item.id, true)}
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
      {pop && preview && (
        <PopBubble
          key={pop.id}
          tip={tooltip}
          pop={pop}
          number={pops.indexOf(pop) + 1}
          preview={preview}
          stay={stay}
          leave={defer}
          close={close}
          edit={() => {
            close();
            edit(pop);
          }}
          turn={() => show(pop.id, !preview.back)}
        />
      )}
    </div>
  );
}
