const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeApp } = require("../dist/apps/api/main");
const { Store } = require("../dist/apps/api/store");
const { AIRouter } = require("../dist/packages/ai");
const { suggestion } = require("../dist/packages/contracts/suggestions");
const { verifyPops } = require("../dist/apps/api/audio");
const { localCollect } = require("../dist/packages/contracts");
test("Whisper local et Sol sont indépendants. Aucun secours réseau quand Whisper est absent", async () => {
  const ai = localCollect();
  ai.localOnly = false;
  ai.routes.extract_pops = suggestion("extract_pops");
  ai.routes.transcribe = suggestion("transcribe", "whisper");
  assert.equal(ai.routes.extract_pops.model, "gpt-6.2-sol");
  const router = new AIRouter({ OPENAI_API_KEY: "fake" }, () => assert.fail("aucun envoi réseau"));
  await assert.rejects(
    router.run(ai, "transcribe", { kind: "audio", audio: new Blob(["x"]), filename: "audio.wav" }),
    { code: "unconfigured" },
  );
  assert.equal(router.catalog().whisper, false);
});
test("Les citations inventées, vides ou altérées sont bloquées", () => {
  const pops = verifyPops(
    JSON.stringify({
      pops: [["Pas de données."], ["pas de données."], ["Pas de données.", "Invention"], [], [" "]].map(
        (sources) => ({ text: "Protection", keyword: "Données", sources }),
      ),
    }),
    "Pas de données.",
  );
  assert.deepEqual(
    pops.map((p) => p.verified),
    [true, false, false, false, false],
  );
});
test("Import sur la console Mac, modèle enregistré, citations et publication atomique", async (t) => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  process.env.IDEOSPHERE_PRESET = "mac";
  process.env.NODE_ENV = "test";
  process.env.OPENAI_API_KEY = "test-key";
  const app = await makeApp();
  const router = app.get(AIRouter);
  const store = app.get(Store);
  const calls = [];
  const transcript = "Je ne veux pas partager les données. Limiter les usages.";
  router.transport = async (url, options) => {
    calls.push(url);
    assert.equal(options.headers.Authorization, "Bearer test-key");
    if (url.endsWith("transcriptions")) {
      assert.equal(options.body.get("model"), "gpt-transcribe");
      assert.deepEqual(options.body.getAll("languages[]"), ["fr"]);
      assert.equal(options.body.has("language"), false);
      assert.equal(options.body.get("file").name, "atelier.m4a");
      assert.equal(await options.body.get("file").text(), "test audio");
      return Response.json({ text: transcript });
    }
    assert.equal(url, "https://api.openai.com/v1/responses");
    const body = JSON.parse(options.body);
    assert.equal(body.model, "gpt-6.2-sol");
    assert.equal(body.input, transcript);
    assert.equal(body.store, false);
    assert.equal(body.text.format.strict, true);
    assert.equal(body.text.format.schema.$schema, undefined);
    assert.deepEqual(body.text.format.schema.properties.pops.items.required, [
      "keyword",
      "text",
      "sources",
    ]);
    const pops = [
      {
        text: "Préserver les données",
        keyword: "Protection",
        sources: ["Je ne veux pas partager les données."],
      },
      { text: "Limiter les usages", keyword: "Usages", sources: ["Limiter les usages."] },
      { text: "Partager", keyword: "Partage", sources: ["Je veux partager"] },
    ];
    return Response.json({
      status: "completed",
      output: [
        { type: "reasoning" },
        { type: "message", content: [{ type: "output_text", text: JSON.stringify({ pops }) }] },
      ],
    });
  };
  await app.listen(0, "127.0.0.1");
  t.after(() => app.close());
  const root = await app.getUrl();
  const send = (path, data) =>
    fetch(root + "/api/" + path, {
      method: "POST",
      headers: { Origin: root, "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
  const create = async () =>
    (
      await (
        await send("workshops", {
          open: true,
          charterId: (await store.list())[0].id,
          title: "Test",
          question: "",
          minutes: 5,
        })
      ).json()
    ).id;
  const id = await create(),
    other = await create();
  const path = "workshops/" + id + "/audio/";
  const upload = (revision = 1, confirm = true, origin = root) =>
    fetch(root + "/api/" + path + "transcribe", {
      method: "POST",
      headers: {
        Origin: origin,
        "X-Audio-Format": "m4a",
        "X-Model-Revision": String(revision),
        "X-Confirm-Remote": String(confirm),
        "Content-Type": "application/octet-stream",
      },
      body: "test audio",
    });
  assert.equal((await upload(1, true, "https://example.org")).status, 403);
  assert.equal((await upload(2)).status, 409);
  assert.equal((await upload(1, false)).status, 400);
  assert.equal(calls.length, 0);
  const trans = await upload();
  assert.equal(trans.status, 201);
  const result = await trans.json();
  assert.equal(result.transcript, transcript);
  const { ticket } = result;
  const request = { ticket, revision: 1, confirmRemote: true };
  assert.equal((await send(path + "extract", { ...request, confirmRemote: false })).status, 400);
  assert.equal((await send("workshops/" + other + "/audio/extract", request)).status, 409);
  assert.equal(calls.length, 1);
  const extract = await send(path + "extract", request);
  assert.equal(extract.status, 201);
  assert.deepEqual(
    (await extract.json()).pops.map((p) => p.verified),
    [true, true, false],
  );
  await send(path + "extract", request);
  const host = async () => (await fetch(root + "/api/workshops/" + id)).json();
  assert.equal((await send(path + "publish", { ticket, indices: [1, 2] })).status, 400);
  assert.equal((await host()).pops.length, 0);
  for (let i = 0; i < 2; i++)
    assert.equal((await send(path + "publish", { ticket, indices: [0] })).status, 201);
  assert.equal(calls.length, 2);
  const current = await host();
  assert.equal(current.pops.length, 1);
  const [p] = current.pops;
  assert.equal(p.source, "Je ne veux pas partager les données.");
  assert.equal(p.recording.transcriber, "gpt-transcribe");
  assert.equal(p.recording.extractor, "gpt-6.2-sol");
  assert.equal(p.keyword, "Protection");
  assert.equal(current.keywords.waiting, 0);
  assert.equal((await send(path + "extract", request)).status, 409);
  const saved = await store.getModels();
  saved.ai.routes.transcribe = suggestion("transcribe", "whisper");
  await store.saveModels(saved);
  const after = await store.getModels();
  assert.equal(after.ai.routes.transcribe.provider, "whisper");
  assert.equal(after.ai.routes.extract_pops.model, "gpt-6.2-sol");
  assert.equal((await upload()).status, 409);
  assert.equal(calls.length, 2);
});
