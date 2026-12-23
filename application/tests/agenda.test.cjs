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
  assert.equal(active.code, first.code);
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
  const leftover = await call("workshops", {
    charterId,
    title: plan.title,
    question: "",
    minutes: 0,
    open: false,
  });
  const confirm = { confirm: true, title: plan.title, shared: false };
  await call(agenda + "/remove", {}, 400);
  await call(agenda + "/remove", { ...confirm, title: "Autre" }, 409);
  await call(child + "/agenda/remove", confirm, 404);
  assert.equal((await call("workshops")).length, 2);
  await call(agenda + "/remove", confirm);
  await call(path, undefined, 404);
  await call(child, undefined, 404);
  assert.deepEqual(
    (await call("workshops")).map((w) => w.id),
    [leftover.id],
  );
});

test(
  "QR d’atelier • suivre les collectes avec le même téléphone et refuser les envois périmés",
  { timeout: 30000 },
  async (t) => {
    const { once } = require("node:events");
    const { createServer } = require("node:net");
    const { io } = require("socket.io-client");
    const { LiveHub } = require("../dist/apps/api/live");
    delete process.env.DATABASE_URL;
    process.env.PGLITE_DIR = "memory://";
    process.env.NODE_ENV = "test";
    const probe = createServer().listen(0, "127.0.0.1");
    await once(probe, "listening");
    process.env.PARTICIPANT_PORT = String(probe.address().port);
    await new Promise((resolve) => probe.close(resolve));
    const app = await makeApp();
    mockKeywords(app);
    app.get(LiveHub).address = () => "127.0.0.1";
    let socket;
    t.after(async () => {
      socket?.disconnect();
      await app.close();
    });
    await app.listen(0, "127.0.0.1");
    const host = await app.getUrl();
    async function call(origin, path, body, status = body ? 201 : 200, method = body ? "POST" : "GET") {
      const response = await fetch(origin + "/api/" + path, {
        method,
        headers: { "Content-Type": "application/json", Origin: origin },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(response.status, status, path);
      if (status !== 403) return response.json();
    }
    const admin = (...args) => call(host, ...args);
    const charterId = (await admin("settings")).charters[0].id;
    const { id } = await admin("workshops", {
      charterId,
      title: "Freins",
      question: "Quel frein ?",
      minutes: 3,
      open: true,
    });
    const first = "workshops/" + id;
    const { url } = await admin(first + "/share", { enabled: true });
    const guest = new URL(url).origin;
    const code = new URL(url).searchParams.get("participer");
    const phone = (suffix = "", ...args) => call(guest, "participate/" + code + suffix, ...args);
    const start = await phone();
    const { token } = await phone("/identity", { alias: "Lou" });
    const idea = (text, channel) => ({
      text,
      channel,
      token,
      requestId: randomBytes(16).toString("hex"),
    });
    await phone("/ideas", idea("Pas de temps", start.channel));
    await published(() => admin(first), 1);
    const agenda = first + "/agenda";
    const { plan } = await admin(agenda);
    const next = {
      ...activity("collect", randomUUID()),
      title: "Solutions",
      prompt: "Quelle solution ?",
    };
    plan.items.push(next);
    await admin(agenda, { plan, revision: 0 }, 200, "PUT");
    socket = io(guest, {
      transports: ["websocket"],
      auth: { room: "join:" + code },
      extraHeaders: { Origin: guest },
      autoConnect: false,
    });
    const ready = once(socket, "refresh");
    socket.connect();
    await ready;
    const connection = socket.id;
    const previous = await phone();
    const transition = once(socket, "refresh");
    const child = await admin(agenda + "/open", { revision: 1, activity: next.id, replace: id });
    await transition;
    const second = "workshops/" + child.id;
    const target = await admin(second);
    assert.equal(target.sharing, url);
    assert.equal(target.otherShare, null);
    assert.equal(target.participants, 1);
    assert.equal((await admin(second + "/share", { enabled: true })).url, url);
    assert.equal((await admin(agenda)).sessions.find((s) => s.shared).id, child.id);
    const current = await phone();
    assert.equal(current.question, next.prompt);
    assert.notEqual(current.channel, start.channel);
    assert.ok(current.revision < previous.revision);
    assert.equal(socket.id, connection);
    await phone("/ideas", idea("Trop tard", start.channel), 409);
    await phone("/ideas", idea("Ancien téléphone", undefined), 409);
    const message = idea("Réserver une heure", current.channel);
    await phone("/ideas", message);
    assert.equal((await phone("/ideas", message)).duplicate, true);
    const result = await published(() => admin(second), 1);
    assert.equal(result.pops[0].author, "Lou");
    assert.equal(result.pops[0].source, message.text);
    const clock = once(socket, "refresh");
    await admin(second + "/commands", { type: "status", open: false });
    await clock;
    assert.equal((await phone()).status, "closed");
    await phone("/ideas", idea("Après la fin", current.channel), 409);
    await admin(agenda + "/open", { revision: 2, activity: id });
    assert.equal((await phone()).channel, start.channel);
    assert.equal((await admin(first)).sharing, url);
    assert.equal(socket.id, connection);
    await phone("/ideas", idea("Trop tard aussi", current.channel), 409);
    assert.equal((await admin(first)).pops.length, 1);
    await admin(first + "/share", { enabled: false });
    assert.equal((await admin(second)).sharing, null);
    assert.equal(
      (await admin(second + "/commands", { type: "status", open: true }, 409)).statusCode,
      409,
    );
    await admin(agenda + "/open", { revision: 3, activity: next.id, replace: id });
    const again = await admin(second + "/share", { enabled: true });
    assert.equal(new URL(again.url).searchParams.get("participer"), code);
    assert.equal((await phone()).question, next.prompt);
    const deletion = { confirm: true, title: plan.title, shared: true };
    await call(guest, agenda + "/remove", deletion, 403);
    await admin(agenda + "/remove", { ...deletion, shared: false }, 409);
    assert.ok(app.get(LiveHub).sharedWorkshop);
    await admin(agenda + "/remove", deletion);
    assert.equal(app.get(LiveHub).sharedWorkshop, null);
    assert.equal((await admin("workshops")).length, 0);
    assert.equal((await app.get(Store).query("SELECT id FROM collect_participants")).length, 0);
  },
);

test("Chemin de fer • le minuteur conserve son échéance et peut être réglé après une pause", () => {
  const { adjustTimer, remaining } = require("../dist/packages/contracts/collect");
  const ready = { remaining: 60000, until: null };
  const started = adjustTimer(ready, 1, "start", 1000);
  assert.equal(remaining(started, 11000), 50000);
  const added = adjustTimer(started, 1, "plus", 11000);
  assert.equal(added.until, 121000);
  const paused = adjustTimer(added, 1, "pause", 31000);
  assert.equal(remaining(paused, 95000), 90000);
  assert.deepEqual(adjustTimer(paused, 1, "minus", 96000), { remaining: 30000, until: null });
  assert.deepEqual(adjustTimer(added, 1, "reset", 99000), ready);
  assert.deepEqual(adjustTimer(started, 1, "plus", 70000), ready);
});
