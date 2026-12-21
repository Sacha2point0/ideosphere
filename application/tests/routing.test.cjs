const { test } = require("node:test");
const assert = require("node:assert/strict");
const { AIRouter } = require("../dist/packages/ai");
const { aiSchema, manual, taskIds } = require("../dist/packages/contracts");
const mockChat = { kind: "chat", instructions: "Répondre en français", text: "Exemple" };
const success = { choices: [{ message: { content: "Bonjour" } }] };
const setup = (provider, model = "exemple", task = "suggest_keyword", localOnly = true) => {
  const ai = manual();
  ai.localOnly = localOnly;
  ai.routes[task] = { provider, model };
  return ai;
};

test("Le JSON contraint d’Ollama reste limité à la demande structurée", async () => {
  const calls = [];
  const router = new AIRouter({}, async (url, opts) => {
    calls.push(JSON.parse(opts.body));
    return Response.json(success);
  });
  const ai = setup("ollama", "qwen3.5:4b-mlx", "choose_illustration");
  const outputSchema = { type: "object", properties: { groups: { type: "array" } } };
  await router.run(ai, "choose_illustration", { ...mockChat, outputSchema });
  await router.run(ai, "choose_illustration", mockChat);
  assert.equal(calls[0].reasoning_effort, "none");
  assert.deepEqual(calls[0].response_format.json_schema.schema, outputSchema);
  assert.equal(calls[1].reasoning_effort, undefined);
  assert.equal(calls[1].response_format, undefined);
});

test("Le routeur bloque les tâches explicitement désactivées sans appel", async () => {
  let calls = 0;
  const router = new AIRouter({}, async () => {
    calls++;
  });
  assert.equal(taskIds.length, 8);
  assert.deepEqual(Object.values(manual().routes), Array(8).fill(null));
  await assert.rejects(router.run(manual(), "suggest_keyword", mockChat), { code: "disabled" });
  assert.equal(calls, 0);
});

test("Le serveur refuse les routes externes en mode local, les champs inconnus et les capacités incompatibles", async () => {
  let calls = 0;
  const router = new AIRouter({ OPENAI_API_KEY: "test" }, async () => {
    calls++;
  });
  for (const ai of [
    setup("openai"),
    setup("ollama", "modele:cloud"),
    setup("ollama", "modele-cloud"),
    setup("ollama", "exemple", "transcribe"),
    setup("local", "  "),
    { ...manual(), url: "https://example.invalid" },
  ]) {
    assert.equal(aiSchema.safeParse(ai).success, false);
    await assert.rejects(router.run(ai, "suggest_keyword", mockChat), { code: "incompatible" });
  }
  assert.throws(() => new AIRouter({ LOCAL_AI_BASE_URL: "https://example.invalid/v1" }));
  assert.throws(
    () => new AIRouter({ CUSTOM_AI_BASE_URL: "http://example.invalid/v1", CUSTOM_AI_KEY: "test" }),
  );
  assert.equal(calls, 0);
});

test("Une panne locale ne déclenche aucun secours externe et les erreurs sont neutralisées", async () => {
  const calls = [];
  const router = new AIRouter({ OPENAI_API_KEY: "test" }, async (url, opts) => {
    calls.push(url);
    assert.equal(opts.redirect, "error");
    assert.equal(opts.headers.Authorization, undefined);
    return new Response("contenu confidentiel", { status: 503 });
  });
  const ai = setup("ollama", "modele:3b");
  await assert.rejects(router.run(ai, "suggest_keyword", mockChat), { message: "unavailable" });
  assert.deepEqual(calls, ["http://127.0.0.1:11434/v1/chat/completions"]);
});

test("Chaque tâche utilise son propre modèle et les clés du bon fournisseur", async () => {
  const calls = [];
  const router = new AIRouter(
    { OPENAI_API_KEY: "cle-a", MISTRAL_API_KEY: "cle-b" },
    async (url, opts) => {
      calls.push([url, opts.headers.Authorization, JSON.parse(opts.body).model]);
      return Response.json(success);
    },
  );
  const ai = setup("openai", "texte-a", "edit_content", false);
  ai.routes.choose_illustration = { provider: "mistral", model: "texte-b" };
  assert.equal(await router.run(ai, "edit_content", mockChat), "Bonjour");
  await router.run(ai, "choose_illustration", mockChat);
  assert.deepEqual(calls, [
    ["https://api.openai.com/v1/chat/completions", "Bearer cle-a", "texte-a"],
    ["https://api.mistral.ai/v1/chat/completions", "Bearer cle-b", "texte-b"],
  ]);
  assert.doesNotMatch(JSON.stringify(router.catalog()), /cle-|https:/);
});

test("Les vecteurs sont remis dans l’ordre et les dimensions incohérentes sont rejetées", async () => {
  const vectors = [
    { index: 1, embedding: [3, 4] },
    { index: 0, embedding: [1, 2] },
  ];
  const router = new AIRouter({}, async (url) => {
    assert.match(url, /\/embeddings$/);
    return Response.json({ data: vectors });
  });
  const ai = setup("ollama", "vecteurs", "embed_pops");
  const input = { kind: "embedding", texts: ["A", "B"] };
  assert.deepEqual(await router.run(ai, "embed_pops", input), [
    [1, 2],
    [3, 4],
  ]);
  vectors[0].embedding.pop();
  await assert.rejects(router.run(ai, "embed_pops", input), { code: "invalid" });
  await assert.rejects(router.run(ai, "embed_pops", mockChat), { code: "incompatible" });
});

test("La transcription peut cibler un service local distinct", async () => {
  const router = new AIRouter({ LOCAL_AI_BASE_URL: "http://127.0.0.1:9000/v1/" }, async (url, opts) => {
    assert.equal(url, "http://127.0.0.1:9000/v1/audio/transcriptions");
    assert.equal(opts.body.get("model"), "voix");
    assert.equal(opts.body.get("language"), "fr");
    assert.equal(opts.body.get("file").name, "test.wav");
    return Response.json({ text: "Une idée." });
  });
  const input = { kind: "audio", audio: new Blob(["test"]), filename: "test.wav" };
  assert.equal(await router.run(setup("local", "voix", "transcribe"), "transcribe", input), "Une idée.");
});

test("Une clé manquante ou une réponse invalide ne provoque aucune substitution", async () => {
  let calls = 0;
  const router = new AIRouter({}, async () => {
    calls++;
    return Response.json({});
  });
  await assert.rejects(
    router.run(setup("openai", "test", "edit_content", false), "edit_content", mockChat),
    { code: "unconfigured" },
  );
  await assert.rejects(router.run(setup("ollama"), "suggest_keyword", mockChat), { code: "invalid" });
  assert.equal(calls, 1);
});

test("Une clé temporaire ne sert qu’au client et au fournisseur choisis", async () => {
  const calls = [];
  const router = new AIRouter({}, async (url, opts) => {
    calls.push([url, opts.headers.Authorization]);
    return Response.json(success);
  });
  const ai = setup("kimi", "modele-test", "edit_content", false);
  assert.throws(() => router.setTemporaryKey("a", "custom", "test"), { code: "incompatible" });
  assert.equal(router.setTemporaryKey("a", "kimi", "factice-alpha").kimi, "temporary");
  assert.doesNotMatch(JSON.stringify(router.connections("a")), /factice-alpha/);
  assert.equal(router.connections("b").kimi, "missing");
  assert.equal(new AIRouter({}).connections("a").kimi, "missing");
  await assert.rejects(router.run(ai, "edit_content", mockChat, "b"), { code: "unconfigured" });
  await assert.rejects(
    router.run(setup("openai", "test", "edit_content", false), "edit_content", mockChat, "a"),
    { code: "unconfigured" },
  );
  await assert.rejects(router.run({ ...ai, localOnly: true }, "edit_content", mockChat, "a"), {
    code: "incompatible",
  });
  await router.run(ai, "edit_content", mockChat, "a");
  assert.equal(router.setTemporaryKey("a", "kimi", null).kimi, "missing");
  await assert.rejects(router.run(ai, "edit_content", mockChat, "a"), { code: "unconfigured" });
  assert.deepEqual(calls, [["https://api.moonshot.ai/v1/chat/completions", "Bearer factice-alpha"]]);
});

test("Une autre API suit l’adresse HTTPS du serveur, sans écraser ses clés", async () => {
  const calls = [];
  const router = new AIRouter(
    { CUSTOM_AI_BASE_URL: "https://provider.example/v1", MISTRAL_API_KEY: "configure" },
    async (url, request) => {
      calls.push([url, request.headers.Authorization, request.redirect]);
      return Response.json(success);
    },
  );
  assert.throws(() => router.setTemporaryKey("a", "mistral", "temp"), { code: "incompatible" });
  router.setTemporaryKey("a", "custom", "exemple");
  await router.run(
    setup("custom", "modele", "summarize_group", false),
    "summarize_group",
    mockChat,
    "a",
  );
  assert.deepEqual(calls, [["https://provider.example/v1/chat/completions", "Bearer exemple", "error"]]);
  assert.equal(aiSchema.safeParse(setup("kimi", "texte", "transcribe", false)).success, false);
  assert.equal(aiSchema.safeParse(setup("kimi", "texte", "embed_pops", false)).success, false);
});
