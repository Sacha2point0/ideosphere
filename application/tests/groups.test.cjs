const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { apply, initialSession, publishKeywords } = require("../dist/apps/api/collect-domain");
const { hostBoard } = require("../dist/apps/api/groups");
const { command } = require("../dist/packages/contracts/collect");
const { original } = require("../dist/packages/contracts");
const { bentoLayout } = require("../apps/web/collect/bento-layout.ts");
const { guestPath } = require("../dist/apps/api/live");

function example(n = 8) {
  const data = initialSession(
    { name: "Démo", theme: original, revision: 1 },
    { title: "Atelier", question: "Quelles idées ?", minutes: 0 },
    true,
  );
  const run = (cmd) => apply(data, command.parse(cmd), { id: "host", name: "Alex" });
  let serial = 0;
  const write = () => {
    const { id } = run({
      type: "write",
      text: "Proposition " + ++serial,
      requestId: serial.toString(16).padStart(32, "0"),
    });
    publishKeywords(data, new Map([[id, "Temps"]]));
    return id;
  };
  const ids = Array.from({ length: n }, write);
  const state = () => hostBoard(data.board);
  const change = (action, confirmed = false, version = state().version) =>
    run({ type: "structure", action, version, confirmed });
  const group = (...ids) => change({ kind: "group", ids });
  const undo = () => change({ kind: "undo" });
  return { data, run, write, ids, state, change, group, undo };
}

test("Détail • un seul bouton pour une sélection simple, mixte, groupée ou complète", () => {
  const { data, run, ids, group, state } = example(5);
  group(ids[0], ids[1]);
  const board = state();
  const toggle = (...ids) => run({ type: "read", ids, detail: "toggle" });
  const visible = () => data.pops.filter((p) => p.detail).map((p) => p.id);
  toggle(ids[4]);
  assert.deepEqual(visible(), [ids[4]]);
  toggle(ids[0]);
  toggle(...ids.slice(0, 3));
  assert.deepEqual(visible(), [ids[0], ids[1], ids[2], ids[4]]);
  toggle(...ids.slice(0, 3));
  assert.deepEqual(visible(), [ids[4]]);
  toggle(...ids);
  assert.deepEqual(visible(), ids);
  toggle(...ids);
  assert.deepEqual(visible(), []);
  assert.deepEqual(state(), board);
});

test("Un déplacement et un regroupement sont des actions distinctes, chacune réversible en un geste", () => {
  const { data, ids, state, change, group, undo, write, run } = example();
  const positions = ids.slice(0, 4).map((id, i) => ({ id, x: 0.12 * i, y: 0.25 }));
  change({ kind: "move", positions });
  assert.deepEqual(state().groups, []);
  const version = state().version;
  const newcomer = write();
  change({ kind: "group", ids: ids.slice(0, 4) }, false, version);
  const [first] = state().groups;
  assert.deepEqual(first.ids, ids.slice(0, 4));
  assert.equal(first.links.length, 3);
  assert(!first.ids.includes(newcomer));
  run({ type: "read", ids: [ids[0]], detail: true });
  undo();
  assert.deepEqual(state().groups, []);
  assert.deepEqual(data.pops[2].position, { x: 0.24, y: 0.25 });
  undo();
  assert.equal(data.pops[2].position, undefined);
  assert.equal(data.pops[0].detail, true);
  assert.equal(data.pops.at(-1).id, newcomer);
  group(ids[1], ids[2]);
  assert.equal(state().groups[0].number, 2);
  assert.throws(() => change({ kind: "move", positions }), /destination/);
});

test("Le départ d’un pivot rétablit le strict minimum de liens et le dernier membre d’un duo redevient isolé", () => {
  const {
    ids: [a, b, c, d, e],
    group,
    state,
    change,
    undo,
  } = example();
  group(a, b, c, d, e);
  change({ kind: "link", ids: [c, d] });
  const start = structuredClone(state().groups);
  change({ kind: "detach", ids: [a], positions: [{ id: a, x: 0.2, y: 0.4 }] });
  const [rest] = state().groups;
  assert.deepEqual(rest.ids, [b, c, d, e]);
  assert.equal(rest.links.length, 3);
  assert.deepEqual(state().repaired, [
    [b, c],
    [b, e],
  ]);
  undo();
  assert.deepEqual(state().groups, start);
  change({ kind: "detach", ids: [a, b, c] });
  assert.deepEqual(state().groups[0].ids, [d, e]);
  change({ kind: "detach", ids: [d] });
  assert.deepEqual(state().groups, []);
  undo();
  assert.deepEqual(state().groups[0].links, [[d, e]]);
});

test("Un transfert mixte ne duplique pas la cible et son annulation conserve les textes, formats et sources", () => {
  const {
    data,
    ids: [a, b, c, d, e, f, g, h],
    group,
    state,
    change,
    undo,
    run,
  } = example();
  group(a, b, c);
  group(d, e, f);
  const before = structuredClone(state().groups);
  change({ kind: "transfer", target: 2, ids: [a, d, g, h], anchor: f });
  const [one, two] = state().groups;
  assert.deepEqual(one.ids, [b, c]);
  assert.deepEqual(one.links, [[b, c]]);
  assert.deepEqual(two.ids, [d, e, f, a, g, h]);
  assert.deepEqual(two.links.slice(-3), [
    [f, a],
    [f, g],
    [f, h],
  ]);
  run({ type: "read", ids: [a], detail: true });
  run({ type: "edit", id: a, version: 1, text: "Phrase amendée", keyword: "Précision" });
  undo();
  assert.deepEqual(state().groups, before);
  assert.equal(data.pops[0].text, "Phrase amendée");
  assert.equal(data.pops[0].source, "Proposition 1");
  assert.equal(data.pops[0].detail, true);
  assert.equal(data.pops[0].author, "Alex");
});

test("Relier deux blocs demande confirmation, couper la liaison les sépare, réordonner ne change aucun lien", () => {
  const {
    ids: [a, b, c, d, e],
    group,
    state,
    change,
    undo,
  } = example();
  group(a, b, c);
  group(d, e);
  const original = structuredClone(state());
  const bridge = { kind: "link", ids: [b, d] };
  assert.throws(() => change(bridge), /Confirmez/);
  assert.throws(() => change({ kind: "transfer", ids: [d, e], target: 1 }), /Confirmez/);
  assert.deepEqual(state(), original);
  change(bridge, true);
  assert.equal(state().groups.length, 1);
  change({ kind: "unlink", ids: [d, b] });
  assert.deepEqual(
    state().groups.map((g) => g.ids),
    [
      [a, b, c],
      [d, e],
    ],
  );
  const before = structuredClone(state().groups[0]);
  change({ kind: "order", target: 1, ids: [a, b], anchor: c, after: true });
  assert.deepEqual(state().groups[0].links, before.links);
  assert.deepEqual(state().groups[0].ids, [c, a, b]);
  const v = state().version;
  change({ kind: "order", target: 1, ids: [a], anchor: b, after: false });
  assert.equal(state().version, v);
  change({ kind: "dissolve", target: 1 });
  assert.equal(state().groups.length, 1);
  undo();
  assert.deepEqual(state().groups[0].ids, [c, a, b]);
});

test("Regrouper uniquement les membres choisis et écarter les identifiants invalides ou périmés", () => {
  const {
    ids: [a, b, c, d, e, f],
    data,
    group,
    state,
    change,
    run,
    undo,
  } = example();
  group(a, b, c);
  group(d, e, f);
  group(a, d);
  assert.deepEqual(
    state().groups.map((g) => g.ids),
    [
      [b, c],
      [e, f],
      [a, d],
    ],
  );
  assert.throws(() => group(a, randomUUID()), /destination/);
  assert.throws(() => group(a, a), /destination/);
  assert.throws(() => group(a));
  assert.throws(() => change({ kind: "undo" }, false, 0), /changé/);
  assert.throws(() => change({ kind: "transfer", ids: [b], target: 2, anchor: a }), /destination/);
  assert.throws(
    () => change({ kind: "detach", ids: [b], positions: [{ id: f, x: 0.5, y: 0.6 }] }),
    /destination/,
  );
  run({ type: "remove", id: a, deleted: true });
  assert.throws(() => group(a, b), /destination/);
  undo();
  assert.equal(
    state().groups.some((g) => g.ids.includes(a)),
    false,
  );
  run({ type: "remove", id: a, deleted: false });
  assert.equal(data.pops[0].deleted, false);
  assert.equal(
    state().groups.some((g) => g.ids.includes(a)),
    false,
  );
  assert.equal(guestPath("POST", "/api/workshops/" + randomUUID() + "/commands", "code"), false);
});

test("Le bento conserve des rectangles disjoints et place chaque pop dans un seul bloc ou sous la grille", () => {
  const sizes = [3, 4, 4, 6, 5, 4, 4, 2, 2, 2, 2];
  const words = Array.from({ length: 102 }, (_, i) => ({
    id: String(i),
    em: 2.4 + ((i * 7) % 36) / 10,
    ordinal: i + 1,
  }));
  let start = 0;
  const groups = sizes.map((n, i) => ({
    number: i + 1,
    ids: words.slice(start, (start += n)).map((w) => w.id),
    links: [],
  }));
  for (const [w, h] of [
    [1364, 627],
    [1213, 466],
    [973, 510],
    [372, 521],
  ]) {
    for (const count of [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]) {
      const blocks = groups.slice(0, count);
      const layout = bentoLayout(blocks, words, w, h, w < 700, undefined, () => 100);
      assert.equal(layout.positions.size, 102);
      assert.equal(layout.tiles.length, count);
      const disjoint = (a, b) =>
        a.x + a.w <= b.x + 0.001 ||
        b.x + b.w <= a.x + 0.001 ||
        a.y + a.h <= b.y + 0.001 ||
        b.y + b.h <= a.y + 0.001;
      for (const [i, tile] of layout.tiles.entries()) {
        assert.ok(layout.tiles.slice(i + 1).every((other) => disjoint(tile, other)));
        for (const id of tile.group.ids) {
          const box = layout.positions.get(id);
          assert.ok(box.x >= tile.x && box.x + box.w <= tile.x + tile.w + 0.01);
          assert.ok(box.y >= tile.y + tile.bar && box.y + box.h <= tile.y + tile.h + 0.01);
        }
      }
      const all = [...layout.positions.values()];
      for (const [i, box] of all.entries()) {
        assert.ok(
          box.x >= 0 && box.y >= 0 && box.x + box.w <= w && box.y + box.h <= layout.bottom + 0.01,
        );
        assert.ok(all.slice(i + 1).every((b) => disjoint(box, b)));
      }
    }
  }
});
