const { test } = require("node:test");
const assert = require("node:assert/strict");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const fs = require("node:fs/promises");
const { gzipSync, gunzipSync } = require("node:zlib");
const { Snapshots, restoreSnapshot } = require("../dist/apps/api/snapshots");
const { Store } = require("../dist/apps/api/store");
const { localIdentity } = require("../dist/apps/api/local-tls");
const { verifyChain, publicIdentity, directIdentity } = require("../dist/apps/api/public-lan");
const { guestPath } = require("../dist/apps/api/live");
async function temporary(t) {
  const dir = await fs.mkdtemp(join(tmpdir(), "ideosphere-tests-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  return dir;
}
test("Sauvegarde cohérente, permissions privées, dédoublonnage et restauration sans écrasement", async (t) => {
  const dir = await temporary(t);
  const db = await Store.connect({ PGLITE_DIR: "memory://" });
  t.after(() => db.onApplicationShutdown());
  const destination = join(dir, "sauvegardes");
  const copies = new Snapshots(db, destination);
  await copies.save();
  const first = copies.last;
  assert(first && !copies.failed);
  await copies.save();
  assert.equal((await fs.readdir(destination)).length, 1);
  const charter = (await db.list())[0];
  const id = "00000000-0000-4000-8000-000000000022";
  await db.query(
    "INSERT INTO collect_sessions(id,code,charter_id,data) VALUES ($1,'session-exemple',$2,$3)",
    [
      id,
      charter.id,
      JSON.stringify({ title: "Essai", pops: [{ text: "Des horaires souples", author: "Camille" }] }),
    ],
  );
  await db.query(
    "INSERT INTO collect_participants(id,session_id,alias,token) VALUES ($1,$1,'Camille','participant-exemple')",
    [id],
  );
  await copies.save();
  assert(!copies.failed);
  assert.notEqual(first, copies.last);
  const list = (await fs.readdir(destination)).sort();
  assert.equal(list.length, 2);
  const file = join(destination, list[1]);
  assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
  const restore = join(dir, "Restauration");
  assert.equal(await restoreSnapshot(file, restore), 1);
  await assert.rejects(restoreSnapshot(file, restore), { code: "EEXIST" });
  const recovered = await Store.connect({ PGLITE_DIR: restore });
  try {
    const [row] = await recovered.query(
      "SELECT s.data,p.alias FROM collect_sessions s JOIN collect_participants p ON p.session_id=s.id",
    );
    assert.equal(row.data.pops[0].author, row.alias);
    assert.equal(row.data.pops[0].text, "Des horaires souples");
    assert.deepEqual(await recovered.getModels(), await db.getModels());
  } finally {
    await recovered.onApplicationShutdown();
  }
  const broken = JSON.parse(gunzipSync(await fs.readFile(file)));
  broken.payload.collect_sessions = [];
  const corrupted = join(dir, "invalide.gz");
  await fs.writeFile(corrupted, gzipSync(JSON.stringify(broken)));
  await assert.rejects(restoreSnapshot(corrupted, join(dir, "ignore")), /incomplet ou modifié/);
  const protectedFile = join(destination, "copie-manuelle.gz");
  await fs.writeFile(protectedFile, "Autre copie");
  for (let i = 0; i < 16; i++) await copies.save(true);
  assert.equal(await fs.readFile(protectedFile, "utf8"), "Autre copie");
  assert((await fs.readdir(destination)).length <= 14);
  const fail = new Snapshots(db, protectedFile);
  await fail.save();
  assert(fail.failed);
});
test("HTTPS personnel indisponible sans certificat et console invisible depuis le réseau", async (t) => {
  const d = await temporary(t);
  assert.equal(await publicIdentity(d), undefined);
  await assert.rejects(directIdentity(d, "192.168.11.22"), /Certificat public/);
  for (const path of [
    "local/status",
    "local/backup",
    "local/certificate/127.0.0.1",
    "local/check",
    "settings",
    "workshops",
    "models",
  ]) {
    assert(!guestPath("GET", "/api/" + path, "abc"));
    assert(!guestPath("POST", "/api/" + path, "abc"));
  }
});
test(
  "Le certificat de console reste local, réutilisable et distinct de la confiance publique",
  { skip: process.platform !== "darwin" },
  async (t) => {
    const dir = await temporary(t);
    const [first, again] = await Promise.all([
      localIdentity(dir, "127.0.0.1"),
      localIdentity(dir, "127.0.0.1"),
    ]);
    assert.equal(first.fingerprint, again.fingerprint);
    assert.equal(first.fingerprint, (await localIdentity(dir, "127.0.0.1")).fingerprint);
    await assert.rejects(localIdentity(dir, "../invalide"));
    await assert.rejects(verifyChain("exemple.invalid", first.cert, first.key));
    assert.deepEqual((await fs.readdir(join(dir, "Certificats", "127.0.0.1"))).sort(), [
      "root.cer",
      "server.key",
      "server.pem",
    ]);
  },
);
test("Clés locales • import explicite unique, isolation, redémarrage, retrait", async (t) => {
  const dir = await temporary(t);
  const { localKeys } = require("../dist/apps/api/local-keys");
  const { AIRouter } = require("../dist/packages/ai");
  const store = localKeys(dir);
  const router = new AIRouter({});
  const accesses = [];
  const old = async (op, id) => {
    accesses.push([op, id]);
    return "fictive-uniquement";
  };
  await router.attachKeyStore(store, old);
  assert.deepEqual(accesses, []);
  const provider = "openai";
  const state = await router.changeKey({ provider, action: "import" });
  assert.doesNotMatch(JSON.stringify(state), /fictive/);
  assert.equal(state.openai, "saved");
  await assert.rejects(router.changeKey({ provider, action: "import" }));
  const folder = join(dir, "Cles-API"),
    path = join(folder, "openai.key");
  assert.equal((await fs.stat(folder)).mode & 0o777, 0o700);
  assert.equal((await fs.stat(path)).mode & 0o777, 0o600);
  const next = new AIRouter({});
  await next.attachKeyStore(localKeys(dir), old);
  assert.equal(next.connections().openai, "saved");
  assert.equal(await store("read", provider), "fictive-uniquement");
  assert.deepEqual(accesses, [["read", provider]]);
  await next.changeKey({ provider, action: "save", key: "remplacement-fictif" });
  assert.equal(await store("read", provider), "remplacement-fictif");
  await fs.chmod(path, 0o644);
  await assert.rejects(store("read", provider));
  await next.changeKey({ provider, action: "forget" });
  assert.equal(await store("list"), "");
  await assert.rejects(store("read", "../secret"));
  await fs.symlink(join(dir, "autre"), path);
  await assert.rejects(store("read", provider));
});
