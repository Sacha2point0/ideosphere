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
    (await send("charters", { name: "Inconnu" }, "POST", "https://example.invalid")).status,
    403,
  );
  assert(!("profiles" in result));
  const models = result.models,
    path = "models";
  const { theme } = result.charters[0];
  const saved = await send("charters", { name: "Charte confidentielle", theme });
  assert.equal(saved.status, 201);
  const copy = await saved.json();
  assert(!("ai" in copy));
  await t.test(
    "Appliquer volontairement une charte conserve le contenu et la configuration IA",
    async () => {
      const read = async (path) => (await fetch(base + "/api/" + path)).json();
      const fields = { title: "Préparation", question: "Quel exemple ?", minutes: 3 };
      const create = { ...fields, open: false, charterId: copy.id, charterRevision: copy.revision };
      const { id: sessionId } = await (await send("workshops", create)).json();
      const route = "workshops/" + sessionId;
      const before = await read(route);
      const custom = { ...theme, groups: Array(11).fill("#123456") };
      const update = { revision: copy.revision, name: "Charte revue", theme: custom };
      const edited = await send("charters/" + copy.id, update, "PUT");
      assert.equal(edited.status, 200);
      const changed = await edited.json();
      assert.equal((await send("workshops", create)).status, 409);
      assert.deepEqual((await read(route)).theme, theme);
      const configure = {
        ...fields,
        type: "configure",
        charter: { id: copy.id, revision: copy.revision },
      };
      assert.equal((await send(route + "/commands", configure)).status, 409);
      configure.charter.revision = changed.revision;
      assert.equal((await send(route + "/commands", configure)).status, 201);
      const after = await read(route);
      assert.deepEqual(after.theme, custom);
      assert.equal(after.charterName, changed.name);
      assert.deepEqual(after.timer, before.timer);
      assert.deepEqual(after.board, before.board);
      assert.deepEqual((await read("participate/" + after.code)).theme, custom);
      assert.deepEqual(await read("models"), models);
      assert.equal(
        (
          await send(
            "charters/" + copy.id,
            { ...update, name: copy.name, revision: changed.revision },
            "PUT",
          )
        ).status,
        200,
      );
    },
  );
  assert.equal((await send("charters", { name: "Charte confidentielle", theme })).status, 409);
  assert.equal((await send("charters", { name: "Confusion", theme, ai: models.ai })).status, 400);
  assert.equal((await send("clients", { name: "Ancien" })).status, 404);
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
    { ...temporary, action: "save" },
    { ...temporary, action: "read" },
    { provider: "kimi", action: "remember" },
    { provider: "kimi", action: "forget" },
    { provider: "kimi", action: "save", key: null },
  ]) {
    assert.equal((await send(keys, invalid, "PUT")).status, 400);
  }
  assert.equal(
    (await send(keys, { ...temporary, key: null }, "PUT", "https://example.invalid")).status,
    403,
  );
  assert.equal((await (await send(keys, { ...temporary, key: null }, "PUT")).json()).kimi, "missing");
  await t.test("La console Mac renvoie seulement l’état de la clé mémorisée", async () => {
    const { AIRouter } = require("../dist/packages/ai");
    const operations = [];
    await app.get(AIRouter).attachKeyStore(async (op, provider, key) => {
      operations.push([op, provider, key]);
      return op === "list" ? "" : "ok";
    });
    const updated = await (await send(keys, { ...temporary, action: "save" }, "PUT")).json();
    assert.equal(updated.keyStorage, "available");
    assert.equal(updated.kimi, "saved");
    assert.doesNotMatch(JSON.stringify(updated), /secret-synthetique/);
    assert.doesNotMatch(await (await fetch(base + "/api/settings")).text(), /secret-synthetique/);
    assert.equal((await send(keys, { provider: "kimi", action: "read" }, "PUT")).status, 400);
    assert.equal((await send(keys, { provider: "kimi", key: null }, "PUT")).status, 400);
    assert.equal((await send(keys, { provider: "openai", action: "forget" }, "PUT")).status, 400);
    const removed = await (await send(keys, { provider: "kimi", action: "forget" }, "PUT")).json();
    assert.equal(removed.kimi, "missing");
    assert.deepEqual(operations, [
      ["list", undefined, undefined],
      ["save", "kimi", temporary.key],
      ["forget", "kimi", undefined],
    ]);
  });
  models.ai.routes.suggest_keyword = { provider: "openai", model: "test" };
  assert.equal((await send(path, models, "PUT")).status, 400);
  models.ai.routes.suggest_keyword.provider = "ollama";
  assert.equal((await send(path, models, "PUT")).status, 200);
  assert.equal((await send(path, models, "PUT")).status, 409);
  assert.equal(calls.length, 0);
  const probe = { task: "suggest_keyword", revision: 2, confirmRemote: false };
  assert.equal((await send(path + "/probe", { ...probe, text: "Données privées" })).status, 400);
  assert.equal((await send(path + "/probe", probe)).status, 201);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].path, "/v1/chat/completions");
  assert.equal(calls[0].body.messages[1].content, "Le jardin est ouvert le mercredi.");
  assert.doesNotMatch(JSON.stringify(calls), /confidentiel|privées/);
  models.revision = 2;
  models.ai.localOnly = false;
  models.ai.routes.suggest_keyword.provider = "openai";
  assert.equal((await send(path, models, "PUT")).status, 200);
  assert.equal((await send(path + "/probe", { ...probe, revision: 3 })).status, 400);
  assert.equal((await send(path + "/probe", probe)).status, 409);
});
