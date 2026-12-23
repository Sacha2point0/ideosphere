import { shortcut, useZoom } from "./shortcuts";
import {
  Fragment,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useMemo,
  type CSSProperties,
} from "react";
import { Quote } from "lucide-react";
import { MovingLetters, PopBubble, type Preview } from "./pop-bubble";
import { positionBubble } from "./bubble-placement";
import { cloudLayout, measureWords, toneIndex } from "./word-cloud";
import type { Theme } from "../../../packages/contracts";
import { tones } from "../../../packages/contracts/palette";
import type { Pop } from "../../../packages/contracts/collect";
import type { Proximity } from "../../../packages/contracts/proximity";
import { arrange, flow } from "./layout";
import { membership, type Group } from "../../../packages/contracts/groups";
import { bentoLayout, type Bento } from "./bento-layout";
import { Tiles, tileColor, type Apply } from "./bento";
import { useGestures, type Gesture } from "./gestures";
import { BoardMovement } from "./movement";
import { boardState } from "./movement-model";
import type { Options } from "./arrival";

type Props = {
  phone: number;
  options: Options;
  onlyGroups: boolean;
  theme: Theme;
  pops: (Pop & { ordinal: number })[];
  selected: Set<string>;
  select: (value: Set<string>) => void;
  groups: Group[];
  lasso: boolean;
  apply: Apply;
  openGroup: (n: number) => void;
  freeze: (held: boolean) => void;
  finishLasso: () => void;
  edit: (pop: Pop) => void;
  projection?: Proximity & { generation: number };
  inspect: (id?: string) => void;
};

export function Constellation({
  phone,
  options,
  onlyGroups,
  theme,
  pops,
  selected,
  select,
  groups,
  lasso,
  apply,
  openGroup,
  freeze,
  finishLasso,
  edit,
  projection,
  inspect,
}: Props) {
  const zoom = useZoom();
  const palette = tones(theme);
  const viewport = useRef<HTMLDivElement>(null),
    board = useRef<HTMLDivElement>(null);
  const [preview, setPreview] = useState<Preview>();
  const [reduced, setReduced] = useState(() => matchMedia("(prefers-reduced-motion: reduce)").matches);
  const motion = options.animate && !reduced;
  const [movement] = useState(() => new BoardMovement());
  const [tiles, setTiles] = useState<Bento>();
  const owner = useMemo(() => membership(groups), [groups]);
  const gesture = useRef<Gesture | null>(null);
  const tooltip = useRef<HTMLElement>(null);
  const timer = useRef(0);
  const suppress = useRef(false);
  const pop = pops.find((p) => p.id === preview?.id);
  const reading = preview?.leaving ? undefined : pop;
  const peers = reading && projection?.neighbors[reading.id]?.slice(0, 3);
  useLayoutEffect(() => {
    const stop = () => movement.clear();
    document.addEventListener("visibilitychange", stop);
    return () => {
      document.removeEventListener("visibilitychange", stop);
      stop();
    };
  }, [movement]);
  useLayoutEffect(() => {
    if (tiles && board.current) movement.tiles(board.current);
  }, [tiles, movement]);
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
  const { handlers, feedback } = useGestures({
    gesture,
    movement,
    options,
    motion,
    suppress,
    viewport,
    board,
    selected,
    select,
    groups,
    lasso,
    apply,
    close,
    stay,
    freeze,
    finishLasso,
    reading: reading?.id,
    peek: (id) => {
      stay();
      setPreview({ id, back: false, swap: false, touch: true });
    },
  });
  const path = feedback?.path ?? [];
  const marked = feedback?.picked ?? selected;
  function show(id: string, back?: boolean, touch = false) {
    if (gesture.current) return;
    stay();
    setPreview((last) => {
      if (last?.id === id && !last.leaving) return back === undefined ? last : { ...last, back };
      return { id, back: !!back, swap: !!last && !last.leaving, touch };
    });
  }
  useEffect(() => {
    function flip(e: KeyboardEvent) {
      if (reading && shortcut(e) && e.shiftKey && e.key.toLowerCase() === "r" && !e.repeat) {
        show(reading.id, !preview?.back);
        e.preventDefault();
      }
    }
    window.addEventListener("keydown", flip);
    return () => window.removeEventListener("keydown", flip);
  });
  useLayoutEffect(() => {
    const el = viewport.current!,
      root = board.current!;
    const size = () => {
      root.style.width = el.clientWidth + "px";
      root.style.minHeight = el.clientHeight + "px";
    };
    size();
    const ro = new ResizeObserver(size);
    ro.observe(el);
    el.scrollLeft = (el.scrollWidth - el.clientWidth) / 2;
    el.scrollTop = Math.max(0, (el.clientHeight * (zoom - 1)) / 2);
    return () => ro.disconnect();
  }, [zoom]);
  function hover(id: string) {
    if (gesture.current || lasso || movement.busy) return;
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
    const finish = window.setTimeout(() => setPreview((last) => (last?.leaving ? undefined : last)), 190);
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
      !groups.length &&
      !projection &&
      details >= Math.min(pops.length, Math.max(7, Math.ceil(pops.length * 0.4)));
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
      const state = boardState(pops, groups, projection?.generation ?? 0, onlyGroups);
      const finish = movement.before(root, state, motion, options);
      if (finish) close();
      for (const node of nodes) node.style.removeProperty("width");
      const words = !dense && measureWords(pops, nodes);
      const byId = new Map(nodes.map((node) => [node.dataset.word!, node]));
      const bento =
        words && groups.length
          ? bentoLayout(groups, words, w, h, innerWidth <= 700, projection?.areas, (id, width) => {
              const node = byId.get(id)!;
              node.style.width = width + "px";
              return node.offsetHeight;
            })
          : undefined;
      setTiles(bento);
      root.dataset.looseY = String(bento?.looseY ?? 0);
      const cloud =
        bento ?? (words ? cloudLayout(words, w, h, innerWidth <= 700, projection?.areas) : null);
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
        node.toggleAttribute("data-dot", !!bento?.positions.get(node.dataset.word!)?.dot);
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
      finish?.();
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
      observer.disconnect();
    };
  }, [pops, groups, theme.heading, theme.body, projection, onlyGroups, movement, motion, options, close]);
  useLayoutEffect(reposition, [pop, preview?.touch]);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && (gesture.current || tooltip.current || timer.current)) {
        e.preventDefault();
        if (tooltip.current?.contains(document.activeElement))
          document.getElementById("pop-" + tooltip.current.dataset.anchor)?.focus({ preventScroll: true });
        close();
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
  return (
    <div className="space" data-motion={motion} ref={viewport} onScroll={scroll}>
      <div
        ref={board}
        style={{ zoom, marginInline: "auto" }}
        className={"word-surface" + (reading ? " reading-pop" : "")}
        data-lasso={lasso || undefined}
        {...handlers}
      >
        {tiles && groups.length > 0 && <Tiles layout={tiles} open={openGroup} over={feedback?.target} />}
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
              data-dim={(phone === -1 ? !item.phone : phone !== 0 && item.phone !== phone) || undefined}
              data-member={owner.get(item.id)?.number}
              data-anchor-target={feedback?.anchor === item.id || undefined}
              style={
                {
                  ...(owner.has(item.id)
                    ? tileColor(
                        owner.get(item.id)!.number,
                        tiles?.tiles.find((t) => t.group.number === owner.get(item.id)!.number)?.capsule,
                      )
                    : {}),
                  "--scale": [1, 0.97, 1.04, 0.99, 1.03][i % 5],
                  "--tone": palette[toneIndex(item.ordinal)],
                } as CSSProperties
              }
              aria-label={item.keyword + " · Pop " + item.ordinal + (item.detail ? " · " + item.text : "")}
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
              aria-pressed={marked.has(item.id)}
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
                data-member={owner.get(item.id)?.number}
                style={owner.has(item.id) ? tileColor(owner.get(item.id)!.number) : undefined}
                aria-label={"Source du pop " + item.ordinal}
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
      {feedback && (
        <div
          className={"gesture-note" + (feedback.exit ? " exit" : "") + (feedback.target ? " joining" : "")}
          role="status"
        >
          {feedback.text}
        </div>
      )}
      {pop && preview && (
        <PopBubble
          key={pop.id}
          tip={tooltip}
          pop={pop}
          number={pop.ordinal}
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
