const { test } = require("node:test");
const assert = require("node:assert/strict");
const { followKeyboard } = require("../apps/web/collect/writing-viewport.ts");

function fixture(t) {
  const view = Object.assign(new EventTarget(), { height: 728, offsetTop: 0, scale: 1 });
  const queued = new Map();
  let next = 0;
  const enqueue = (fn) => {
    queued.set(++next, fn);
    return next;
  };
  const cancel = (id) => queued.delete(id);
  const win = Object.assign(new EventTarget(), {
    visualViewport: view,
    innerHeight: 728,
    matchMedia: () => ({ matches: true }),
    setTimeout: enqueue,
    clearTimeout: cancel,
  });
  const props = new Map(),
    flags = new Set();
  const page = {
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) },
    setAttribute: (k) => flags.add(k),
    removeAttribute: (k) => flags.delete(k),
    toggleAttribute: (k, on) => (on ? flags.add(k) : flags.delete(k)),
  };
  const panel = {
    scrollTop: 0,
    getBoundingClientRect: () => ({ top: view.offsetTop, bottom: view.offsetTop + view.height }),
  };
  const editor = Object.assign(new EventTarget(), {
    form: {
      parentElement: panel,
      getBoundingClientRect: () => ({
        top: view.offsetTop + 40,
        bottom: view.offsetTop + view.height - 8,
      }),
    },
  });
  Object.assign(globalThis, {
    window: win,
    document: { activeElement: editor },
    requestAnimationFrame: enqueue,
    cancelAnimationFrame: cancel,
  });
  t.after(() => {
    for (const key of ["window", "document", "requestAnimationFrame", "cancelAnimationFrame"])
      delete globalThis[key];
  });
  const stop = followKeyboard(page, editor);
  function event(target, kind) {
    target.dispatchEvent(new Event(kind));
    for (const [id, fn] of queued) {
      queued.delete(id);
      fn();
    }
  }
  return { view, win, page, editor, props, flags, panel, event, stop };
}

test("iPhone : le décalage tardif du clavier est suivi sans faire défiler le document", (t) => {
  const { view, props, flags, panel, event, stop } = fixture(t);
  view.height = 344;
  event(view, "resize");
  assert.ok(flags.has("data-compact-writing"));
  assert.equal(props.get("--usable-height"), "344px");
  assert.equal(props.get("--visible-top"), "0px");
  view.offsetTop = 161;
  event(view, "scroll");
  assert.equal(props.get("--visible-top"), "161px");
  assert.equal(panel.scrollTop, 0);
  view.height = 728;
  view.offsetTop = 0;
  event(view, "resize");
  assert.equal(flags.size, 0);
  assert.equal(props.size, 0);
  stop();
  view.height = 344;
  event(view, "resize");
  assert.equal(props.size, 0);
});

test("Sur un écran très court, seule la zone du formulaire défile et le zoom reste libre", (t) => {
  const { view, editor, props, panel, event, stop } = fixture(t);
  view.height = 286;
  view.offsetTop = 220;
  editor.form.getBoundingClientRect = () => ({
    top: 334 - panel.scrollTop,
    bottom: 532 - panel.scrollTop,
  });
  event(view, "resize");
  assert.equal(panel.scrollTop, 34);
  view.scale = 1.5;
  view.offsetTop = 290;
  event(view, "scroll");
  assert.equal(props.get("--visible-top"), "220px");
  assert.equal(panel.scrollTop, 34);
  stop();
  assert.equal(props.size, 0);
});
