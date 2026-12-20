import { useEffect, useRef, useState, type RefObject, type PointerEvent as Pointer } from "react";
import { groupName, membership, type BoardAction, type Group } from "../../../packages/contracts/groups";
import { inside, type Point } from "./layout";
import type { Apply } from "./bento";
import type { Options } from "./arrival";
import type { BoardMovement } from "./movement";
import { velocity } from "./tactile-flick";
import { relativePoint } from "./spatial";
import { soundMovement } from "./movement-sound";

export type Gesture = {
  start: Point;
  points: Point[];
  samples: (Point & { t: number })[];
  node?: HTMLElement;
  nodes: HTMLElement[];
  moved: boolean;
  pointer: number;
  screen: Point;
  shift: boolean;
  origin: Set<string>;
  frame?: number;
  hold?: number;
};
type Tool = {
  movement: BoardMovement;
  motion: boolean;
  options: Options;
  gesture: RefObject<Gesture | null>;
  suppress: RefObject<boolean>;
  viewport: RefObject<HTMLDivElement | null>;
  board: RefObject<HTMLDivElement | null>;
  selected: Set<string>;
  select: (value: Set<string>) => void;
  groups: Group[];
  lasso: boolean;
  apply: Apply;
  close: () => void;
  stay: () => void;
  peek: (id: string) => void;
  reading?: string;
  freeze: (state: boolean) => void;
  finishLasso: () => void;
};
type Feedback = {
  text: string;
  target?: number;
  anchor?: string;
  exit?: boolean;
  path?: Point[];
  picked?: Set<string>;
};
const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(x, hi));
function frame(root: HTMLElement) {
  const top = Number(root.dataset.looseY) || 0;
  return {
    top,
    width: root.clientWidth - (root.hasAttribute("data-cloud") ? 4 : 0),
    height: Math.max(1, root.clientHeight - top),
  };
}
function bounds(nodes: HTMLElement[]) {
  const l = Math.min(...nodes.map((n) => n.offsetLeft)),
    t = Math.min(...nodes.map((n) => n.offsetTop));
  const r = Math.max(...nodes.map((n) => n.offsetLeft + n.offsetWidth)),
    b = Math.max(...nodes.map((n) => n.offsetTop + n.offsetHeight));
  return { l, t, r, b };
}
function offsets(root: HTMLElement, nodes: HTMLElement[], dx: number, dy: number) {
  const { width, height, top } = frame(root);
  const { l, t, r, b } = bounds(nodes);
  const x = clamp(dx, 6 - l, width - r - 6),
    y = clamp(dy, top + 6 - t, top + height - b - 6);
  return nodes.map((n) => ({
    id: n.dataset.word!,
    x: clamp((n.offsetLeft + x - 6) / Math.max(1, width - n.offsetWidth - 12), 0, 1),
    y: clamp((n.offsetTop + y - top - 6) / Math.max(1, height - n.offsetHeight - 12), 0, 1),
  }));
}
export function placeSelection(root: HTMLElement, ids: string[], u: number, v: number) {
  const nodes = Array.from(root.querySelectorAll<HTMLElement>("[data-word]")).filter((n) =>
    ids.includes(n.dataset.word!),
  );
  const { l, t, r, b } = bounds(nodes),
    { width, height, top } = frame(root);
  return offsets(root, nodes, u * width - (r + l) / 2, top + v * height - (t + b) / 2);
}
function surface(root: HTMLElement, screen: Point): Point {
  const rect = root.getBoundingClientRect();
  return { x: screen.x - rect.left, y: screen.y - rect.top };
}
function clean(g: Gesture, keepPosition = false) {
  if (g.frame !== undefined) cancelAnimationFrame(g.frame);
  window.clearTimeout(g.hold);
  if (keepPosition) return;
  for (const node of g.nodes) {
    node.style.transform = "";
    delete node.dataset.moving;
  }
}
function selection(root: HTMLElement, g: Gesture) {
  const ids = new Set<string>(g.shift ? g.origin : []);
  for (const node of root.querySelectorAll<HTMLElement>("[data-word]")) {
    if (
      inside(
        { x: node.offsetLeft + node.offsetWidth / 2, y: node.offsetTop + node.offsetHeight / 2 },
        g.points,
      )
    )
      ids.add(node.dataset.word!);
  }
  return ids;
}
function destination(
  root: HTMLElement,
  g: Gesture,
  groups: Group[],
): { feedback: Feedback; action?: BoardAction } {
  const ids = g.nodes.map((node) => node.dataset.word!);
  const owner = membership(groups);
  const count = ids.length + " pop" + (ids.length > 1 ? "s" : "");
  const el = document.elementFromPoint(g.screen.x, g.screen.y);
  if (!el) return { feedback: { text: "Relâchez pour annuler" } };
  const word = el.closest<HTMLElement>("[data-word]");
  const number = Number(
    el.closest<HTMLElement>("[data-tile],[data-member]")?.dataset.tile ??
      el.closest<HTMLElement>("[data-member]")?.dataset.member,
  );
  const group = groups.find((group) => group.number === number);
  if (group) {
    const anchor = word?.dataset.word;
    const incoming = ids.filter((id) => !group.ids.includes(id));
    const target = group.number;
    const name = groupName(target);
    if (!incoming.length) {
      const valid = anchor && !ids.includes(anchor);
      const position = anchor ? group.ids.indexOf(anchor) : -1;
      const after = position > group.ids.indexOf(ids[0]!);
      return {
        feedback: {
          target,
          anchor,
          text: valid ? "Réordonner · " + name : name + " · Position inchangée",
        },
        action: valid ? { kind: "order", target, anchor, ids, after } : undefined,
      };
    }
    const transfers = incoming.filter((id) => owner.has(id)).length;
    const added = incoming.length - transfers;
    const parts = [added ? added + " à ajouter" : "", transfers ? transfers + " à transférer" : ""]
      .filter(Boolean)
      .join(" · ");
    return {
      feedback: { target, anchor, text: name + " · " + parts },
      action: { kind: "transfer", target, anchor, ids },
    };
  }
  const detached = ids.filter((id) => owner.has(id)).length;
  const point = surface(root, g.screen);
  const positions = offsets(root, g.nodes, point.x - g.start.x, point.y - g.start.y);
  if (detached) {
    const text =
      "Sortir du groupe · " +
      detached +
      " à détacher" +
      (ids.length > detached ? " · " + (ids.length - detached) + " à déplacer" : "");
    const hasSpace = Number(root.dataset.looseY) < root.clientHeight - 10;
    return {
      feedback: { exit: true, text },
      action: { kind: "detach", ids, positions: hasSpace ? positions : undefined },
    };
  }
  return { feedback: { text: "Déplacer " + count }, action: { kind: "move", positions } };
}

export function useGestures({
  movement,
  motion,
  options,
  gesture,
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
  peek,
  reading,
  freeze,
  finishLasso,
}: Tool) {
  const [feedback, show] = useState<Feedback>();
  const latest = useRef(groups);
  latest.current = groups;
  function cancel() {
    const g = gesture.current;
    if (!g) return;
    clean(g);
    gesture.current = null;
    show(undefined);
    close();
    freeze(false);
    suppress.current = g.moved;
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if (e.key === "Escape" && gesture.current) {
        e.preventDefault();
        cancel();
      }
    }
    window.addEventListener("keydown", key, true);
    window.addEventListener("blur", cancel);
    window.addEventListener("resize", cancel);
    document.addEventListener("visibilitychange", cancel);
    return () => {
      if (gesture.current) clean(gesture.current);
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("blur", cancel);
      window.removeEventListener("resize", cancel);
      document.removeEventListener("visibilitychange", cancel);
    };
  }, []);
  function down(e: Pointer<HTMLDivElement>) {
    if (
      e.button !== 0 ||
      gesture.current ||
      !e.isPrimary ||
      (e.target as Element).closest(".detail-source,.bento-title")
    )
      return;
    movement.clear();
    const word = (e.target as Element).closest<HTMLElement>("[data-word]") ?? undefined;
    const node = lasso || e.shiftKey ? undefined : word;
    if (!node && !lasso && e.pointerType === "touch") return;
    const screen = { x: e.clientX, y: e.clientY },
      start = surface(e.currentTarget, screen);
    const nodes = node
      ? selected.has(node.dataset.word!)
        ? Array.from(e.currentTarget.querySelectorAll<HTMLElement>("[data-word]")).filter((n) =>
            selected.has(n.dataset.word!),
          )
        : [node]
      : [];
    if (!node || node.dataset.word !== reading) close();
    else stay();
    const g: Gesture = {
      start,
      points: [start],
      samples: [{ ...screen, t: performance.now() }],
      node,
      nodes,
      screen,
      pointer: e.pointerId,
      shift: e.shiftKey,
      origin: new Set(selected),
      moved: false,
    };
    gesture.current = g;
    suppress.current = false;
    if (node && e.pointerType === "touch")
      g.hold = window.setTimeout(() => {
        if (gesture.current === g && !g.moved) {
          suppress.current = true;
          peek(node.dataset.word!);
        }
      }, 360);
  }
  function refresh(g: Gesture) {
    const root = board.current!;
    const current = surface(root, g.screen);
    if (g.node) {
      const dx = current.x - g.start.x,
        dy = current.y - g.start.y;
      const { vx, vy } = velocity(g.samples, performance.now());
      const stretch = motion ? Math.min(0.06, Math.hypot(vx, vy) / 10000) : 0;
      const tilt = motion ? clamp(vx * 0.002, -3, 3) : 0;
      for (const node of g.nodes) {
        node.dataset.moving = "true";
        node.style.transform =
          "translate3d(" +
          dx +
          "px," +
          dy +
          "px,0) rotate(" +
          tilt +
          "deg) scale(" +
          (1 - stretch * 0.3) +
          "," +
          (1 + stretch) +
          ")";
      }
      show(destination(root, g, latest.current).feedback);
    } else {
      const last = g.points.at(-1)!;
      if (Math.hypot(last.x - current.x, last.y - current.y) > 1.5) g.points.push(current);
      const picked = selection(root, g);
      show({
        picked,
        path: [...g.points],
        text: picked.size + " pop" + (picked.size === 1 ? " sélectionné" : "s sélectionnés"),
      });
    }
  }
  function scroll(g: Gesture) {
    if (gesture.current !== g || !viewport.current) return;
    g.frame = undefined;
    const scroller = viewport.current;
    const box = scroller.getBoundingClientRect();
    const delta =
      g.screen.y < box.top + 40
        ? g.screen.y - box.top - 40
        : g.screen.y > box.bottom - 40
          ? g.screen.y - box.bottom + 40
          : 0;
    if (!delta || g.screen.y < 0 || g.screen.y >= innerHeight) return;
    const was = scroller.scrollTop;
    const limit = Math.max(0, board.current!.clientHeight - scroller.clientHeight);
    scroller.scrollTop = clamp(was + clamp(delta * 0.32, -17, 17), 0, limit);
    if (scroller.scrollTop !== was) {
      refresh(g);
      g.frame = requestAnimationFrame(() => scroll(g));
    }
  }
  function drag(e: Pointer<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    const point = surface(e.currentTarget, { x: e.clientX, y: e.clientY });
    if (!g.moved && Math.hypot(point.x - g.start.x, point.y - g.start.y) < 6) return;
    const now = performance.now();
    if (g.node) {
      g.samples.push({ x: e.clientX, y: e.clientY, t: now });
      g.samples = g.samples.filter((p) => now - p.t < 115);
    }
    if (!g.moved) {
      if (g.node) {
        const { vx, vy } = velocity(g.samples, now);
        const area = viewport.current!.getBoundingClientRect();
        const from = relativePoint(area, g.screen.x, g.screen.y).x;
        soundMovement(options, {
          kind: "move",
          count: g.nodes.length,
          from,
          to: relativePoint(area, e.clientX + vx * 0.13, e.clientY).x,
          speed: Math.hypot(vx, vy),
        });
      }
      close();
      freeze(true);
      g.moved = true;
      clearTimeout(g.hold);
      e.currentTarget.setPointerCapture(e.pointerId);
    }
    g.shift = e.shiftKey || g.shift;
    g.screen = { x: e.clientX, y: e.clientY };
    refresh(g);
    if (g.frame === undefined) g.frame = requestAnimationFrame(() => scroll(g));
  }
  function end(e: Pointer<HTMLDivElement>) {
    const g = gesture.current;
    if (!g || g.pointer !== e.pointerId) return;
    if (
      e.type === "pointercancel" ||
      e.clientX < 0 ||
      e.clientY < 0 ||
      e.clientX >= innerWidth ||
      e.clientY >= innerHeight
    ) {
      cancel();
      return;
    }
    g.screen = { x: e.clientX, y: e.clientY };
    const root = e.currentTarget;
    const action = g.node && g.moved ? destination(root, g, latest.current).action : undefined;
    const tapped = (e.target as Element).closest<HTMLElement>("[data-word]");
    const release = action ? movement.hold(g.nodes, velocity(g.samples, performance.now())) : undefined;
    clean(g, !!release);
    gesture.current = null;
    show(undefined);
    freeze(false);
    if (!g.moved) {
      if (!tapped) select(new Set());
      else if (e.pointerType === "touch") peek(tapped.dataset.word!);
      return;
    }
    suppress.current = true;
    if (action)
      void apply(action).then((ok) => {
        if (!ok) release?.();
      });
    else if (!g.node) {
      select(selection(root, g));
      finishLasso();
    }
  }
  const handlers = {
    onPointerDown: down,
    onPointerMove: drag,
    onPointerUp: end,
    onPointerCancel: end,
    onLostPointerCapture: (e: Pointer<HTMLDivElement>) => {
      // Touch transfers implicit capture from the pressed word to the surface.
      // Ignore the word's bubbling event during that handoff.
      if (e.target !== e.currentTarget) return;
      if (gesture.current?.pointer === e.pointerId && gesture.current.moved) cancel();
    },
    onPointerLeave: (e: Pointer<HTMLDivElement>) => {
      if (gesture.current && !gesture.current.moved && e.pointerType === "mouse") cancel();
    },
  };
  return { handlers, feedback };
}
