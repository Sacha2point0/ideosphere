const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID, randomBytes } = require("node:crypto");
const { mkdtemp, readdir, rm } = require("node:fs/promises");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { makeApp } = require("../dist/apps/api/main");
const { Store } = require("../dist/apps/api/store");
const { Snapshots, restoreSnapshot } = require("../dist/apps/api/snapshots");
const { activity, example, move, issue, mode, clock } = require("../dist/packages/contracts/agenda");
const { mockKeywords, published } = require("./keywords-fixture.cjs");

test("Déroulé • calcul des horaires et suivi de la collecte source par identifiant", () => {
  const plan = example();
  assert.equal(
    clock(
      plan.start,
      plan.items.reduce((n, a) => n + a.minutes, 0),
    ),
    "10:30",
  );
  assert.equal(mode(plan.items[2]), "Texte et audio en direct");
  const next = move(plan, 3, 2);
  assert.match(issue(next.items[2], next.items), /avant/);
  assert.equal(issue(plan.items[3], plan.items), "");
});

test("Déroulé • collections indépendantes, reprise d’un ancien atelier, sauvegarde et restauration", async (t) => {
  delete process.env.DATABASE_URL;
  process.env.NODE_ENV = "test";
  process.env.PGLITE_DIR = "memory://";
  const dir = await mkdtemp(join(tmpdir(), "ideosphere-agenda-"));
  let app;
  t.after(async () => {
    if (app) await app.close();
    await rm(dir, { recursive: true, force: true });
  });
  async function start() {
    app = await makeApp();
    mockKeywords(app);
    await app.listen(0, "127.0.0.1");
  }
  await start();
  async function call(path, body, expected, method = body ? "POST" : "GET") {
    const url = await app.getUrl();
    const r = await fetch(url + "/api/" + path, {
      method,
      headers: { "content-type": "application/json", Origin: url },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await r.json();
    assert.equal(
      r.status,
      expected ?? (method === "POST" ? 201 : 200),
      JSON.stringify(data).slice(0, 200),
    );
    return data;
  }
  const charterId = (await call("settings")).charters[0].id;
  const { id } = await call("workshops", {
    charterId,
    title: "Test source",
    question: "Quel frein ?",
    context: "contexte privé",
    minutes: 0,
    open: true,
  });
  const path = "workshops/" + id,
    agenda = path + "/agenda";
  const write = (path, text) =>
    call(path + "/commands", { type: "write", text, requestId: randomBytes(16).toString("hex") });
  await write(path, "Première contribution");
  const first = await published(() => call(path), 1);
  const original = await call(agenda);
  assert.equal(original.plan.context, "contexte privé");
  assert.equal(original.plan.items[0].timer, false);
  assert.equal(original.sessions[0].protected, true);
  const second = {
    ...activity("collect", randomUUID()),
    title: "Pistes",
    prompt: "Quelle solution ?",
    context: "autre contexte",
    minutes: 15,
  };
  const vote = { ...activity("vote", randomUUID()), source: second.id };
  const plan = {
    ...original.plan,
    title: "Atelier complet",
    items: [original.plan.items[0], second, vote, activity("sheet"), activity("ice")],
  };
  const save = (plan, revision = 0, status = 200) => call(agenda, { plan, revision }, status, "PUT");
  await save({ ...plan, items: [second] }, 0, 409);
  await save({ ...plan, items: [...plan.items, second] }, 0, 400);
  await save({ ...plan, items: [...plan.items, { ...activity("collect"), text: false }] }, 0, 400);
  await save(plan);
  await save(plan, 0, 409);
  const open = (activity, revision, replace, expected) =>
    call(agenda + "/open", { revision, activity, replace }, expected);
  await open(vote.id, 1, undefined, 400);
  await open(second.id, 1, undefined, 409);
  assert.equal((await call(path)).status, "open");
  const switched = await open(second.id, 1, id);
  const child = "workshops/" + switched.id;
  const active = await call(child);
  assert.equal(active.context, "contexte privé\n\nautre contexte");
  assert.equal(active.question, second.prompt);
  assert.equal(active.minutes, 15);
  assert.equal(active.pops.length, 0);
  assert.equal(active.agendaId, id);
  assert.notEqual(active.code, first.code);
  assert.equal((await call(path)).status, "closed");
  await call(path + "/commands", { type: "status", open: true }, 409);
  await call(child + "/agenda", undefined, 404);
  const publicView = await call("participate/" + active.code);
  assert.doesNotMatch(JSON.stringify(publicView), /contexte|agenda|Première contribution|priorit/);
  await write(child, "Une autre idée");
  const after = await published(() => call(child), 1);
  assert.equal(after.pops[0].source, "Une autre idée");
  await save(move(plan, 0, 1), 2);
  assert.equal((await open(id, 3, switched.id)).id, id);
  const again = await call(path);
  assert.equal(again.pops[0].id, first.pops[0].id);
  assert.equal(again.minutes, 0);
  assert.equal(again.status, "open");
  const workshops = await call("workshops");
  assert.equal(workshops.length, 1);
  assert.equal(workshops[0].count, 2);
  assert.equal(workshops[0].title, plan.title);
  assert.equal(workshops[0].activities, 5);
  const copies = new Snapshots(app.get(Store), dir);
  await copies.save(true);
  assert.equal(copies.failed, false);
  const [file] = await readdir(dir);
  await app.close();
  app = undefined;
  process.env.PGLITE_DIR = join(dir, "restore");
  assert.equal(await restoreSnapshot(join(dir, file), process.env.PGLITE_DIR), 2);
  await start();
  const restored = await call(agenda);
  assert.equal(restored.plan.items[0].id, second.id);
  assert.equal(restored.sessions.length, 2);
  assert.equal((await call(child)).pops[0].id, after.pops[0].id);
  assert.equal((await call(path)).pops[0].id, first.pops[0].id);
});
