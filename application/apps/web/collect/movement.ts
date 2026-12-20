import type { Options } from "./arrival";
import { soundMovement } from "./movement-sound";
import {
  type boardState,
  changeOfBoard,
  delta,
  landingFrames,
  type Momentum,
  type Change,
} from "./movement-model";
import { waveCenter } from "./spatial";

// Capture the rendered positions, including any interrupted flight, before
// changing layout. Never cancel a flight for a duplicate socket/HTTP snapshot.
type State = ReturnType<typeof boardState>;
type Origin = { node: HTMLElement; id: string; from: DOMRect; source: boolean };
type Flight = Origin & { to: DOMRect };
type Hold = { ids: Set<string>; momentum: Momentum; release: () => void };
const resting = "translate3d(0,0,0) scale(1)";
const transform = (x: number, y: number, sx: number, sy = sx) =>
  "translate3d(" + x + "px," + y + "px,0) scale(" + sx + "," + sy + ")";

export class BoardMovement {
  private state?: State;
  private running = new Set<Animation>();
  private hand?: Hold;
  private tileOrigins?: Map<string, DOMRect>;

  private animate(
    node: HTMLElement,
    frames: Keyframe[],
    timing: KeyframeAnimationOptions,
    focus = false,
  ) {
    const animation = node.animate(frames, { ...timing, fill: "backwards" });
    if (focus) node.dataset.flying = "true";
    this.running.add(animation);
    animation.onfinish = animation.oncancel = () => {
      if (!this.running.delete(animation)) return;
      if (focus) delete node.dataset.flying;
    };
  }
  get busy() {
    return this.running.size > 0;
  }
  clear() {
    this.hand?.release();
    for (const animation of this.running) {
      const node = (animation.effect as KeyframeEffect).target;
      if (node instanceof HTMLElement) delete node.dataset.flying;
      animation.cancel();
    }
    this.running.clear();
    this.tileOrigins = undefined;
  }

  // Keep the drop under the pointer until the server confirms the new layout.
  // An error, cancelled merge or unchanged order must release it too.
  hold(nodes: HTMLElement[], momentum: Momentum) {
    this.hand?.release();
    const timer = window.setTimeout(() => release(), 1500);
    const release = () => {
      if (this.hand?.release !== release) return;
      clearTimeout(timer);
      this.hand = undefined;
      for (const node of nodes) {
        node.style.transform = "";
        delete node.dataset.moving;
      }
    };
    this.hand = { ids: new Set(nodes.map((n) => n.dataset.word!)), momentum, release };
    return release;
  }

  before(root: HTMLElement, state: State, motion: boolean, options: Options) {
    const previous = this.state;
    const change = changeOfBoard(previous, state);
    this.state = state;
    if (!motion && this.running.size) this.clear();
    if (!change || document.hidden) return;
    const elements = root.querySelectorAll<HTMLElement>("[data-word],.detail-source");
    const start: Origin[] = [];
    for (const node of elements) {
      const id = node.dataset.word ?? (node.previousElementSibling as HTMLElement)?.dataset.word;
      if (!id || !previous?.slots.has(id)) continue;
      start.push({ node, id, from: node.getBoundingClientRect(), source: !node.dataset.word });
    }
    const tiles = Array.from(root.querySelectorAll<HTMLElement>("[data-tile],.loose-heading"));
    const origins = new Map(tiles.map((el) => [el.dataset.tile ?? "loose", el.getBoundingClientRect()]));
    const hand = this.hand;
    this.clear();
    if (motion) this.tileOrigins = origins;
    return () => {
      // If the facilitator selected words lower down a scrolling board,
      // carry them into view with their block instead of landing offscreen.
      if (change.kind === "group") {
        const first = start.find((s) => !s.source && change.focus.has(s.id))?.node;
        const viewport = root.parentElement!;
        if (
          first &&
          (first.offsetTop + first.offsetHeight < viewport.scrollTop ||
            first.offsetTop > viewport.scrollTop + viewport.clientHeight)
        ) {
          viewport.scrollTop = Math.max(0, first.offsetTop - viewport.clientHeight / 3);
        }
      }
      const flights = start.map((item) => ({ ...item, to: item.node.getBoundingClientRect() }));
      const subjects = flights.filter(({ id, source, from, to }) => {
        if (source) return false;
        const { dx, dy, sx, sy } = delta(from, to);
        const moved = Math.hypot(dx, dy) > 2 || Math.abs(sx - 1) + Math.abs(sy - 1) > 0.03;
        return change.focus.size ? change.focus.has(id) && (moved || change.kind === "group") : moved;
      });
      if (!hand && subjects.length) {
        const area = root.parentElement!.getBoundingClientRect();
        soundMovement(options, {
          kind: change.kind,
          count: subjects.length,
          from: waveCenter(
            area,
            subjects.map((s) => s.from),
          )?.x,
          to: waveCenter(
            area,
            subjects.map((s) => s.to),
          )?.x,
          reduced: !motion,
        });
      }
      if (!motion) return;
      const order = new Map([...change.focus].map((id, i) => [id, i]));
      for (const [i, flight] of flights.entries())
        this.travel(
          flight,
          change,
          i,
          order.get(flight.id),
          hand?.ids.has(flight.id) ? hand.momentum : undefined,
          !!state.generation,
        );
    };
  }

  private travel(
    flight: Flight,
    change: Change,
    i: number,
    order: number | undefined,
    momentum: Momentum | undefined,
    forward: boolean,
  ) {
    const { node, from, to } = flight;
    if (!to.width || !from.width || !to.height || !from.height) return;
    const d = delta(from, to);
    const { dx, dy, sx, sy } = d;
    const distance = Math.hypot(dx, dy);
    if (distance < 1 && Math.abs(sx - 1) + Math.abs(sy - 1) < 0.02 && change.kind !== "group") return;
    if (order !== undefined) {
      const group = change.kind === "group";
      const delay = group ? Math.min(order * 38, (100 * order) / Math.max(1, change.focus.size - 1)) : 0;
      this.animate(
        node,
        landingFrames(d, order + 1, momentum),
        { duration: group ? 640 : 435, delay },
        true,
      );
      return;
    }
    if (change.kind === "group" && distance <= 55 && !node.dataset.member) {
      this.animate(
        node,
        [
          { transform: transform(dx, dy, sx, sy), opacity: 1 },
          { opacity: 0.11, offset: 0.21 },
          { opacity: 0.11, offset: 0.72 },
          { transform: resting, opacity: 1 },
        ],
        { duration: 500, easing: "linear" },
      );
      return;
    }
    if (distance < 2 && Math.abs(sx - 1) + Math.abs(sy - 1) < 0.02) return;
    if (change.kind === "cloud") {
      const wave = Math.min(45, distance * 0.065) * Math.sin((i + 1) * 0.93);
      this.animate(
        node,
        [
          { transform: transform(dx, dy, sx, sy), opacity: 1 },
          {
            transform: transform(dx * 0.46 + wave * 0.5, dy * 0.46 + wave, 0.73),
            opacity: 0.37,
            offset: 0.49,
          },
          { transform: resting, opacity: 1 },
        ],
        {
          duration: forward ? 1190 : 810,
          delay: ((i * 43) % 17) * 10,
          easing: "cubic-bezier(.39,.02,.18,1)",
        },
      );
    } else if (distance > 55 && !node.dataset.member) {
      // A dense cloud can cross itself. Give moving members the foreground
      // while the loose words travel quietly between the two layouts.
      this.animate(
        node,
        [
          { transform: transform(dx, dy, sx, sy), opacity: 1 },
          {
            transform: transform(dx * 0.975, dy * 0.975, sx * 0.93, sy * 0.93),
            opacity: 0.09,
            offset: 0.21,
          },
          { transform: transform(dx * 0.51, dy * 0.51, 0.75), opacity: 0.025, offset: 0.47 },
          { transform: transform(dx * 0.018, dy * 0.018, 0.93), opacity: 0.08, offset: 0.72 },
          { transform: resting, opacity: 1 },
        ],
        { duration: 500, easing: "linear" },
      );
    } else {
      this.animate(node, [{ transform: transform(dx, dy, sx, sy) }, { transform: resting }], {
        duration: 440,
        easing: "cubic-bezier(.36,.03,.18,1)",
      });
    }
  }

  // Tile geometry is committed by React just after the word layout.
  tiles(root: HTMLElement) {
    const origins = this.tileOrigins;
    this.tileOrigins = undefined;
    if (!origins) return;
    const rects = Array.from(
      root.querySelectorAll<HTMLElement>("[data-tile],.loose-heading"),
      (node) => ({
        node,
        from: origins.get(node.dataset.tile ?? "loose"),
        to: node.getBoundingClientRect(),
      }),
    );
    for (const { node, from, to } of rects) {
      if (!from) {
        this.animate(
          node,
          [
            { opacity: 0, transform: "scale(.92)" },
            { opacity: 1, transform: "scale(1)" },
          ],
          { delay: 85, duration: 450, easing: "cubic-bezier(.18,.72,.24,1)" },
        );
      } else {
        const { dx, dy, sx, sy } = delta(from, to);
        if (Math.hypot(dx, dy) < 1 && Math.abs(sx - 1) + Math.abs(sy - 1) < 0.01) continue;
        this.animate(node, [{ transform: transform(dx, dy, sx, sy) }, { transform: resting }], {
          duration: 440,
          easing: "cubic-bezier(.36,.03,.18,1)",
        });
      }
    }
  }
}
