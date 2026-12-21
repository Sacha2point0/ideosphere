// Run from the application container, never through an Internet-facing listener.
const assert = require("node:assert/strict");
async function json(url, body) {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(180000),
    ...(body
      ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
      : {}),
  });
  assert(res.ok, "Échec " + url + " (" + res.status + ")");
  return res.json();
}
(async () => {
  const base = "http://127.0.0.1:4317/api/";
  assert((await json(base + "health")).ok);
  const { ai } = await json(base + "models");
  assert(ai.localOnly, "Le serveur initial doit être local uniquement.");
  assert.equal(ai.routes.transcribe?.provider, "local");
  const started = Date.now();
  const response = await json("http://127.0.0.1:11434/v1/chat/completions", {
    model: ai.routes.edit_content.model,
    messages: [{ role: "user", content: "Réponds uniquement par le mot vélo." }],
    reasoning_effort: "none",
    max_tokens: 28,
  });
  assert(response.choices[0].message.content.trim());
  console.log("Qwen texte", Date.now() - started, "ms");
  const vectors = await json("http://127.0.0.1:11434/v1/embeddings", {
    model: ai.routes.embed_pops.model,
    input: ["Venir à vélo.", "Se déplacer à bicyclette."],
  });
  assert(vectors.data.length === 2 && vectors.data[0].embedding.length > 1);
  const health = await fetch("http://127.0.0.1:8080/health", { signal: AbortSignal.timeout(12000) });
  assert(health.ok);
  console.log("Application, PostgreSQL, Qwen, vecteurs et disponibilité de Whisper vérifiés.");
})().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
