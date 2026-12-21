const { test } = require("node:test");
const assert = require("node:assert/strict");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { mkdtemp, rm } = require("node:fs/promises");
const { Store } = require("../dist/apps/api/store");
const {
  charterSchema,
  modelSettingsSchema,
  original,
  localCollect,
  manual,
  lowContrast,
} = require("../dist/packages/contracts");

test("Les couleurs illisibles, les fontes inconnues et les secrets sont refusés", () => {
  const settings = { name: "Essai", theme: original };
  assert.deepEqual(lowContrast(original), []);
  assert(charterSchema.safeParse(settings).success);
  assert(!modelSettingsSchema.safeParse({ revision: 1, ai: manual() }).success);
  for (const invalid of [
    { theme: { ...original, words: original.background } },
    { theme: { ...original, heading: "url(...)" } },
    { name: "  " },
    { apiKey: "test" },
    { theme: { ...original, groups: ["#ababab"] } },
    { theme: { ...original, groups: Array(11).fill("url(...)") } },
    { ai: { ...manual(), apiKey: "test" } },
  ]) {
    assert.equal(charterSchema.safeParse({ ...settings, ...invalid }).success, false);
  }
});

test("Les chartes sont indépendantes, résistent au redémarrage et rejettent une version périmée", async (t) => {
  const path = await mkdtemp(join(tmpdir(), "ideosphere-test-"));
  const env = { PGLITE_DIR: path };
  let store = await Store.connect(env);
  t.after(async () => {
    await store.onApplicationShutdown();
    await rm(path, { recursive: true, force: true });
  });
  const [reference] = await store.list();
  const charter = await store.create({ name: "Exemple", theme: original });
  const ai = localCollect();
  ai.routes.edit_content = { provider: "ollama", model: "exemple" };
  const change = {
    name: charter.name,
    theme: { ...original, heading: "fraunces", groups: Array(11).fill("#123456") },
  };
  const models = await store.saveModels({ revision: 1, ai });
  const saved = await store.save(charter.id, 1, change);
  assert.equal(saved.revision, 2);
  assert.equal(await store.save(charter.id, 1, { ...change, name: "Conflit" }), undefined);
  await store.onApplicationShutdown();
  store = await Store.connect(env);
  assert.deepEqual(await store.get(charter.id), saved);
  assert.deepEqual(await store.get(reference.id), reference);
  assert.deepEqual(await store.getModels(), models);
  assert.equal((await store.list()).length, 2);
});

test("L’ancienne base conserve ses ateliers, sa charte figée et son modèle local après deux démarrages", async (t) => {
  const { PGlite } = require("@electric-sql/pglite");
  const path = await mkdtemp(join(tmpdir(), "ideosphere-migration-"));
  const old = manual();
  delete old.routes.choose_illustration;
  old.routes.suggest_groups = { provider: "anthropic", model: "private" };
  old.localOnly = false;
  old.routes.summarize_group = { provider: "ollama", model: "test" };
  const db = new PGlite(path);
  const oldId = "00000000-0000-4000-8000-000000000001";
  const workshopId = "00000000-0000-4000-8000-000000000009";
  const pops = [{ source: "Réparer les vélos", keyword: "Vélos" }];
  await db.exec(`CREATE TABLE profiles(id uuid primary key,settings jsonb not null,revision integer not null default 1,created_at timestamptz default now());
   CREATE TABLE collect_sessions(id uuid primary key, code text unique not null,profile_id uuid not null references profiles(id), revision integer not null default 1,data jsonb not null,created_at timestamptz default now())`);
  await db.query("INSERT INTO profiles(id,settings,revision) VALUES($1,$2,8)", [
    oldId,
    JSON.stringify({ name: "Été", theme: { ...original, heading: "manrope" }, ai: old }),
  ]);
  await db.query(
    "INSERT INTO collect_sessions(id,code,profile_id,revision,data) VALUES($1,'code',$2,20,$3)",
    [
      workshopId,
      oldId,
      JSON.stringify({ client: "Printemps", profileRevision: 5, theme: original, pops }),
    ],
  );
  await db.close();
  t.after(() => rm(path, { recursive: true, force: true }));
  for (let i = 0; i < 2; i++) {
    const store = await Store.connect({ PGLITE_DIR: path });
    try {
      const [chart] = await store.list();
      assert.equal(chart.name, "Été");
      assert(!("ai" in chart));
      assert.equal(chart.revision, 8);
      const [saved] = await store.query("SELECT * FROM collect_sessions");
      assert.equal(saved.charter_id, oldId);
      assert.equal(saved.revision, 20);
      assert.deepEqual(saved.data, {
        charterName: "Printemps",
        charterRevision: 5,
        theme: original,
        pops,
      });
      const models = await store.getModels();
      assert.equal(models.revision, 8);
      assert(!("suggest_groups" in models.ai.routes));
      assert.equal(models.ai.routes.summarize_group.model, "test");
      assert.equal(models.ai.routes.choose_illustration.provider, "ollama");
      assert(modelSettingsSchema.safeParse(models).success);
    } finally {
      await store.onApplicationShutdown();
    }
  }
});
test("Les onze couleurs se déclinent en mode automatique ou manuel avec un premier plan lisible", () => {
  const { contrast } = require("../dist/packages/contracts");
  const {
    standardPaints,
    groupColors,
    groupPaint,
    tones,
  } = require("../dist/packages/contracts/palette");
  assert.deepEqual(groupColors(original), standardPaints);
  assert.equal(tones(original).length, 7);
  const custom = { ...original, highlight: "#FFFFAA" };
  assert.equal(groupColors(custom)[0], custom.highlight);
  assert.equal(groupColors(custom).length, 11);
  const palette = Array.from(
    { length: 11 },
    (_, i) => "#" + (i * 25).toString(16).padStart(2, "0").repeat(3),
  );
  assert.deepEqual(groupColors({ ...custom, groups: palette }), palette);
  for (const fill of [...standardPaints, ...palette, "#FFFFFF", "#777777", "#113355", "#44AABB"]) {
    const { ink, selected } = groupPaint(original, fill);
    assert(contrast(ink, fill) >= 4.5);
    assert(contrast(ink, selected) >= 4.5);
  }
});
