// Intercept the press before the lasso, pop drag or carousel can claim it.
const surface = ".space,.theme-deck,.theme-list,.mind-scroll,.theme-empty,.sequence-screen";
const excluded =
  "input,textarea,select,[contenteditable=true],[role=textbox],dialog,.host-footer,.vote-actions,.sh-bar,.work-zoom";

export function installPan() {
  let held = false,
    swallowClick = false;
  let drag: { el: HTMLElement; id: number; x: number; y: number; left: number; top: number } | undefined;
  const root = document.documentElement;
  function cursor() {
    if (drag || held) root.dataset.workPan = drag ? "drag" : "ready";
    else delete root.dataset.workPan;
  }
  function key(e: KeyboardEvent) {
    if (e.key !== " ") return;
    if (e.type === "keyup") held = false;
    else {
      if (
        e.metaKey ||
        e.ctrlKey ||
        e.altKey ||
        e.isComposing ||
        document.querySelector("dialog[open]") ||
        (e.target instanceof Element &&
          e.target.closest("input,textarea,select,[contenteditable=true],[role=textbox]"))
      )
        return;
      e.preventDefault();
      held = true;
    }
    cursor();
  }
  function down(e: PointerEvent) {
    swallowClick = false;
    if (!held || drag || e.button !== 0 || !(e.target instanceof Element) || e.target.closest(excluded))
      return;
    const el = e.target.closest<HTMLElement>(surface);
    if (!el || !el.closest(".workshop")) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    drag = { el, id: e.pointerId, x: e.clientX, y: e.clientY, left: el.scrollLeft, top: el.scrollTop };
    if (e.isTrusted) el.setPointerCapture(e.pointerId);
    cursor();
  }
  function move(e: PointerEvent) {
    if (!drag || e.pointerId !== drag.id) return;
    e.stopImmediatePropagation();
    drag.el.scrollLeft = drag.left + drag.x - e.clientX;
    drag.el.scrollTop = drag.top + drag.y - e.clientY;
  }
  function end(e?: PointerEvent) {
    if (e && (!drag || drag.id !== e.pointerId)) return;
    e?.stopImmediatePropagation();
    swallowClick = e?.type === "pointerup";
    if (drag?.el.hasPointerCapture(drag.id)) drag.el.releasePointerCapture(drag.id);
    drag = undefined;
    cursor();
  }
  function reset() {
    held = false;
    end();
  }
  function click(e: MouseEvent) {
    if (!swallowClick || !e.detail) return;
    swallowClick = false;
    e.preventDefault();
    e.stopImmediatePropagation();
  }
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  window.addEventListener("keydown", key, options);
  window.addEventListener("keyup", key, options);
  window.addEventListener("pointerdown", down, options);
  window.addEventListener("pointermove", move, options);
  window.addEventListener("pointerup", end, options);
  window.addEventListener("pointercancel", end, options);
  window.addEventListener("lostpointercapture", end, options);
  window.addEventListener("click", click, options);
  window.addEventListener("blur", reset, options);
  return () => {
    controller.abort();
    reset();
  };
}
