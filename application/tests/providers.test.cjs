const { test } = require("node:test");
const assert = require("node:assert/strict");
const { AIRouter } = require("../dist/packages/ai");
const { manual, aiSchema, taskIds, primaryProviders } = require("../dist/packages/contracts");
const { suggestion } = require("../dist/packages/contracts/suggestions");

const chat = { kind: "chat", instructions: "Propose un libellé.", text: "Des réunions plus courtes" };
function select(task, provider) {
  const settings = manual();
  settings.localOnly = false;
  settings.routes[task] = suggestion(task, provider);
  return settings;
}
function response(parts, finishReason = "STOP") {
  return Response.json({ candidates: [{ content: { parts }, finishReason }] });
}

test("La proposition couvre les huit tâches. Les propositions ne modifient pas un profil désactivé", () => {
  const draft = manual();
  draft.localOnly = false;
  for (const task of taskIds) draft.routes[task] = suggestion(task);
  assert.equal(aiSchema.safeParse(draft).success, true);
  assert.deepEqual(
    new Set(Object.values(draft.routes).map((r) => r.provider)),
    new Set(primaryProviders),
  );
  assert(Object.values(manual().routes).every((x) => x === null));
  for (const task of ["transcribe", "embed_pops"]) {
    const bad = select(task, "anthropic");
    bad.routes[task].model = "claude-sonnet-4-6";
    assert.equal(aiSchema.safeParse(bad).success, false);
  }
});

test("Claude envoie les consignes dans system et conserve seulement la réponse texte", async () => {
  const calls = [];
  const router = new AIRouter({ ANTHROPIC_API_KEY: "exemple-claude" }, async (url, req) => {
    calls.push([url, req.headers, JSON.parse(req.body)]);
    return Response.json({
      content: [
        { type: "thinking", thinking: "privé" },
        { type: "text", text: "Réunions " },
        { type: "text", text: "courtes" },
      ],
      stop_reason: "end_turn",
    });
  });
  const result = await router.run(
    select("summarize_group", "anthropic"),
    "summarize_group",
    chat,
    "alpha",
  );
  assert.equal(result, "Réunions courtes");
  const [url, h, body] = calls[0];
  assert.equal(url, "https://api.anthropic.com/v1/messages");
  assert.equal(h["x-api-key"], "exemple-claude");
  assert.equal(h["anthropic-version"], "2023-06-01");
  assert.equal(h.Authorization, undefined);
  assert.equal(body.system, chat.instructions);
  assert.equal(body.model, "claude-sonnet-4-6");
  assert(body.max_tokens > 0);
  assert.deepEqual(body.messages, [{ role: "user", content: chat.text }]);
});

test("Gemini utilise sa propre clé de client, sans secret dans l’URL ni dans les données", async () => {
  const calls = [];
  const router = new AIRouter({ OPENAI_API_KEY: "exemple-openai" }, async (url, req) => {
    calls.push([url, req.headers, JSON.parse(req.body)]);
    return response([{ thought: true, text: "interne" }, { text: "Réunions" }]);
  });
  router.setTemporaryKey("alpha", "gemini", "exemple-gemini");
  const settings = select("suggest_keyword", "gemini");
  await assert.rejects(router.run(settings, "suggest_keyword", chat, "beta"), { code: "unconfigured" });
  assert.equal(await router.run(settings, "suggest_keyword", chat, "alpha"), "Réunions");
  assert.equal(calls.length, 1);
  const [url, h, body] = calls[0];
  assert.equal(
    url,
    "https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash:generateContent",
  );
  assert.equal(h["x-goog-api-key"], "exemple-gemini");
  assert.equal(h.Authorization, undefined);
  assert.equal(body.systemInstruction.parts[0].text, chat.instructions);
  assert.equal(body.contents[0].parts[0].text, chat.text);
  assert.doesNotMatch(JSON.stringify([url, body, router.connections("alpha")]), /exemple-/);
  settings.routes.suggest_keyword.model = "models/../../chemin";
  await assert.rejects(router.run(settings, "suggest_keyword", chat, "alpha"), { code: "incompatible" });
  assert.equal(calls.length, 1);
});

test("Gemini traite les phrases en conservant l’ordre des vecteurs", async () => {
  const calls = [];
  const router = new AIRouter({ GEMINI_API_KEY: "test" }, async (url, req) => {
    calls.push([url, JSON.parse(req.body)]);
    return Response.json({ embeddings: [{ values: [1, 2] }, { values: [3, 4] }] });
  });
  const settings = select("embed_pops", "gemini");
  const result = await router.run(settings, "embed_pops", { kind: "embedding", texts: ["a", "b"] });
  assert.deepEqual(result, [
    [1, 2],
    [3, 4],
  ]);
  const [url, body] = calls[0];
  assert.match(url, /models\/gemini-embedding-2:batchEmbedContents$/);
  assert.deepEqual(
    body.requests.map((r) => r.content.parts[0].text),
    ["a", "b"],
  );
  assert(body.requests.every((r) => r.model === "models/gemini-embedding-2"));
  await assert.rejects(router.run(settings, "embed_pops", { kind: "embedding", texts: ["a"] }), {
    code: "invalid",
  });
});

test("Gemini reçoit un fragment audio encodé et refuse les formats inattendus", async () => {
  const calls = [];
  const router = new AIRouter({ GEMINI_API_KEY: "test" }, async (url, req) => {
    calls.push(JSON.parse(req.body));
    return response([{ text: "Texte transcrit." }]);
  });
  const settings = select("transcribe", "gemini");
  const input = {
    kind: "audio",
    filename: "fichier-prive.webm",
    audio: new Blob(["simulation"], { type: "audio/webm;codecs=opus" }),
  };
  assert.equal(await router.run(settings, "transcribe", input), "Texte transcrit.");
  const parts = calls[0].contents[0].parts;
  assert.equal(parts[1].inlineData.mimeType, "audio/webm");
  assert.equal(Buffer.from(parts[1].inlineData.data, "base64").toString(), "simulation");
  assert.doesNotMatch(JSON.stringify(calls), /fichier-prive/);
  await assert.rejects(
    router.run(settings, "transcribe", {
      ...input,
      audio: new Blob(["fichier"], { type: "text/plain" }),
    }),
    { code: "incompatible" },
  );
  assert.equal(calls.length, 1);
});

test("Le contrôle d’accès aux modèles audio ne transfère aucun enregistrement", async () => {
  const seen = [];
  const router = new AIRouter({ OPENAI_API_KEY: "open", GEMINI_API_KEY: "gem" }, async (url, req) => {
    seen.push([url, req.method, req.body]);
    return Response.json(
      url.includes("googleapis")
        ? { name: "models/gemini-3.1-flash-lite", supportedGenerationMethods: ["generateContent"] }
        : { id: "gpt-transcribe" },
    );
  });
  for (const p of ["openai", "gemini"]) await router.checkAudioModel(select("transcribe", p), "alpha");
  assert.deepEqual(seen, [
    ["https://api.openai.com/v1/models/gpt-transcribe", "GET", undefined],
    ["https://generativelanguage.googleapis.com/v1beta/models/gemini-3.1-flash-lite", "GET", undefined],
  ]);
});

test("Aucune reprise externe ni réponse tronquée pour Claude ou Gemini", async () => {
  for (const p of ["anthropic", "gemini"]) {
    let count = 0;
    const router = new AIRouter(
      { ANTHROPIC_API_KEY: "a", GEMINI_API_KEY: "b", OPENAI_API_KEY: "c" },
      async () => {
        count++;
        return p === "anthropic"
          ? Response.json({ stop_reason: "max_tokens", content: [{ type: "text", text: "partiel" }] })
          : response([{ text: "incomplet" }], "MAX_TOKENS");
      },
    );
    const settings = select("edit_content", p);
    await assert.rejects(router.run({ ...settings, localOnly: true }, "edit_content", chat), {
      code: "incompatible",
    });
    await assert.rejects(router.run(settings, "edit_content", chat), { code: "invalid" });
    assert.equal(count, 1);
  }
});
