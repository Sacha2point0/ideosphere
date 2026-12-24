import { celebrate } from "./confetti-sound";
import { installPan } from "./pan";
import { createContext, useContext, useEffect, useState, type ReactNode, type CSSProperties } from "react";
import { Hand, Keyboard, MousePointer2, Minus, Plus, PartyPopper } from "lucide-react";
import { Dialog } from "./shared";
import "./shortcuts.css";

const Zoom = createContext({
  triangle: false,
  toggle: () => {},
  help: () => {},
  percent: 100,
  adjust: (_delta: number) => {},
});
export function useZoom() {
  return useContext(Zoom).percent / 100;
}
export function ZoomBar() {
  const { percent, adjust } = useContext(Zoom);
  return (
    <div role="group" aria-label="Zoom" className="work-zoom">
      <button
        aria-label="Dézoomer"
        title="Dézoomer (−)"
        disabled={percent <= 60}
        onClick={() => adjust(-10)}
      >
        <Minus />
      </button>
      <button
        aria-label="Réinitialiser le zoom"
        title="Réinitialiser le zoom (0)"
        onClick={() => adjust(0)}
      >
        {percent} %
      </button>
      <button aria-label="Zoomer" title="Zoomer (+)" disabled={percent >= 180} onClick={() => adjust(10)}>
        <Plus />
      </button>
    </div>
  );
}
function shower() {
  celebrate();
  document.querySelectorAll(".work-confetti").forEach((el) => el.remove());
  const canvas = document.createElement("canvas");
  canvas.className = "work-confetti";
  canvas.setAttribute("aria-hidden", "true");
  const target = document.querySelector("dialog[open]") ?? document.body;
  target.append(canvas);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    canvas.remove();
    return;
  }
  const w = innerWidth,
    h = innerHeight,
    r = Math.min(devicePixelRatio, 2);
  canvas.width = w * r;
  canvas.height = h * r;
  ctx.scale(r, r);
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const palette = ["#ffdb54", "#ff6787", "#98ffe2", "#c697ff", "#ff9c4a", "#ffffff", "#537fff"];
  const pieces = Array.from({ length: calm ? 60 : 230 }, (_, i) => {
    const side = i % 2;
    return {
      side,
      delay: Math.random() * 0.24 + (i % 3 === 0 ? 0.14 : 0),
      x: Math.random(),
      y: Math.random(),
      vx: (0.14 + Math.random() * 0.58) * (side ? -1 : 1),
      vy: 0.86 + Math.random() * 0.83,
      spin: Math.random() * 15 + 4,
      size: 5 + Math.random() * 8,
      color: palette[i % palette.length]!,
    };
  });
  const start = performance.now();
  function frame(now: number) {
    const t = (now - start) / 1000;
    ctx!.clearRect(0, 0, w, h);
    for (const p of pieces) {
      const age = calm ? t : t - p.delay;
      if (age < 0) continue;
      const x = calm
        ? w * p.x
        : w * (p.side + p.vx * (1 - Math.exp(-1.6 * age))) + Math.sin(age * 5 + p.spin) * 17;
      const y = calm ? h * p.y : h * (0.88 - p.vy * age + 0.62 * age * age);
      if (y > h + 30) continue;
      ctx!.save();
      ctx!.translate(x, y);
      ctx!.rotate(calm ? p.spin : age * p.spin * 0.57);
      ctx!.scale(calm ? 1 : Math.cos(age * p.spin), 1);
      ctx!.fillStyle = p.color;
      ctx!.globalAlpha = Math.min(1, Math.max(0, calm ? 1 - t * 1.6 : 3.2 - t));
      ctx!.fillRect(-p.size * 0.4, -p.size * 0.7, p.size * 0.8, p.size * 1.4);
      ctx!.restore();
    }
    if (canvas.isConnected && t < (calm ? 0.65 : 3.2)) requestAnimationFrame(frame);
    else canvas.remove();
  }
  requestAnimationFrame(frame);
}
export function shortcut(e: KeyboardEvent, allowDialog = false) {
  return (
    !e.defaultPrevented &&
    !e.isComposing &&
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    !(
      e.target instanceof Element &&
      e.target.closest('input,textarea,select,[contenteditable="true"],[role="textbox"]')
    ) &&
    (allowDialog || !document.querySelector("dialog[open]"))
  );
}
export function WorkshopTools({
  children,
  move,
  style,
}: {
  children: ReactNode;
  move: (delta: number) => void;
  style: CSSProperties;
}) {
  const [percent, set] = useState(100),
    [triangle, toggle] = useState(false),
    [help, show] = useState(false);

  const enlarged = percent > 100;
  useEffect(() => (enlarged ? installPan() : undefined), [enlarged]);

  function adjust(delta: number) {
    set((p) => (delta ? Math.max(60, Math.min(180, p + delta)) : 100));
  }
  useEffect(() => {
    function key(e: KeyboardEvent) {
      const k = e.key.toLowerCase();
      if (!shortcut(e, k === "c" || k === "t")) return;
      if (e.shiftKey && ["ArrowRight", "ArrowLeft"].includes(e.key)) {
        if (e.repeat || document.querySelector(".sh-edit")) return;
        move(e.key === "ArrowLeft" ? -1 : 1);
      } else if (k === "+" || k === "=" || k === "-" || k === "0")
        adjust(k === "0" ? 0 : k === "-" ? -10 : 10);
      else if (e.repeat) return;
      else if (k === "c") shower();
      else if (k === "t") toggle((v) => !v);
      else if (k === "?") show(true);
      else return;
      e.preventDefault();
    }
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  });
  return (
    <Zoom.Provider
      value={{ percent, adjust, triangle, toggle: () => toggle((v) => !v), help: () => show(true) }}
    >
      <div
        className="workshop live-theme"
        data-triangle={triangle || undefined}
        style={{ ...style, "--work-zoom": percent / 100 } as CSSProperties}
      >
        {children}
        <div className="work-fallback">
          <ZoomBar />
        </div>
        {help && (
          <Dialog title="Raccourcis de l’atelier" close={() => show(false)} wide>
            <div className="work-help">
              {[
                ["G", "Regrouper les pops sélectionnés"],
                ["Maj + ← / →", "Séquence précédente ou suivante"],
                ["C", "Lancer les confettis"],
                [
                  "R",
                  "Mot-clé ou détail des pops sélectionnés. Retourner les cartes en vue Thèmes",
                ],
                [
                  "Maj + R",
                  "Voir la source et l’auteur du pop survolé ou la version rédigée du thème ouvert",
                ],
                ["L", "Activer ou quitter le lasso"],
                ["⌘ A", "Sélectionner tous les pops"],
                ["+ / −", "Zoomer ou dézoomer"],
                ["Espace + glisser", "Déplacer la vue au-delà de 100 %"],
                ["0", "Revenir à 100 %"],
                ["T", "Pointeur triangle et état du contrôle gestuel"],
                ["?", "Afficher les raccourcis"],
              ].map(([k, label]) => (
                <p key={k}>
                  {label}
                  <kbd>{k}</kbd>
                </p>
              ))}
            </div>
          </Dialog>
        )}
      </div>
    </Zoom.Provider>
  );
}
export function ToolMenu() {
  const tools = useContext(Zoom);
  return (
    <>
      <button onClick={shower}>
        <PartyPopper />
        Confettis <kbd>C</kbd>
      </button>
      <button aria-pressed={tools.triangle} data-tool="triangle" onClick={tools.toggle}>
        <MousePointer2 />
        Mode gestuelle <kbd>T</kbd>
      </button>
      <button onClick={tools.help}>
        <Keyboard />
        Raccourcis clavier <kbd>?</kbd>
      </button>
    </>
  );
}

const modes = {
  offline: "Déconnecté",
  active: "Actif",
  standby: "En veille",
  simulation: "Simulation",
  blocked: "Accès refusé",
  calibration: "Calibration",
};
type GestureState = { mode: keyof typeof modes; hands: number | null };
const absent: GestureState = { mode: "offline", hands: null };

export function GestureIndicator() {
  const { triangle } = useContext(Zoom);
  return triangle ? <HandStatus /> : null;
}

function HandStatus() {
  const [state, set] = useState<GestureState>(absent);
  useEffect(() => {
    let closed = false,
      timer: number;
    let request: AbortController;
    async function refresh() {
      request = new AbortController();
      const timeout = window.setTimeout(() => request.abort(), 1200);
      let next = absent;
      try {
        const response = await fetch("/api/gestures/status", { signal: request.signal, cache: "no-store" });
        if (response.ok) next = await response.json();
      } catch {
        // A stopped controller must never leave the active indicator on.
      } finally {
        clearTimeout(timeout);
      }
      if (closed) return;
      set((prev) => (prev.mode === next.mode && prev.hands === next.hands ? prev : next));
      timer = window.setTimeout(refresh, next.mode === "offline" ? 800 : 250);
    }
    void refresh();
    return () => {
      closed = true;
      clearTimeout(timer);
      request.abort();
    };
  }, []);
  const { mode, hands } = state;
  const count = hands === null ? "" : hands === 0 ? "Aucune main" : hands === 1 ? "1 main" : "2 mains";
  return (
    <div
      className="gesture-status"
      role="status"
      aria-atomic="true"
      data-mode={mode}
      data-tracking={mode === "active" && !!hands ? "true" : undefined}
      title={
        mode === "offline"
          ? "Lancez le contrôleur gestuel sur ce Mac"
          : mode === "blocked"
            ? "Autorisez le contrôle dans les réglages Accessibilité du Mac"
            : "Contrôle gestuel · " + modes[mode] + " · " + count
      }
    >
      <Hand aria-hidden="true" />
      {hands === 2 && <Hand aria-hidden="true" />}
      <span>
        <b>{modes[mode]}</b>
        {count && <small>{count}</small>}
      </span>
    </div>
  );
}
