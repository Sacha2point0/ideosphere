// Motion model from the supplied Tactile Flick prototype. Distances are CSS
// pixels and velocities are measured over the final 115 ms of the gesture.
type Sample = { x: number; y: number; t: number };
const clamp = (n: number, min: number, max: number) => Math.max(min, Math.min(n, max));
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function velocity(points: Sample[], now: number) {
  const last = points.at(-1);
  if (!last || now - last.t > 100) return { vx: 0, vy: 0 };
  const first = points.find((p) => last.t - p.t < 115)!;
  const seconds = Math.max(0.012, (last.t - first.t) / 1000);
  return { vx: (last.x - first.x) / seconds, vy: (last.y - first.y) / seconds };
}
export function shouldLaunch(y: number, vy: number) {
  return y < -125 || (y < -22 && vy < -450);
}

export function tactileFlick(card: HTMLElement) {
  const stage = card.parentElement!;
  const editor = card.querySelector("textarea")!;
  let x = 0,
    y = 0,
    vx = 0,
    vy = 0,
    r = 0,
    rx = 0,
    ry = 0,
    s = 1,
    vr = 0;
  let sx = 0,
    sy = 0,
    gx = 0,
    gy = 0,
    raf = 0;
  let pointer: number | undefined;
  let points: Sample[] = [];
  let finishFlight: (() => void) | undefined;
  let returning: Animation | undefined;
  function paint(opacity = 1) {
    const stretch = clamp(Math.hypot(vx, vy) / 10000, 0, 0.2);
    card.style.transform = `translate3d(${x}px,${y}px,0) rotateZ(${r}deg) rotateX(${rx}deg) rotateY(${ry}deg) scale(${s * (1 - stretch * 0.3)},${s * (1 + stretch)})`;
    card.style.opacity = String(opacity);
    card.style.boxShadow = `${-ry * 0.55}px ${10 + Math.abs(rx) * 0.5}px ${24 + (1 - s) * 50}px var(--flick-shadow)`;
    stage.style.setProperty("--glow", String(clamp(Math.hypot(x, y) / 140, 0, 0.8) * opacity));
  }
  function reset() {
    cancelAnimationFrame(raf);
    returning?.cancel();
    finishFlight?.();
    finishFlight = undefined;
    pointer = undefined;
    points = [];
    x = y = vx = vy = r = rx = ry = vr = 0;
    s = 1;
    delete stage.dataset.phase;
    stage.removeAttribute("data-armed");
    stage.style.removeProperty("--glow");
    card.style.removeProperty("transform");
    card.style.removeProperty("opacity");
    card.style.removeProperty("box-shadow");
  }
  function spring() {
    if (reduced()) {
      reset();
      return;
    }
    stage.dataset.phase = "spring";
    let previous = performance.now();
    function step(now: number) {
      const dt = clamp((now - previous) / 1000, 0, 0.025);
      previous = now;
      vx += (-190 * x - 17 * vx) * dt;
      vy += (-190 * y - 17 * vy) * dt;
      x += vx * dt;
      y += vy * dt;
      vr += (-210 * r - 19 * vr) * dt;
      r += vr * dt;
      rx *= Math.exp(-9 * dt);
      ry *= Math.exp(-9 * dt);
      s += (1 - s) * Math.min(1, 10 * dt);
      paint();
      const energy =
        Math.abs(x) +
        Math.abs(y) +
        Math.abs(vx) +
        Math.abs(vy) +
        Math.abs(r) +
        Math.abs(vr) +
        Math.abs(rx) +
        Math.abs(ry) +
        100 * Math.abs(1 - s);
      if (energy > 1.3) raf = requestAnimationFrame(step);
      else reset();
    }
    raf = requestAnimationFrame(step);
  }
  function press(e: PointerEvent) {
    if (pointer !== undefined || !e.isPrimary || e.button !== 0 || finishFlight) return;
    // Leave selection and scrolling to the editor. Its lower grip always
    // remains draggable, including while a long contribution is being edited.
    if (
      e.target === editor &&
      (editor.scrollHeight > editor.clientHeight + 1 ||
        editor.selectionStart !== editor.selectionEnd ||
        (e.pointerType === "mouse" && document.activeElement === editor))
    )
      return;
    cancelAnimationFrame(raf);
    returning?.cancel();
    pointer = e.pointerId;
    vx = vy = 0;
    const rect = card.getBoundingClientRect();
    gx = clamp((e.clientX - rect.left - rect.width / 2) / (rect.width / 2), -1, 1);
    gy = clamp((e.clientY - rect.top - rect.height / 2) / (rect.height / 2), -1, 1);
    sx = e.clientX - x;
    sy = e.clientY - y;
    points = [{ x, y, t: performance.now() }];
    (e.target === editor ? editor : card).setPointerCapture(e.pointerId);
  }
  function drag(e: PointerEvent) {
    if (pointer !== e.pointerId) return;
    x = e.clientX - sx;
    y = e.clientY - sy;
    const dist = Math.hypot(x, y);
    if (dist < 5 && stage.dataset.phase !== "drag") return;
    const t = performance.now();
    points.push({ x, y, t });
    points = points.filter((p) => t - p.t < 115);
    ({ vx, vy } = velocity(points, t));
    stage.dataset.phase = "drag";
    // This cue stays true even if the user pauses before releasing. A short
    // flick is evaluated from its velocity only at the instant of release.
    stage.toggleAttribute("data-armed", shouldLaunch(y, 0));
    if (reduced()) return;
    s = 1 - clamp(dist / 680, 0, 0.29);
    r = clamp(x * 0.045 + y * gx * 0.15 - x * gy * 0.09, -24, 24);
    rx = clamp(-y * 0.17 + gy * dist * 0.035, -30, 30);
    ry = clamp(x * 0.18 + gx * dist * 0.05, -30, 30);
    paint();
  }
  function release(id: number, cancelled = false) {
    if (pointer !== id) return false;
    pointer = undefined;
    stage.removeAttribute("data-armed");
    ({ vx, vy } = velocity(points, performance.now()));
    if (!cancelled && stage.dataset.phase === "drag" && shouldLaunch(y, vy)) return true;
    if (cancelled) vx = vy = 0;
    if (stage.dataset.phase) spring();
    else reset();
    return false;
  }
  function launch(gesture: boolean) {
    cancelAnimationFrame(raf);
    if (!gesture) {
      reset();
      vy = -950;
      vx = 100;
    }
    if (reduced() || document.hidden) {
      reset();
      return Promise.resolve();
    }
    stage.dataset.phase = "flight";
    const origin = stage.getBoundingClientRect();
    vy = Math.min(-380, vy);
    vx = clamp(vx, -2200, 2200);
    vr = clamp(vx * 0.03 - r * 0.5, -85, 85);
    let previous = performance.now(),
      time = 0;
    return new Promise<void>((resolve) => {
      finishFlight = resolve;
      function step(now: number) {
        const dt = clamp((now - previous) / 1000, 0, 0.033);
        previous = now;
        time += dt;
        const friction = Math.exp(-1.3 * dt);
        vx *= friction;
        vy = vy * friction - 650 * dt;
        x += vx * dt;
        y += vy * dt;
        r += vr * dt;
        rx += (-32 - rx) * dt * 3;
        ry *= Math.exp(-3 * dt);
        s += (0.62 - s) * dt * 3.5;
        const center = origin.top + origin.height / 2 + y - (window.visualViewport?.offsetTop ?? 0);
        const opacity = clamp((center + 80) / 145, 0, 1);
        paint(opacity);
        if (opacity > 0 && Math.abs(x) < innerWidth + 180 && time < 3) raf = requestAnimationFrame(step);
        else {
          paint(0);
          finishFlight = undefined;
          resolve();
        }
      }
      raf = requestAnimationFrame(step);
    });
  }
  function restore(sent: boolean) {
    reset();
    if (!reduced() && !document.hidden) {
      returning = card.animate(
        [
          {
            opacity: 0,
            transform: sent ? "translateY(12px) scale(.96)" : "translateY(-28px) scale(.93)",
          },
          { opacity: 1, transform: "none" },
        ],
        { duration: sent ? 205 : 260, easing: "cubic-bezier(.2,.8,.24,1)" },
      );
    }
  }
  function syncScroll() {
    editor.style.touchAction = editor.scrollHeight > editor.clientHeight + 1 ? "pan-y" : "none";
  }
  function visibility() {
    if (document.hidden) reset();
  }
  document.addEventListener("visibilitychange", visibility);
  const resize = new ResizeObserver(syncScroll);
  resize.observe(editor);
  return {
    press,
    drag,
    release,
    launch,
    restore,
    syncScroll,
    dispose() {
      resize.disconnect();
      document.removeEventListener("visibilitychange", visibility);
      reset();
    },
  };
}
