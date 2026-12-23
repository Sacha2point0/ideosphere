const { mockKeywords, published } = require("./keywords-fixture.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { makeApp } = require("../dist/apps/api/main");
const { guestPath } = require("../dist/apps/api/live");
const { Store } = require("../dist/apps/api/store");
const { AIRouter } = require("../dist/packages/ai");
test("Éditeur, contexte et restauration et archivage d’un thème", { timeout: 30000 }, async (t) => {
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
    context: "Contexte privé de la session",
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

  const endpointDraft = path + "/rewrite";
  const draft = (body, status) => call(endpointDraft, body, status);
  const model = {
    ...request,
    method: "model",
    modelRevision: initial.revision,
    contextRevision: start.contextRevision,
    confirmRemote: false,
  };
  const source = {
    title: "Venir à vélo",
    bullets: [{ text: "Stationner à l’abri", ids: [1, 2] }],
    prose: "Le groupe propose un stationnement couvert.",
  };
  let during = async () => {};
  let answer = { text: "Installer un abri pour les vélos.", ids: [1] };
  ai.run = async (_settings, task, input) => {
    calls.push({ task, data: JSON.parse(input.text) });
    if (task === "summarize_group") return JSON.stringify(source);
    if (task === "choose_illustration") return JSON.stringify({ numero: 1 });
    assert.equal(task, "edit_content");
    await during();
    return JSON.stringify(answer);
  };
  const configure = {
    type: "configure",
    contextRevision: start.contextRevision,
    minutes: 0,
    title: start.title,
    question: start.question,
    context: "Atelier des salariés",
  };
  let v1;
  await t.test(
    "Le contexte privé est versionné et absent du téléphone et des illustrations",
    async () => {
      assert.equal(start.contextRevision, 1);
      assert(!guestPath("POST", "/api/" + endpointDraft, start.code));
      assert(!JSON.stringify(await call("participate/" + start.code)).includes("Contexte privé"));
      await call(endpoint, { ...model, contextRevision: 0 }, 409);
      await command({ ...configure, contextRevision: 0 }, 409);
      await command({ ...configure, context: start.context });
      assert.equal((await call(path)).contextRevision, 1);
      v1 = await call(endpoint, model);
      assert.deepEqual(v1.sourceVersions, { [a]: 2, [b]: 1 });
      assert.equal(v1.contextRevision, 1);
      assert.equal(calls[0].data.context, start.context);
      assert(!("context" in calls[1].data));
      assert.equal(v1.prompt, "summarize_group/2");
    },
  );
  const req = {
    group: 1,
    version: 1,
    contextRevision: 1,
    field: "bullet",
    ids: [b],
    action: "expand",
    text: "Un toit",
    modelRevision: initial.revision,
    confirmRemote: false,
  };
  let proposal;
  await t.test("Une proposition vise les seuls pops cités, sans enregistrer le brouillon", async () => {
    const initial = await call(path);
    for (const ids of [[a, a], [c], [], undefined]) await draft({ ...req, ids }, 400);
    await draft({ ...req, contextRevision: 0 }, 409);
    await draft({ ...req, action: "instruct" }, 400);
    await draft({ ...req, instruction: "Réécrire" }, 400);
    assert.equal(calls.length, 2);
    proposal = await draft(req);
    assert.deepEqual(proposal.references, [b]);
    assert.deepEqual(calls.at(-1).data, {
      atelier: start.title,
      question: start.question,
      contexte: start.context,
      texte: req.text,
      contributions: [{ id: 1, text: "Installer un abri." }],
    });
    assert.equal((await call(path)).revision, initial.revision);
    answer.ids = [2];
    await draft(req, 502);
    answer.ids = [1];
    await draft({
      ...req,
      field: "title",
      ids: undefined,
      action: "instruct",
      instruction: "Commencer par un verbe.",
    });
    assert.equal(calls.at(-1).data.consigne, "Commencer par un verbe.");
    assert.equal((await call(path)).themes[1].length, 1);
  });
  await t.test(
    "Retouches, dictée, sources et rétablissement immuable sans appel supplémentaire",
    async () => {
      const before = calls.length;
      const content = {
        title: "Titre dicté",
        prose: v1.prose,
        symbol: v1.symbol,
        bullets: [{ text: "Un abri pour stationner.", ids: [b] }],
      };
      const edit = {
        group: 1,
        version: 1,
        method: "edit",
        content,
        edits: [
          { field: "bullet", index: 0, origin: proposal.origin },
          { field: "title", origin: "dictation" },
        ],
      };
      await call(endpoint, { ...edit, edits: [{ field: "title", origin: proposal.origin }] }, 409);
      await call(
        endpoint,
        { ...edit, content: { ...content, bullets: [{ ...content.bullets[0], ids: [a] }] } },
        400,
      );
      const v2 = await call(endpoint, edit);
      assert.equal(v2.edits[0].action, "expand");
      assert.equal(v2.edits[0].adjusted, true);
      assert.equal(v2.edits[0].prompt, "edit_content/2");
      assert.deepEqual(v2.edits[0].references, [b]);
      assert.equal(v2.edits[1].action, "dictation");
      const restore = { group: 1, version: 2, method: "restore", from: 1 };
      await call(endpoint, { ...restore, from: 2 }, 400);
      const v3 = await call(endpoint, restore);
      assert.equal(v3.version, 3);
      assert.equal(v3.restoredFrom, 1);
      assert.equal(v3.title, v1.title);
      assert.deepEqual(v3.sources, v1.sources);
      assert.deepEqual((await call(path)).themes[1], [v1, v2, v3]);
      await call(endpoint, restore, 409);
      assert.equal(calls.length, before);
    },
  );
  await t.test(
    "Les changements de contexte et les envois externes sans consentement bloquent la proposition",
    async () => {
      const settings = structuredClone(initial);
      settings.ai.localOnly = false;
      settings.ai.routes.edit_content = { provider: "anthropic", model: "simulated" };
      const changed = await store.saveModels(settings);
      const current = { ...req, modelRevision: changed.revision, version: 3 };
      const n = calls.length;
      await draft(current, 400);
      assert.equal(calls.length, n);
      during = async () => {
        await command(configure);
      };
      await draft({ ...current, confirmRemote: true }, 409);
      const fresh = await call(path);
      assert.equal(fresh.contextRevision, 2);
      assert.equal(fresh.themes[1].length, 3);
      assert.equal(fresh.context, configure.context);
      const history = await store.query(
        "SELECT data->'contexts' AS items FROM collect_sessions WHERE id=$1",
        [id],
      );
      assert.deepEqual(
        history[0].items.map((c) => c.context),
        [start.context, configure.context],
      );
      await command(configure, 409);
    },
  );
  await t.test(
    "Une consigne globale reste un aperçu jusqu’à la validation et conserve les sources",
    async () => {
      during = async () => {};
      const current = await call(path);
      const before = current.themes[1].at(-1);
      const body = {
        group: 1,
        version: before.version,
        action: "instruct",
        instruction: "Présente les idées sous forme d’actions.",
        contextRevision: current.contextRevision,
        modelRevision: (await store.getModels()).revision,
        confirmRemote: false,
      };
      const global = endpointDraft + "-theme";
      assert(!guestPath("POST", "/api/" + global, start.code));
      const n = calls.length;
      await call(global, body, 400);
      assert.equal(calls.length, n);
      body.confirmRemote = true;
      await call(global, { ...body, instruction: "" }, 400);
      await call(global, { ...body, version: 1 }, 409);
      answer = { title: "Vélo", bullets: ["Abri"], prose: "Stationnement." };
      const shorter = await call(global, { ...body, action: "shorten", instruction: undefined });
      assert.deepEqual(shorter.content.bullets[0].ids, before.bullets[0].ids);
      answer = {
        title: "Équiper le parking",
        bullets: [{ text: "Poser un abri", ids: [3] }],
        prose: "Le groupe propose un abri.",
      };
      await call(global, body, 502);
      answer.bullets[0].ids = [2];
      const preview = await call(global, body);
      assert.equal(calls.at(-1).data.consigne, body.instruction);
      assert.equal(calls.at(-1).data.theme.title, before.title);
      assert.equal(calls.at(-1).data.contributions.length, 2);
      assert.deepEqual(preview.content.bullets[0].ids, [b]);
      assert.equal(preview.content.symbol, before.symbol);
      assert.equal((await call(path)).revision, current.revision);
      const applied = await call(endpoint, {
        group: 1,
        version: before.version,
        method: "edit",
        ...preview,
      });
      assert.equal(applied.version, before.version + 1);
      assert.equal(applied.title, answer.title);
      assert.equal(applied.edits.length, 3);
      assert(applied.edits.every((e) => e.prompt === "edit_theme/1" && !e.adjusted));
      assert.deepEqual(applied.sources, before.sources);
      await call(global, body, 409);
    },
  );
  await t.test("Une retouche cosmétique ou une synthèse plus longue ne sont pas proposées", async () => {
    const current = await call(path);
    const body = {
      ...req,
      version: 4,
      modelRevision: (await store.getModels()).revision,
      contextRevision: current.contextRevision,
      confirmRemote: true,
      text: "Installer un abri.",
    };
    answer = { text: "Installer un abri pratique.", ids: [1] };
    await draft(body, 422);
    await draft({ ...body, action: "instruct", instruction: "Plus détaillé." }, 422);
    await draft({ ...body, action: "shorten" }, 422);
    answer.text = body.text;
    await draft({ ...body, action: "rewrite" }, 422);
    assert.equal((await call(path)).revision, current.revision);
  });
  await t.test("Annuler et rétablir les corrections enregistrées sans rappeler l’IA", async () => {
    const originals = (await call(path)).themes[1];
    const count = calls.length;
    const step = (method, version, status) => call(endpoint, { group: 1, method, version }, status);
    await step("redo", 4, 409);
    await call(endpoint, { group: 1, method: "undo", version: 4, from: 1 }, 400);
    const v5 = await step("undo", 4);
    assert.equal(v5.restoredFrom, 3);
    assert.equal(v5.title, originals[2].title);
    await step("undo", 4, 409);
    const v6 = await step("undo", 5);
    assert.equal(v6.title, originals[1].title);
    assert.deepEqual(v6.edits, originals[1].edits);
    assert.equal((await step("undo", 6)).restoredFrom, 1);
    await step("undo", 7, 409);
    for (const n of [2, 3, 4]) {
      const next = await step("redo", n + 5);
      assert.equal(next.restoredFrom, n);
      for (const field of ["title", "prose", "bullets", "sources", "symbol", "edits", "sourceVersions"])
        assert.deepEqual(next[field], originals[n - 1][field]);
    }
    await step("redo", 10, 409);
    const undo = await step("undo", 10);
    const branch = await call(endpoint, {
      group: 1,
      version: undo.version,
      method: "edit",
      content: {
        title: "Nouvelle correction",
        prose: undo.prose,
        bullets: undo.bullets,
        symbol: undo.symbol,
      },
    });
    await step("redo", branch.version, 409);
    assert.equal((await step("undo", branch.version)).restoredFrom, 3);
    assert.equal((await step("redo", branch.version + 1)).title, branch.title);
    const all = (await call(path)).themes[1];
    assert.deepEqual(all.slice(0, 4), originals);
    assert.equal(all.length, 14);
    assert.equal(calls.length, count);
  });
  await t.test(
    "Une proposition reste valable uniquement sur sa version de départ après annulation et rétablissement",
    async () => {
      const current = await call(path);
      const v = current.themes[1].at(-1);
      answer = { text: "Stationnement des vélos", ids: [1] };
      const proposal = await draft({
        group: 1,
        version: v.version,
        contextRevision: current.contextRevision,
        modelRevision: (await store.getModels()).revision,
        confirmRemote: true,
        field: "title",
        action: "rewrite",
        text: v.title,
      });
      const count = calls.length;
      const apply = (version, status) =>
        call(
          endpoint,
          {
            method: "edit",
            group: 1,
            version,
            content: { title: proposal.text, bullets: v.bullets, prose: v.prose, symbol: v.symbol },
            edits: [{ field: "title", origin: proposal.origin }],
          },
          status,
        );
      const prev = await call(endpoint, { group: 1, version: v.version, method: "undo" });
      await apply(prev.version, 409);
      const back = await call(endpoint, { group: 1, version: prev.version, method: "redo" });
      const saved = await apply(back.version);
      assert.equal(saved.title, proposal.text);
      assert.equal(saved.edits[0].adjusted, false);
      assert.equal(calls.length, count);
    },
  );
});
