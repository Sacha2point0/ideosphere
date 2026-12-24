const { test } = require("node:test");
const assert = require("node:assert/strict");
const { mkdtemp, writeFile, rm } = require("node:fs/promises");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { gestureStatus } = require("../dist/apps/api/gesture-status");
const { guestPath } = require("../dist/apps/api/live");
test("Gestuelle · ne jamais conserver un état actif périmé ni exposer le suivi aux téléphones", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "gestes-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, "etat.json");
  const offline = { mode: "offline", hands: null };
  assert.deepEqual(await gestureStatus(path), offline);
  for (const [mode, hands] of [
    ["standby", 0],
    ["active", 1],
    ["active", 2],
    ["simulation", 1],
    ["blocked", 2],
    ["calibration", 0],
  ]) {
    await writeFile(path, JSON.stringify({ mode, hands, at: Date.now() }));
    assert.deepEqual(await gestureStatus(path), { mode, hands });
  }
  for (const data of [
    "{",
    JSON.stringify({ mode: "active", hands: 1, at: Date.now() - 3000 }),
    JSON.stringify({ mode: "active", hands: 3, at: Date.now() }),
  ]) {
    await writeFile(path, data);
    assert.deepEqual(await gestureStatus(path), offline);
  }
  assert(!guestPath("GET", "/api/gestures/status", "test"));
});
