const { mockKeywords, published } = require("./keywords-fixture.cjs");
const { test } = require("node:test");
const assert = require("node:assert/strict");
const { once } = require("node:events");
const { randomBytes } = require("node:crypto");
const { io } = require("socket.io-client");
const { makeApp } = require("../dist/apps/api/main");
const { guestPath } = require("../dist/apps/api/live");
const { apply, initialSession } = require("../dist/apps/api/collect-domain");
const { remaining, timeLabel } = require("../dist/packages/contracts/collect");
const { original } = require("../dist/packages/contracts");

test("Le minuteur utilise une échéance commune et conserve les contributions à zéro", () => {
  const data = initialSession(
    { name: "Démo", theme: original },
    { title: "Atelier", question: "", minutes: 2 },
    true,
  );
  const actor = { id: "test", name: "Alex" };
  const tick = (action, at) => apply(data, { type: "timer", action }, actor, at);
  tick("start", 100);
  assert.equal(remaining(data.timer, 30100), 90000);
  tick("pause", 30100);
  assert.equal(timeLabel(remaining(data.timer, 80000)), "01:30");
  tick("plus", 82000);
  tick("start", 84000);
  tick("minus", 85000);
  assert.equal(remaining(data.timer, 85000), 89000);
  assert.equal(timeLabel(remaining(data.timer, 180000)), "Temps écoulé");
  assert.equal(data.status, "open");
  tick("reset", 185000);
  assert.equal(data.timer.remaining, 120000);
});
test("Le port partagé est réservé au lien participant et à la collecte choisie", () => {
  const code = "atelier";
  for (const path of [
    "/",
    "/?atelier=abc",
    "/api/settings",
    "/api/workshops",
    "/api/participate/autre",
    "/assets/../api/settings",
    "/api/participate/atelier/../settings",
  ]) {
    assert.equal(guestPath("GET", path, code), false);
    assert.equal(guestPath("POST", path, code), false);
  }
  assert.equal(guestPath("GET", "/?participer=atelier", code), true);
  assert.equal(guestPath("POST", "/api/participate/atelier/ideas", code), true);
  assert.equal(guestPath("GET", "/assets/app-v9.woff2", code), true);
});
test(
  "Deux homonymes, envois simultanés, retransmission, source, fermeture et reconnexion",
  { timeout: 20000 },
  async (t) => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.PGLITE_DIR = "memory://";
    const app = await makeApp();
    mockKeywords(app);
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    const call = async (path, body, expected = body ? 201 : 200) => {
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
    };
    const charterId = (await call("settings")).charters[0].id;
    const make = async () =>
      "workshops/" +
      (
        await call("workshops", {
          charterId,
          title: "Atelier exemple",
          question: "Des idées ?",
          minutes: 3,
          open: true,
        })
      ).id;
    const path = await make();
    const host = await call(path);
    const join = "participate/" + host.code;
    const signal = io(base, {
      transports: ["websocket"],
      auth: { room: "host:" + host.id },
      extraHeaders: { Origin: base },
      autoConnect: false,
    });
    t.after(async () => {
      signal.disconnect();
      await app.close();
    });
    const initial = once(signal, "refresh");
    signal.connect();
    await initial;
    const next = once(signal, "refresh");
    const member = () => call(join + "/identity", { alias: "Alex" });
    await call(join + "/identity", { alias: " " }, 400);
    const one = await member(),
      two = await member();
    await next;
    assert.notEqual(one.token, two.token);
    const message = {
      token: one.token,
      requestId: randomBytes(16).toString("hex"),
      text: "  Une idée, exactement.  ",
    };
    const alerts = once(signal, "refresh");
    const receipts = await Promise.all(
      [message, message, { ...message, token: two.token }].map((m) => call(join + "/ideas", m)),
    );
    await alerts;
    assert.equal(receipts[0].id, receipts[1].id);
    assert.notEqual(receipts[0].id, receipts[2].id);
    const other = await call(await make());
    await call("participate/" + other.code + "/ideas", message, 403);
    await call(join + "/ideas", { ...message, author: "Usurpé" }, 400);
    const publicData = await call(join);
    assert.equal(publicData.pops, undefined);
    assert.equal(publicData.charterId, undefined);
    const current = await published(() => call(path), 2);
    assert.equal(current.pops.length, 2);
    assert.deepEqual(current.pops.map(p=>p.phone),[1,2]);
    assert(current.pops.every(p=>p.author==="Alex"&&!p.authorId));
    assert.equal(current.pops[0].source, message.text);
    assert.equal(current.participants, 2);
    assert.equal(current.sharing, null);
    assert(!JSON.stringify(current).includes(one.token));
    const cmd = (body, status) => call(path + "/commands", body, status);
    const id = receipts[0].id;
    await cmd({ type: "edit", id, text: "Correction", keyword: "Exemple", version: 1 });
    await cmd({ type: "edit", id, text: "Vieille copie", keyword: "Ancien", version: 1 }, 409);
    await cmd({ type: "read", ids: [id], detail: true });
    await cmd({ type: "position", id, x: 0.3, y: 0.6 });
    const edited = (await call(path)).pops.find((p) => p.id === id);
    assert.equal(edited.text, "Correction");
    assert.equal(edited.source, message.text);
    assert.equal(edited.author, "Alex");
    assert(edited.detail);
    const toggle = () => cmd({ type: "read", ids: [id], detail: "toggle" });
    await Promise.all([toggle(), toggle()]);
    assert.equal((await call(path)).pops.find((p) => p.id === id).detail, true);
    assert.deepEqual(edited.position, { x: 0.3, y: 0.6 });
    await cmd({ type: "remove", id, deleted: true });
    assert.equal((await call("workshops")).find((s) => s.id === host.id).count, 1);
    await cmd({ type: "remove", id, deleted: false });
    await cmd({ type: "status", open: false });
    const another = { ...message, requestId: randomBytes(16).toString("hex") };
    await call(join + "/ideas", another, 409);
    assert((await call(join + "/ideas", message)).duplicate);
    await cmd({ type: "status", open: true });
    await call(join + "/ideas", another);
    assert.equal((await published(() => call(path), 3)).pops.length, 3);
  },
);

test(
  "L’accès participant reste séparé et la séance survit au redémarrage sans réactiver le partage",
  { timeout: 30000 },
  async (t) => {
    const { LiveHub } = require("../dist/apps/api/live");
    const { createServer } = require("node:net");
    const { mkdtemp, rm } = require("node:fs/promises");
    const { join } = require("node:path");
    const { tmpdir } = require("node:os");
    const directory = await mkdtemp(join(tmpdir(), "ideosphere-collect-"));
    delete process.env.DATABASE_URL;
    process.env.PGLITE_DIR = directory;
    process.env.NODE_ENV = "test";
    const getPort = createServer().listen(0, "127.0.0.1");
    await once(getPort, "listening");
    process.env.PARTICIPANT_PORT = String(getPort.address().port);
    await new Promise((resolve) => getPort.close(resolve));
    let app;
    t.after(async () => {
      if (app) await app.close();
      await rm(directory, { force: true, recursive: true });
    });
    async function start() {
      app = await makeApp();
      mockKeywords(app);
      app.get(LiveHub).address = () => "127.0.0.1";
      await app.listen(0, "127.0.0.1");
      return await app.getUrl();
    }
    async function call(origin, path, body, status = body ? 201 : 200, method = "POST") {
      const response = await fetch(
        origin + "/api/" + path,
        body
          ? {
              method,
              headers: { Origin: origin, "Content-Type": "application/json" },
              body: JSON.stringify(body),
            }
          : {},
      );
      assert.equal(response.status, status);
      if (status !== 403) return response.json();
    }
    const base = await start();
    const { id: charterId, ...charter } = (await call(base, "settings")).charters[0];
    const { id } = await call(base, "workshops", {
      charterId,
      open: false,
      title: "Atelier test",
      question: "",
      minutes: 0,
    });
    const path = "workshops/" + id;
    const before = await call(base, path);
    assert.equal(before.status, "ready");
    await call(base, path + "/share", { enabled: true }, 409);
    await call(
      base,
      "charters/" + charterId,
      { ...charter, theme: { ...charter.theme, heading: "fraunces" } },
      200,
      "PUT",
    );
    await call(base, path + "/commands", { type: "status", open: true });
    const { url } = await call(base, path + "/share", { enabled: true });
    const guest = new URL(url).origin;
    const session = "participate/" + before.code;
    const publicView = await call(guest, session);
    assert.deepEqual(publicView.theme, charter.theme);
    assert.equal(publicView.question, "");
    assert.equal(publicView.minutes, 0);
    for (const key of [
      "pops",
      "code",
      "participants",
      "ai",
      "sharing",
      "otherShare",
      "charterId",
      "charterName",
      "client",
    ])
      assert.equal(key in publicView, false);
    for (const forbidden of [
      "settings",
      "workshops",
      path,
      "participate/autre",
      "models/connections",
      "models",
      "charters",
      "charters/" + charterId,
    ]) {
      await call(guest, forbidden, undefined, 403);
    }
    await call(guest, path + "/commands", { type: "status", open: false }, 403);
    const { token } = await call(guest, session + "/identity", { alias: "Camille" });
    const body = { token, text: "Des pauses plus longues", requestId: randomBytes(16).toString("hex") };
    const receipt = await call(guest, session + "/ideas", body);
    await published(() => call(base, path), 1);
    await call(base, path + "/commands", { type: "read", detail: true, ids: [receipt.id] });
    await t.test(
      "Transférer le Wi-Fi invalide l’ancien lien et les confirmations périmées",
      async (t) => {
        const next = await call(base, "workshops", {
          charterId,
          open: true,
          title: "Deuxième atelier",
          question: "",
          minutes: 0,
        });
        const target = "workshops/" + next.id;
        const other = await call(base, target);
        assert.equal(other.sharing, null);
        assert.equal(other.otherShare.title, before.title);
        const replace = other.otherShare.version;
        const sharedIds = async () =>
          (await call(base, "workshops")).filter((w) => w.shared).map((w) => w.id);
        const transfer = (to, version, status = 201) =>
          call(base, to + "/share", { enabled: true, replace: version }, status);
        await transfer(target, undefined, 409);
        await call(base, target + "/commands", { type: "status", open: false });
        await transfer(target, replace, 409);
        assert.deepEqual(await sharedIds(), [id]);
        await call(base, target + "/commands", { type: "status", open: true });

        const phone = io(guest, {
          transports: ["websocket"],
          auth: { room: "join:" + before.code },
          extraHeaders: { Origin: guest },
          autoConnect: false,
        });
        t.after(() => {
          phone.disconnect();
        });
        const ready = once(phone, "refresh");
        phone.connect();
        await ready;
        const disconnected = once(phone, "disconnect");
        const switched = await transfer(target, replace);
        await disconnected;
        assert.equal(switched.url, guest + "/?participer=" + other.code);
        assert.deepEqual(await sharedIds(), [next.id]);
        assert.equal((await fetch(url)).status, 403);
        await call(guest, session, undefined, 403);
        await call(guest, session + "/ideas", body, 403);
        await call(guest, target + "/share", { enabled: false }, 403);
        const view = await call(guest, "participate/" + other.code);
        assert.equal(view.title, other.title);
        assert.equal("otherShare" in view, false);
        const old = await call(base, path);
        assert.equal(old.sharing, null);
        assert.equal(old.status, "open");
        assert.equal(old.pops[0].source, body.text);
        assert.equal(old.otherShare.title, other.title);
        await call(base, path + "/share", { enabled: false });
        await transfer(path, replace, 409);
        assert.deepEqual(await sharedIds(), [next.id]);
        await transfer(path, old.otherShare.version);
        await transfer(target, replace, 409);
        assert.deepEqual(await sharedIds(), [id]);
        assert.equal((await call(base, path)).sharing, url);
      },
    );
    await app.close();
    app = undefined;
    await assert.rejects(fetch(guest + "/api/" + session));
    const resumed = await start();
    const after = await call(resumed, path);
    assert.equal(after.sharing, null);
    assert.equal(after.pops.length, 1);
    assert.equal(after.pops[0].detail, true);
    assert.equal(after.pops[0].source, body.text);
    assert.equal(after.pops[0].author, "Camille");
    assert.equal((await call(resumed, session + "/ideas", body)).duplicate, true);
  },
);
