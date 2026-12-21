const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createServer, request } = require("node:http");
const { once } = require("node:events");
const { makeApp } = require("../dist/apps/api/main");
const { participantHost } = require("../dist/apps/api/live");
const { mockKeywords } = require("./keywords-fixture.cjs");

test("Le serveur n’accepte qu’un nom DNS explicite pour les invitations HTTPS", () => {
  for (const name of [
    "https://example.org",
    "127.0.0.1:4317",
    "user@example.org",
    "localhost",
    "*.example.org",
    "example.org/partager",
    "example.org?q=1",
    "a..fr",
    "-a.example.org",
  ])
    assert.throws(() => participantHost(name));
  assert.equal(participantHost("atelier.example.org"), "atelier.example.org");
});

test("KVM 2 · Qwen Linux, Whisper privé, QR HTTPS et accès séparé pour le facilitateur", async (t) => {
  delete process.env.DATABASE_URL;
  process.env.NODE_ENV = "test";
  process.env.PGLITE_DIR = "memory://";
  process.env.IDEOSPHERE_PRESET = "kvm2";
  const domain = "atelier.example.org";
  process.env.PARTICIPANT_HOST = domain;
  const server = createServer().listen(0, "127.0.0.1");
  await once(server, "listening");
  const port = server.address().port;
  process.env.PARTICIPANT_PORT = String(port);
  await new Promise((r) => server.close(r));
  const app = await makeApp();
  t.after(() => app.close());
  mockKeywords(app);
  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl();
  const api = async (path, data) => {
    const res = await fetch(
      base + "/api/" + path,
      data
        ? {
            method: "POST",
            headers: { origin: base, "content-type": "application/json" },
            body: JSON.stringify(data),
          }
        : {},
    );
    assert(res.ok, path);
    return res.json();
  };
  const { models, charters } = await api("settings");
  const { routes } = models.ai;
  assert.equal(models.ai.localOnly, true);
  assert.equal(routes.edit_content.model, "qwen3.5:4b");
  assert.equal(routes.transcribe.provider, "local");
  assert.equal(routes.embed_pops.model, "qwen3-embedding:0.6b");
  const { id } = await api("workshops", {
    charterId: charters[0].id,
    title: "Test",
    question: "Question",
    minutes: 0,
    open: true,
    context: "Confidentiel",
  });
  const path = "workshops/" + id;
  const { code, online } = await api(path);
  assert(online);
  const { url } = await api(path + "/share", { enabled: true });
  assert.equal(url, "https://" + domain + "/?participer=" + code);
  const guest = (route, body, origin = "https://" + domain, host = domain) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          hostname: "127.0.0.1",
          port,
          path: route,
          method: body ? "POST" : "GET",
          headers: { host, origin, "content-type": "application/json" },
        },
        (r) => {
          let text = "";
          r.on("data", (b) => (text += b));
          r.on("end", () => resolve({ status: r.statusCode, text }));
        },
      );
      req.on("error", reject);
      req.end(body ? JSON.stringify(body) : undefined);
    });
  const entry = "/api/participate/" + code;
  const allowed = await guest(entry);
  assert.equal(allowed.status, 200);
  assert(!allowed.text.includes("Confidentiel"));
  const body = { alias: "Table 1" };
  assert.equal((await guest(entry + "/identity", body, "http://" + domain)).status, 403);
  assert.equal(
    (await guest(entry, undefined, "https://wrong.example.org", "wrong.example.org")).status,
    403,
  );
  assert.equal((await guest(entry + "/identity", body)).status, 201);
  for (const target of [
    "/api/settings",
    "/api/models",
    "/api/" + path,
    "/api/" + path + "/rewrite",
    "/api/participate/incorrect",
  ])
    assert.equal((await guest(target)).status, 403);
  assert.equal((await guest("/api/" + path + "/rewrite", {})).status, 403);
  await api(path + "/share", { enabled: false });
  assert.equal((await api(path)).sharing, null);
});
