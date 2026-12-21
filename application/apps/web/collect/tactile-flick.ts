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

// Limit only the rendered displacement. A long swipe on a short screen
// still uses the full measured distance for arming and release.
export function dragOffset(y: number, center: number, height: number) {
  // Reserve room for the tilted card itself, even above a virtual keyboard.
  const travel = Math.max(12, center - Math.max(70, 0.46 * height + 12));
  const free = travel * 0.55;
  if (-y <= free) return y;
  return -free - (travel - free) * Math.tanh((-y - free) / (travel - free));
}

// Keep the vanishing point inside the visible screen. The speed of a
// fast flick can shorten the flight, but never skip its last frames.
export function flightTarget(
  center: number,
  x: number,
  y: number,
  vx: number,
  vy: number,
  width: number,
) {
  const endY = Math.min(y - 16, 26 - center);
  const duration = clamp(280 + (y - endY) * 0.42 - Math.min(110, Math.max(0, -vy) * 0.06), 260, 490);
  const drift = clamp(vx * 0.075, -width * 0.16, width * 0.16);
  return { x: clamp(x + drift, -width * 0.36, width * 0.36), y: endY, duration };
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
  let centerAtPress = 0,
    heightAtPress = 0;
  let sx = 0,
    sy = 0,
    gx = 0,
    gy = 0,
    raf = 0;
  let pointer: number | undefined;
  let points: Sample[] = [];
  let flight: Animation | undefined;
  let returning: Animation | undefined;
  function paint() {
    const stretch = clamp(Math.hypot(vx, vy) / 10000, 0, 0.2);
    const offsetY = dragOffset(y, centerAtPress, heightAtPress);
    card.style.transform = `translate3d(${x}px,${offsetY}px,0) perspective(850px) rotateZ(${r}deg) rotateX(${rx}deg) rotateY(${ry}deg) scale(${s * (1 - stretch * 0.3)},${s * (1 + stretch)})`;
    card.style.boxShadow = `${-ry * 0.55}px ${10 + Math.abs(rx) * 0.5}px ${24 + (1 - s) * 50}px var(--flick-shadow)`;
    stage.style.setProperty("--glow", String(clamp(Math.hypot(x, y) / 140, 0, 0.8)));
  }
  function reset() {
    cancelAnimationFrame(raf);
    returning?.cancel();
    flight?.cancel();
    flight = undefined;
    for (const prop of ["left", "top", "width", "height"]) card.style.removeProperty(prop);
    pointer = undefined;
    points = [];
    x = y = vx = vy = r = rx = ry = vr = 0;
    s = 1;
    delete stage.dataset.phase;
    stage.removeAttribute("data-armed");
    stage.style.removeProperty("--glow");
    card.style.removeProperty("transform");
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
    if (pointer !== undefined || !e.isPrimary || e.button !== 0 || flight) return;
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
    const origin = stage.getBoundingClientRect();
    heightAtPress = origin.height;
    centerAtPress = origin.top + origin.height / 2 - (window.visualViewport?.offsetTop ?? 0);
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
    ({ vx, vy } = velocity(points, performance.now()));
    if (!cancelled && stage.dataset.phase === "drag" && shouldLaunch(y, vy)) return true;
    stage.removeAttribute("data-armed");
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
    // Freeze the original box before readOnly can dismiss the software
    // keyboard. The flex stage stays in flow and reserves the next card.
    const rect = stage.getBoundingClientRect();
    const center = rect.top + rect.height / 2 - (window.visualViewport?.offsetTop ?? 0);
    const target = flightTarget(
      center,
      x,
      dragOffset(y, centerAtPress, heightAtPress),
      vx,
      vy,
      rect.width,
    );
    const start =
      card.style.transform ||
      "translate3d(0,0,0) perspective(850px) rotateZ(0deg) rotateX(0deg) rotateY(0deg) scale(1,1)";
    const tilt = r + clamp(vx * 0.012, -14, 14);
    const end = `translate3d(${target.x}px,${target.y}px,0) perspective(850px) rotateZ(${tilt}deg) rotateX(-30deg) rotateY(0deg) scale(.055,.055)`;
    stage.dataset.phase = "flight";
    Object.assign(card.style, {
      left: rect.left + "px",
      top: rect.top + "px",
      width: rect.width + "px",
      height: rect.height + "px",
    });
    flight = card.animate(
      [
        { transform: start, opacity: 1 },
        { offset: 0.62, opacity: 0.98 },
        { transform: end, opacity: 0 },
      ],
      { duration: target.duration, easing: "cubic-bezier(.27,.38,.55,1)", fill: "forwards" },
    );
    // Stay invisible until the server confirms, including on slow networks.
    // Cancellation on unmount or a network error also settles the wait.
    return flight.finished.then(
      () => undefined,
      () => undefined,
    );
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
