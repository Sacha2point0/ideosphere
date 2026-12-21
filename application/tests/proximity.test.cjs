const { test } = require("node:test");
const assert = require("node:assert/strict");
const { labels, published } = require("./keywords-fixture.cjs");
const { vectorProximity } = require("../dist/packages/contracts/proximity");
const { cloudLayout } = require("../apps/web/collect/word-cloud.ts");
const { makeApp } = require("../dist/apps/api/main");
const { guestPath } = require("../dist/apps/api/live");
const { AIRouter, ModelError } = require("../dist/packages/ai");
const { Store } = require("../dist/apps/api/store");

test("Les voisinages Qwen écartent les associations faibles sans confondre deux idées", () => {
  const graph = vectorProximity(
    ["a", "b", "c", "d", "e"],
    [
      [1, 0, 0],
      [0.9, 0.05, 0],
      [0, 1, 0],
      [0, 0.95, 0.1],
      [0.3, 0.3, 1],
    ],
    { minimum: 0.53, mutual: 0.48 },
  );
  assert.deepEqual(graph.neighbors, { a: ["b"], b: ["a"], c: ["d"], d: ["c"], e: [] });
  assert.deepEqual(graph.areas.flat().sort(), ["a", "b", "c", "d", "e"]);
});
test("Une proximité modérée doit être le premier choix des deux pops", () => {
  const cutoff = { minimum: 0.53, mutual: 0.48 };
  const vectors = [
    [1, 0],
    [0.5, Math.sqrt(0.75)],
  ];
  assert.deepEqual(vectorProximity(["a", "b"], vectors, cutoff).neighbors, { a: ["b"], b: ["a"] });
  assert.deepEqual(vectorProximity(["a", "b", "c"], [...vectors, [0, 1]], cutoff).neighbors, {
    a: [],
    b: ["c"],
    c: ["b"],
  });
});
test("Les vecteurs sont comparés par direction, les réponses incomplètes ou nulles sont refusées", () => {
  const ids = ["a", "b", "c"];
  const graph = vectorProximity(ids, [
    [1, 0],
    [20, 1],
    [0, 2],
  ]);
  assert.deepEqual(graph.neighbors, { a: ["b"], b: ["a"], c: [] });
  for (const rows of [
    [[1], [2]],
    [[1], [0], [1]],
    [[1, 2], [3], [4]],
    [[1], [Infinity], [3]],
  ])
    assert.throws(() => vectorProximity(ids, rows));
});

test("Les voisinages tiennent sur le plateau sans recouvrir les mots, y compris après un ajout et un déplacement", () => {
  const words = Array.from({ length: 102 }, (_, i) => ({
    id: String(i),
    ordinal: i + 1,
    em: 2 + ((i * 53) % 59) / 13,
  }));
  const areas = Array.from({ length: 11 }, (_, i) =>
    words.slice(i * 10, Math.min(101, i * 10 + 10)).map((w) => w.id),
  );
  const original = cloudLayout(words, 1364, 627, false);
  for (const [w, h] of [
    [1364, 627],
    [1213, 466],
    [973, 510],
    [372, 605],
  ]) {
    for (const moved of [false, true]) {
      const data = words.map((word, i) =>
        i === 0 && moved ? { ...word, position: { x: 0.16, y: 0.2 } } : word,
      );
      const layout = cloudLayout(data, w, h, w < 700, areas);
      assert.equal(layout.positions.size, 102);
      const boxes = [...layout.positions.values()];
      for (const [i, a] of boxes.entries()) {
        assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= w && a.y + a.h <= layout.bottom);
        for (const b of boxes.slice(i + 1))
          assert.ok(a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y);
      }
    }
  }
  assert.deepEqual(cloudLayout(words, 1364, 627, false), original);
});

test(
  "Rapprochement IA sur demande, sans source ni auteur, protégé contre une séance ou un profil obsolète",
  { timeout: 30000 },
  async (t) => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.PGLITE_DIR = "memory://";
    const app = await makeApp();
    t.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    async function call(path, body, expected = body ? 201 : 200) {
      const response = await fetch(
        base + "/api/" + path,
        body
          ? {
              method: "POST",
              headers: { origin: base, "content-type": "application/json" },
              body: JSON.stringify(body),
            }
          : {},
      );
      const data = await response.json();
      assert.equal(response.status, expected, JSON.stringify(data).slice(0, 200));
      return data;
    }
    const store = app.get(Store);
    const ai = app.get(AIRouter);
    const calls = [];
    ai.run = async (settings, task, input, clientId) => {
      if (task === "suggest_keyword") return labels(input, "Libellé");
      calls.push({ task, input, clientId });
      return input.texts.map((_, i) => [1, i]);
    };
    const [initial] = await store.list();
    const profileId = initial.id;
    const { id } = await call("workshops", {
      profileId,
      title: "Projet",
      question: "Comment avancer ?",
      open: true,
      minutes: 0,
    });
    const path = "workshops/" + id;
    const endpoint = path + "/proximity";
    const write = (text, i) =>
      call(path + "/commands", {
        type: "write",
        text,
        requestId: i.toString(16).padStart(32, "0"),
      });
    const first = await write("Texte initial", 1);
    await write("Se former", 2);
    const removed = await write("Écarté", 3);
    await published(() => call(path), 3);
    await call(path + "/commands", { type: "remove", id: removed.id, deleted: true });
    await call(path + "/commands", {
      type: "edit",
      id: first.id,
      version: 1,
      keyword: "Titre privé",
      text: "Apprendre",
    });
    const before = await call(path);
    assert.equal(guestPath("POST", "/api/" + endpoint, before.code), false);
    const request = {
      revision: before.revision,
      profileRevision: initial.revision,
      confirmRemote: true,
    };
    await call(endpoint, request);
    assert.deepEqual(
      calls.map((c) => c.task),
      ["embed_pops"],
    );
    calls.length = 0;
    const { name, theme } = initial;
    const options = initial.ai;
    options.localOnly = false;
    options.routes.embed_pops = { provider: "openai", model: "simulated" };
    const profile = await store.save(profileId, initial.revision, { name, theme, ai: options });
    await call(endpoint, request, 409);
    request.profileRevision = profile.revision;
    await call(endpoint, { ...request, confirmRemote: false }, 400);
    await call(endpoint, { ...request, revision: 1 }, 409);
    await call(endpoint, { ...request, texts: ["injection"] }, 400);
    assert.equal(calls.length, 0);
    const graph = await call(endpoint, request);
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0], {
      clientId: profileId,
      task: "embed_pops",
      input: {
        kind: "embedding",
        texts: ["Apprendre", "Se former"],
      },
    });
    assert.deepEqual(Object.keys(graph).sort(), ["areas", "neighbors"]);
    assert.equal(graph.areas.flat().length, 2);
    assert.deepEqual((await call(path)).pops, before.pops);
    ai.run = async () => {
      throw new ModelError("invalid");
    };
    await call(endpoint, request, 502);
    ai.run = async () => [
      [0, 0],
      [1, 1],
    ];
    await call(endpoint, request, 502);
    ai.run = async () => {
      await write("Un autre pop", 4);
      return [
        [1, 0],
        [1, 1],
      ];
    };
    await call(endpoint, request, 409);
  },
);
