const { mockKeywords, published } = require("./keywords-fixture.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { makeApp } = require("../dist/apps/api/main");
const { guestPath } = require("../dist/apps/api/live");
const { Store } = require("../dist/apps/api/store");
const { AIRouter } = require("../dist/packages/ai");
const { outdated } = require("../dist/packages/contracts/themes");

test("La validité d’un thème suit les phrases et les membres, indépendamment de la présentation", () => {
  const sources = [
    { id: "A", text: "Mon idée" },
    { id: "B", text: "Une autre" },
  ];
  const byId = new Map(sources.map((s) => [s.id, { ...s, keyword: "Changé", detail: true }]));
  const check = (...ids) => outdated({ sources }, { ids }, byId);
  assert(!check("B", "A"));
  assert(check("A"));
  assert(check("A", "B", "C"));
  assert(check("A", "C"));
  byId.get("A").text = "Précision";
  assert(check("B", "A"));
});

test("Création, correction, concurrence et archivage d’un thème", { timeout: 30000 }, async (t) => {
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
  const store = app.get(Store),
    ai = app.get(AIRouter);
  const initial = await store.getModels();
  const { id } = await call("workshops", {
    charterId: (await store.list())[0].id,
    title: "Les pauses",
    question: "Comment accueillir les cyclistes ?",
    open: true,
    minutes: 0,
  });
  const path = "workshops/" + id,
    endpoint = path + "/themes";
  const command = (cmd, status) => call(path + "/commands", cmd, status);
  mockKeywords(app);
  const write = async (text) =>
    (await command({ type: "write", text, requestId: randomUUID().replaceAll("-", "") })).id;
  const a = await write("Texte avant correction");
  const b = await write("Installer un abri.");
  const c = await write("Un autre sujet");
  await published(() => call(path), 3);
  await command({
    type: "edit",
    id: a,
    version: 1,
    text: "Installer des arceaux.",
    keyword: "Vélos",
  });
  await command({ type: "structure", action: { kind: "group", ids: [a, b] }, version: 0 });
  const start = await call(path);
  const request = {
    group: 1,
    version: 0,
    title: start.title,
    question: start.question,
    members: { [a]: 2, [b]: 1 },
  };
  const calls = [];
  let result = {
    title: "Venir à vélo",
    bullets: [{ text: "Stationner à l’abri", ids: [1, 2] }],
    prose: "Le groupe propose un stationnement couvert.",
  };
  let during = async () => {};
  let selectedSymbol = 7;
  ai.run = async (settings, task, input) => {
    calls.push({ task, input });
    if (task === "choose_illustration") return JSON.stringify({ numero: selectedSymbol });
    await during();
    return JSON.stringify(result);
  };
  const model = {
    ...request,
    method: "model",
    modelRevision: initial.revision,
    confirmRemote: false,
  };
  let first, second, third;
  await t.test("Une création requiert deux appels IA et exclut le brouillon", async () => {
    assert.deepEqual(start.themes, {});
    assert(!guestPath("POST", "/api/" + endpoint, start.code));
    await call(endpoint, { ...request, method: "draft" }, 400);
    await call(endpoint, { ...model, members: { [b]: 1 } }, 409);
    await call(endpoint, { ...model, question: "Autre question" }, 409);
    assert.equal(calls.length, 0);
    first = await call(endpoint, model);
    assert.deepEqual(
      calls.map((c) => c.task),
      ["summarize_group", "choose_illustration"],
    );
    assert.deepEqual(JSON.parse(calls[1].input.text), { title: result.title, prose: result.prose });
    assert.equal(first.symbol, 6);
    assert.equal(first.title, result.title);
    calls.length = 0;
    assert.deepEqual(first.sources, [
      { id: a, text: "Installer des arceaux." },
      { id: b, text: "Installer un abri." },
    ]);
    assert.deepEqual(first.bullets[0].ids, [a, b]);
    assert.equal(calls.length, 0);
    assert.equal((await call("participate/" + start.code)).themes, undefined);
    assert.equal((await call(path)).revision, start.revision + 1);
  });
  await t.test(
    "Le modèle ne reçoit que les phrases du groupe et leur contexte après accord",
    async () => {
      model.version = 1;
      const options = structuredClone(initial.ai);
      options.localOnly = false;
      options.routes.choose_illustration = { provider: "anthropic", model: "simulated" };
      const artOnly = await store.saveModels({ revision: initial.revision, ai: options });
      await call(endpoint, { ...model, modelRevision: artOnly.revision }, 400);
      assert.equal(calls.length, 0);
      options.routes.choose_illustration = initial.ai.routes.choose_illustration;
      options.routes.summarize_group = { provider: "anthropic", model: "simulated" };
      const models = await store.saveModels({ revision: artOnly.revision, ai: options });
      await call(endpoint, model, 409);
      model.modelRevision = models.revision;
      await call(endpoint, model, 400);
      model.confirmRemote = true;
      await call(endpoint, { ...model, provider: "local" }, 400);
      assert.equal(calls.length, 0);
      second = await call(endpoint, model);
      assert.equal(calls.length, 2);
      assert.equal(calls[0].task, "summarize_group");
      assert.deepEqual(JSON.parse(calls[0].input.text), {
        title: start.title,
        question: start.question,
        contributions: [
          { id: 1, text: "Installer des arceaux." },
          { id: 2, text: "Installer un abri." },
        ],
      });
      assert.deepEqual(second.bullets[0].ids, [a, b]);
      assert.equal(second.version, 2);
      assert.deepEqual(second.sources, first.sources);
      await call(endpoint, model, 409);
      assert.equal(calls.length, 2);
    },
  );
  await t.test("Une référence absente ou étrangère ne remplace jamais le thème courant", async () => {
    model.version = 2;
    for (const ids of [[0], [1, 3], [], [1.2]]) {
      result.bullets[0].ids = ids;
      await call(endpoint, model, 502);
    }
    result.bullets[0].ids = [1, 2];
    selectedSymbol = 99;
    await call(endpoint, model, 502);
    assert.equal((await call(path)).themes[1].length, 2);
    selectedSymbol = 7;
    const content = {
      title: "À vélo",
      symbol: 6,
      bullets: [{ text: "Les arceaux", ids: [c] }],
      prose: "Texte corrigé.",
    };
    const edit = { method: "edit", version: 2, group: 1, content };
    await call(endpoint, edit, 400);
    content.bullets[0].ids = [a, a];
    await call(endpoint, edit, 400);
    content.bullets[0].ids = [a];
    await call(endpoint, { ...edit, content: { ...content, symbol: 4 } }, 400);
    during = async () => {
      third = await call(endpoint, edit);
    };
    await call(endpoint, model, 409);
    assert.equal(third.method, "edit");
    assert.equal(third.symbol, 6);
    assert.equal(third.version, 3);
    await call(endpoint, edit, 409);
    assert.deepEqual((await call(path)).themes[1], [first, second, third]);
  });
  await t.test(
    "Une correction de pop pendant le calcul ne bloque pas la collecte et invalide le résultat",
    async () => {
      model.version = 3;
      during = async () => {
        await command({
          type: "edit",
          id: a,
          version: 2,
          text: "À côté de la cantine.",
          keyword: "Vélos",
        });
      };
      await call(endpoint, model, 409);
      const fresh = await call(path);
      assert.equal(fresh.themes[1].length, 3);
      assert.equal(fresh.themes[1][2].sources[0].text, "Installer des arceaux.");
      assert.equal(fresh.pops.find((p) => p.id === a).source, "Texte avant correction");
      assert(outdated(third, fresh.board.groups[0], new Map(fresh.pops.map((p) => [p.id, p]))));
    },
  );
  await t.test("Dissoudre puis annuler retrouve les versions et les sources intactes", async () => {
    const dissolve = { type: "structure", version: 1, action: { kind: "dissolve", target: 1 } };
    const warning = await command(dissolve, 409);
    assert.equal(warning.code, "archive_themes");
    assert.deepEqual(warning.archive, [1]);
    await command({ ...dissolve, archive: [2] }, 409);
    assert.equal((await call(path)).board.groups.length, 1);
    await command({ ...dissolve, archive: [1] });
    const archived = await call(path);
    assert.deepEqual(archived.board.groups, []);
    assert.deepEqual(archived.themes[1], [first, second, third]);
    await command({ type: "structure", version: archived.board.version, action: { kind: "undo" } });
    const restored = await call(path);
    assert.deepEqual(restored.board.groups, start.board.groups);
    assert.deepEqual(restored.themes, archived.themes);
    const remove = { type: "remove", id: b, deleted: true };
    assert.equal((await command(remove, 409)).code, "archive_themes");
    await command({ ...remove, archive: [1] });
    const end = await call(path);
    assert.equal(end.board.groups.length, 0);
    assert.deepEqual(end.themes[1], archived.themes[1]);
    assert(!("themes" in (await call("participate/" + start.code))));
  });
});

test("Mac : Sol et Qwen peuvent être choisis indépendamment pour les deux étapes d’un thème", async (t) => {
  const { suggestion } = require("../dist/packages/contracts/suggestions");
  const { makeTheme } = require("../dist/apps/api/themes");
  const db = await Store.connect({ PGLITE_DIR: "memory://", IDEOSPHERE_PRESET: "mac" });
  t.after(() => db.onApplicationShutdown());
  const initial = await db.getModels();
  const a = "summarize_group",
    b = "choose_illustration";
  for (const task of [a, b]) {
    assert.deepEqual(initial.ai.routes[task], { provider: "openai", model: "gpt-6.2-sol" });
    assert.deepEqual(suggestion(task, "ollama"), { provider: "ollama", model: "qwen3.5:4b-mlx" });
  }
  const data = {
    title: "Atelier",
    question: "Quel frein ?",
    pops: [{ id: "p", text: "Les délais sont longs.", version: 1 }],
    board: { groups: [{ number: 1, ids: ["p"] }] },
  };
  const calls = [];
  const router = new AIRouter({ OPENAI_API_KEY: "fake" }, async (url, opts) => {
    const body = JSON.parse(opts.body);
    const remote = body.model === "gpt-6.2-sol";
    assert.equal(
      url,
      remote ? "https://api.openai.com/v1/responses" : "http://127.0.0.1:11434/v1/chat/completions",
    );
    assert.equal(opts.headers.Authorization, remote ? "Bearer fake" : undefined);
    const format = remote ? body.text.format : body.response_format.json_schema;
    assert.equal(format.strict, true);
    const input = JSON.parse(remote ? body.input : body.messages[1].content);
    const summary = !!input.contributions;
    if (remote) {
      assert.equal(body.store, false);
      assert.equal(format.schema.$schema, undefined);
    }
    assert.deepEqual(format.schema.required, summary ? ["title", "bullets", "prose"] : ["numero"]);
    if (!summary) assert.deepEqual(input, { title: "Les délais", prose: "Les délais sont longs." });
    calls.push(body.model);
    const text = JSON.stringify(
      summary
        ? {
            title: "Les délais",
            bullets: [{ text: "Délais longs", ids: [1] }],
            prose: "Les délais sont longs.",
          }
        : { numero: 2 },
    );
    return Response.json(
      remote
        ? {
            status: "completed",
            output: [{ type: "message", content: [{ type: "output_text", text }] }],
          }
        : { choices: [{ message: { content: text } }] },
    );
  });
  let models = initial;
  for (const [x, y] of [
    ["openai", "openai"],
    ["ollama", "openai"],
    ["openai", "ollama"],
    ["ollama", "ollama"],
    ["openai", "openai"],
  ]) {
    const next = structuredClone(models);
    next.ai.routes[a] = suggestion(a, x);
    next.ai.routes[b] = suggestion(b, y);
    models = await db.saveModels(next);
    for (const k of Object.keys(initial.ai.routes))
      if (k !== a && k !== b) assert.deepEqual(models.ai.routes[k], initial.ai.routes[k]);
    const req = {
      method: "model",
      group: 1,
      version: 0,
      members: { p: 1 },
      modelRevision: models.revision,
      title: data.title,
      question: data.question,
      confirmRemote: x === "openai" || y === "openai",
    };
    const row = await makeTheme(data, req, router, models, async () => {});
    assert.equal(row.symbol, 1);
    assert.deepEqual(row.bullets[0].ids, ["p"]);
    assert.deepEqual(calls.splice(0), [models.ai.routes[a].model, models.ai.routes[b].model]);
  }
});

test("Le choix des icônes écarte les doublons, préserve le texte et exige un accord pour l’API", async () => {
  const { availableSymbols, makeTheme } = require("../dist/apps/api/themes");
  const { symbols } = require("../dist/packages/contracts/themes");
  const { localCollect } = require("../dist/packages/contracts");
  const models = { revision: 1, ai: localCollect() };
  models.ai.localOnly = false;
  models.ai.routes.choose_illustration = { provider: "openai", model: "gpt-6.2-sol" };
  const previous = {
    title: "Une idée",
    prose: "Une synthèse",
    bullets: [{ text: "Exemple", ids: ["p"] }],
    symbol: 6,
    group: 1,
    version: 1,
    sources: [{ id: "p", text: "Exemple" }],
    sourceVersions: { p: 1 },
    contextRevision: 1,
  };
  const data = {
    board: { groups: [1, 2, 3, 4].map((number) => ({ number, ids: ["p"] })) },
    pops: [{ id: "p", text: "Exemple", version: 1 }],
    themes: Object.fromEntries([1, 2, 3, 4].map((group) => [group, [{ ...previous, group }]])),
  };
  const req = {
    method: "illustrate",
    group: 1,
    version: 1,
    modelRevision: 1,
    confirmRemote: false,
  };
  let calls = 0;
  const ai = {
    run: async (_, task, input) => {
      assert.equal(task, "choose_illustration");
      assert.deepEqual(JSON.parse(input.text), { title: previous.title, prose: previous.prose });
      calls++;
      return JSON.stringify({ numero: 1 });
    },
  };
  const run = (body) => makeTheme(data, body, ai, models, async () => {});
  await assert.rejects(run(req), /Confirmez/);
  assert.equal(calls, 0);
  req.confirmRemote = true;
  for (const g of data.board.groups) {
    const row = await run({ ...req, group: g.number });
    assert.notEqual(row.symbol, 6);
    for (const key of ["title", "prose", "sources", "bullets", "sourceVersions", "contextRevision"])
      assert.deepEqual(row[key], previous[key]);
    data.themes[g.number].push(row);
  }
  assert.equal(calls, 4);
  assert.equal(new Set(Object.values(data.themes).map((a) => a.at(-1).symbol)).size, 4);
  await assert.rejects(run(req), /changé/);
  data.board.groups = symbols.map((_, i) => ({ number: i + 1 }));
  data.themes = Object.fromEntries(symbols.map((_, i) => [i + 1, [{ symbol: i }]]));
  assert.deepEqual(availableSymbols(data, 1), [0]);
  assert.equal(availableSymbols(data, 1, true).length, symbols.length - 1);
  assert.equal(availableSymbols(data, 100).length, symbols.length);
});

test("Les doublons existants se distinguent à l’ouverture sans modifier les versions", () => {
  const { displaySymbols } = require("../dist/packages/contracts/illustrations");
  const { availableSymbols } = require("../dist/apps/api/themes");
  const { symbols } = require("../dist/packages/contracts/themes");
  const groups = [1, 2, 3, 4, 5].map((number) => ({ number }));
  const titles = [
    "Brise-glace et inclusion",
    "Calendrier et invitations",
    "Écoute et dialogue",
    "Durée et retards",
  ];
  const themes = Object.fromEntries(
    titles.map((title, i) => [i + 1, [{ title, symbol: 6, bullets: [], prose: "" }]]),
  );
  themes[12] = [{ title: "Archive", symbol: 1 }];
  const before = structuredClone(themes);
  const icons = displaySymbols(groups, themes);
  assert.deepEqual(
    titles.map((_, i) => symbols[icons.get(i + 1)]),
    ["Animation", "Planification", "Échanges", "Temps"],
  );
  assert.deepEqual(displaySymbols([...groups].reverse(), themes), icons);
  assert.deepEqual(themes, before);
  const pool = availableSymbols({ board: { groups }, themes }, 5);
  assert.equal(pool.length, symbols.length - 4);
  for (const i of icons.values()) assert(!pool.includes(i));
  themes[5] = [{ title: "Suite", symbol: pool[0], prose: "", bullets: [] }];
  const next = displaySymbols(groups, themes);
  assert.equal(next.get(5), pool[0]);
  for (const [g, i] of icons) assert.equal(next.get(g), i);
});

test("Au-delà du catalogue, les dessins sont répartis et les choix déjà distincts sont préservés", () => {
  const { displaySymbols } = require("../dist/packages/contracts/illustrations");
  const { symbols } = require("../dist/packages/contracts/themes");
  const groups = Array.from({ length: 42 }, (_, i) => ({ number: i + 1 }));
  const themes = Object.fromEntries(
    groups.map(({ number }) => [number, [{ title: "Atelier", symbol: 0, prose: "", bullets: [] }]]),
  );
  const counts = symbols.map(() => 0);
  const icons = displaySymbols(groups, themes);
  for (const i of icons.values()) counts[i]++;
  assert.equal(Math.max(...counts) - Math.min(...counts), 1);
  for (const [group, symbol] of icons) themes[group][0].symbol = symbol;
  assert.deepEqual(displaySymbols(groups, themes), icons);
});

test("Thèmes manuels sans groupe, historique et choix de vote", async (t) => {
  const { available, startPoll } = require("../dist/apps/api/poll");
  const { activity } = require("../dist/packages/contracts/agenda");
  delete process.env.DATABASE_URL;
  process.env.NODE_ENV = "test";
  process.env.PGLITE_DIR = "memory://";
  const app = await makeApp();
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl();
  async function call(path, body, status, method = body ? "POST" : "GET") {
    const res = await fetch(base + "/api/" + path, {
      method,
      headers: { "content-type": "application/json", Origin: base },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status, status ?? (method === "POST" ? 201 : 200), JSON.stringify(data).slice(0, 200));
    return data;
  }
  const store = app.get(Store);

  const { id } = await call("workshops", {
    charterId: (await store.list())[0].id,
    title: "Notre atelier",
    question: "Quels sujets ?",
    minutes: 0,
    open: true,
  });
  const path = "workshops/" + id,
    manual = path + "/themes/manual";
  const draft = { title: "Budget", bullets: [], prose: "" };
  await call(manual, { ...draft, title: "  " }, 400);
  const [a, b] = await Promise.all([call(manual, draft), call(manual, { ...draft, title: "Temps" })]);
  assert.notEqual(a.group, b.group);
  assert.notEqual(a.symbol, b.symbol);
  const target = { group: a.group, version: 1 };
  const edit = { ...draft, target, bullets: ["Réduire les coûts"] };
  await call(manual, edit);
  await call(manual, edit, 409);
  const undo = await call(path + "/themes", { method: "undo", group: a.group, version: 2 });
  assert.deepEqual(undo.bullets, []);
  await call(path + "/themes", { method: "redo", group: a.group, version: 3 });
  const session = await call(path);
  assert.deepEqual(session.board.groups, []);
  assert.deepEqual(session.themes[a.group].at(-1).sources, []);
  const candidates = available(session);
  assert.equal(candidates.length, 2);
  assert(candidates.every((c) => !c.availability));
  const poll = startPoll(activity("vote"), candidates, [
    { group: a.group, version: 4, ideas: [0] },
    { group: b.group, version: 1 },
  ]);
  assert.deepEqual(
    poll.options.map((o) => o.title),
    ["Réduire les coûts", "Temps"],
  );
});
