const { test } = require("node:test");
const assert = require("node:assert/strict");
const { createServer } = require("node:http");
const { once } = require("node:events");
const { makeApp } = require("../dist/apps/api/main");

test("La console protège les écritures et teste le modèle enregistré avec une phrase fictive", async (t) => {
  // Processus de test isolé, sans base ni fournisseur réels.
  delete process.env.DATABASE_URL;
  delete process.env.CUSTOM_AI_BASE_URL;
  delete process.env.MOONSHOT_API_KEY;
  delete process.env.LOCAL_AI_BASE_URL;
  process.env.NODE_ENV = "test";
  process.env.PGLITE_DIR = "memory://";
  process.env.OPENAI_API_KEY = "cle-factice";
  const calls = [];
  const mock = createServer(async (req, res) => {
    let input = "";
    for await (const chunk of req) input += chunk;
    calls.push({ path: req.url, body: JSON.parse(input) });
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ choices: [{ message: { content: "mercredi" } }] }));
  });
  mock.listen(0, "127.0.0.1");
  await once(mock, "listening");
  t.after(() => mock.close());
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:" + mock.address().port + "/v1";
  const app = await makeApp();
  await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const base = await app.getUrl();
  const send = (path, data, method = "POST", origin = base) =>
    fetch(base + "/api/" + path, {
      method,
      headers: { "Content-Type": "application/json", Origin: origin },
      body: JSON.stringify(data),
    });
  const result = await (await fetch(base + "/api/settings")).json();
  assert.doesNotMatch(JSON.stringify(result), /cle-factice|http:/);
  assert.equal(
    (await send("clients", { name: "Inconnu" }, "POST", "https://example.invalid")).status,
    403,
  );
  const { id, ...profile } = await (await send("clients", { name: "Client confidentiel" })).json();
  const path = "clients/" + id;
  const keys = path + "/connections";
  const temporary = { provider: "kimi", key: "secret-synthetique" };
  const keyState = await send(keys, temporary, "PUT");
  assert.equal(keyState.status, 200);
  assert.doesNotMatch(await keyState.text(), /secret-synthetique/);
  const keysFromServer = await (await fetch(base + "/api/" + keys)).json();
  assert.equal(keysFromServer.kimi, "temporary");
  assert.equal(keysFromServer.openai, "server");
  assert.doesNotMatch(JSON.stringify(keysFromServer), /secret-synthetique|cle-factice/);
  assert.doesNotMatch(await (await fetch(base + "/api/settings")).text(), /secret-synthetique/);
  for (const invalid of [
    { ...temporary, url: "https://invalid.example" },
    { ...temporary, provider: "local" },
    { ...temporary, provider: "openai" },
    { ...temporary, provider: "custom" },
    { ...temporary, key: "" },
  ]) {
    assert.equal((await send(keys, invalid, "PUT")).status, 400);
  }
  assert.equal(
    (await send(keys, { ...temporary, key: null }, "PUT", "https://example.invalid")).status,
    403,
  );
  assert.equal((await (await send(keys, { ...temporary, key: null }, "PUT")).json()).kimi, "missing");
  profile.ai.routes.suggest_keyword = { provider: "openai", model: "test" };
  assert.equal((await send(path, profile, "PUT")).status, 400);
  profile.ai.routes.suggest_keyword.provider = "ollama";
  assert.equal((await send(path, profile, "PUT")).status, 200);
  assert.equal((await send(path, profile, "PUT")).status, 409);
  assert.equal(calls.length, 0);
  const probe = { task: "suggest_keyword", revision: 2, confirmRemote: false };
  assert.equal((await send(path + "/probe", { ...probe, text: "Données privées" })).status, 400);
  assert.equal((await send(path + "/probe", probe)).status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/v1/chat/completions");
  assert.equal(calls[0].body.messages[1].content, "Le jardin est ouvert le mercredi.");
  assert.doesNotMatch(JSON.stringify(calls), /confidentiel|privées/);
  profile.revision = 2;
  profile.ai.localOnly = false;
  profile.ai.routes.suggest_keyword.provider = "openai";
  assert.equal((await send(path, profile, "PUT")).status, 200);
  assert.equal((await send(path + "/probe", { ...probe, revision: 3 })).status, 400);
  assert.equal((await send(path + "/probe", probe)).status, 409);
});
