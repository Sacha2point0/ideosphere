// The keyboard can change height and pan the view in two separate steps.
// Keep the document stationary. A fixed scroller tracks the visible window,
// while the textarea keeps its own native scroll position and selection.
export function followKeyboard(page: HTMLElement, editor: HTMLTextAreaElement) {
  const view = window.visualViewport;
  const panel = editor.form?.parentElement;
  if (!view || !panel) return;
  let frame = 0;
  let settled = 0;

  const reset = () => {
    page.removeAttribute("data-keyboard");
    page.removeAttribute("data-compact-writing");
    page.style.removeProperty("--visible-top");
    page.style.removeProperty("--usable-height");
  };

  const fit = () => {
    // Let the browser pan freely during pinch zoom.
    if (Math.abs(view.scale - 1) > 0.01 || view.height <= 0) return;
    const editing = document.activeElement === editor;
    const keyboard =
      window.innerHeight - view.height > 100 ||
      (editing && view.height < 480 && window.matchMedia("(pointer: coarse)").matches);
    if (!keyboard) {
      reset();
      return;
    }
    page.setAttribute("data-keyboard", "");
    page.toggleAttribute("data-compact-writing", view.height < 400);
    page.style.setProperty("--visible-top", Math.max(0, view.offsetTop) + "px");
    page.style.setProperty("--usable-height", view.height + "px");

    // A long question can still require scrolling. Move just the panel,
    // keeping the beginning of the editor in sight on very short screens.
    const form = editor.form;
    if (!editing || !form) return;
    const bounds = panel.getBoundingClientRect();
    const box = form.getBoundingClientRect();
    const top = box.top - bounds.top - 4;
    const bottom = box.bottom - bounds.bottom + 8;
    if (top < -1 || bottom > 1) panel.scrollTop += Math.min(top, bottom);
  };

  const schedule = () => {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(fit);
  };
  const settle = () => {
    schedule();
    // WebKit can finish centering the caret after the last resize event.
    window.clearTimeout(settled);
    settled = window.setTimeout(schedule, 420);
  };
  fit();
  view.addEventListener("resize", settle);
  view.addEventListener("scroll", schedule);
  window.addEventListener("resize", settle);
  window.addEventListener("scroll", schedule);
  window.addEventListener("pageshow", settle);
  editor.addEventListener("focus", settle);
  editor.addEventListener("blur", settle);
  return () => {
    view.removeEventListener("resize", settle);
    view.removeEventListener("scroll", schedule);
    window.removeEventListener("resize", settle);
    window.removeEventListener("scroll", schedule);
    window.removeEventListener("pageshow", settle);
    editor.removeEventListener("focus", settle);
    editor.removeEventListener("blur", settle);
    window.clearTimeout(settled);
    cancelAnimationFrame(frame);
    reset();
  };
}
