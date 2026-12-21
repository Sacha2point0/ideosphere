const { test } = require("node:test");
const assert = require("node:assert/strict");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { mkdtemp, rm } = require("node:fs/promises");
const { Store } = require("../dist/apps/api/store");
const {
  profileSchema,
  original,
  localCollect,
  manual,
  lowContrast,
} = require("../dist/packages/contracts");

test("Les couleurs illisibles, les fontes inconnues et les secrets sont refusés", () => {
  const settings = { name: "Essai", theme: original, ai: localCollect() };
  assert.deepEqual(lowContrast(original), []);
  assert(profileSchema.safeParse(settings).success);
  assert(!profileSchema.safeParse({ ...settings, ai: manual() }).success);
  for (const invalid of [
    { theme: { ...original, words: original.background } },
    { theme: { ...original, heading: "url(...)" } },
    { name: "  " },
    { apiKey: "test" },
    { ai: { ...manual(), apiKey: "test" } },
  ]) {
    assert.equal(profileSchema.safeParse({ ...settings, ...invalid }).success, false);
  }
});

test("Les profils sont indépendants, résistent au redémarrage et rejettent une version périmée", async (t) => {
  const path = await mkdtemp(join(tmpdir(), "ideosphere-test-"));
  const env = { PGLITE_DIR: path };
  let store = await Store.connect(env);
  t.after(async () => {
    await store.onApplicationShutdown();
    await rm(path, { recursive: true, force: true });
  });
  const [reference] = await store.list();
  const client = await store.create("Exemple");
  const ai = localCollect();
  ai.routes.edit_content = { provider: "ollama", model: "exemple" };
  const change = { name: client.name, theme: { ...original, heading: "fraunces" }, ai };
  const saved = await store.save(client.id, 1, change);
  assert.equal(saved.revision, 2);
  assert.equal(await store.save(client.id, 1, { ...change, name: "Conflit" }), undefined);
  await store.onApplicationShutdown();
  store = await Store.connect(env);
  assert.deepEqual(await store.get(client.id), saved);
  assert.deepEqual(await store.get(reference.id), reference);
  assert.equal((await store.list()).length, 2);
});
