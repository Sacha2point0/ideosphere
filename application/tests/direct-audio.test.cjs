const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { makeApp } = require("../dist/apps/api/main");
const { AIRouter } = require("../dist/packages/ai");
const { Store } = require("../dist/apps/api/store");
const { readFileSync } = require("node:fs");
const vm = require("node:vm");

for (const sampleRate of [44100, 48000]) {
  test("Direct • fragments de 5 secondes et fin de prise à " + sampleRate + " Hz", () => {
    const parts = [];
    let Processor;
    vm.runInNewContext(readFileSync("apps/web/public/voice-processor.js", "utf8"), {
      AudioWorkletProcessor: class {
        port = {
          postMessage: (p) => {
            if (p.bytes) parts.push(p);
          },
        };
      },
      sampleRate,
      registerProcessor: (_, p) => (Processor = p),
    });
    const processor = new Processor();
    const input = new Float32Array(128).fill(0.25);
    for (let left = sampleRate * 11; left > 0; left -= 128)
      processor.process([[input.subarray(0, Math.min(128, left))]]);
    processor.port.onmessage();
    assert.deepEqual(
      parts.map((p) => [p.bytes.byteLength, p.final]),
      [
        [160000, false],
        [160000, false],
        [32000, true],
      ],
    );
    assert.equal(new Int16Array(parts[0].bytes)[0], 8192);
    assert.equal(processor.process([[input]]), false);
  });
}
test("Direct • lots ordonnés, reprise, contexte, répétitions et rapprochement final", async (t) => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  process.env.IDEOSPHERE_PRESET = "mac";
  process.env.NODE_ENV = "test";
  const app = await makeApp();
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const host = await app.getUrl();
  async function call(
    path,
    body,
    status = body ? 201 : 200,
    method = body ? "POST" : "GET",
    extra = {},
  ) {
    const res = await fetch(host + "/api/" + path, {
      method,
      headers: { Origin: host, "Content-Type": "application/json", ...extra },
      body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
    });
    const result = await res.json();
    assert.equal(res.status, status, path + " " + JSON.stringify(result).slice(0, 155));
    return result;
  }
  const charterId = (await call("settings")).charters[0].id;
  const { id } = await call("workshops", {
    charterId,
    title: "Essai",
    question: "Quel frein ?",
    minutes: 3,
    open: true,
  });
  const path = "workshops/" + id,
    agenda = path + "/agenda";
  const { plan } = await call(agenda);
  plan.items[0].audio = "live";
  plan.items[0].text = false;
  await call(agenda, { plan, revision: 0 }, 200, "PUT");
  await call(agenda + "/open", { revision: 1, activity: id });
  const join = "participate/" + (await call(path)).code;
  const publicView = await call(join);
  assert.equal(publicView.mobileLive, true);
  assert.equal(publicView.mobileText, false);
  assert.equal(publicView.direct, undefined);
  const { token } = await call(join + "/identity", { alias: "Table 1" });
  const rid = randomBytes(16).toString("hex");
  function send(n, final = false, status = 201, opts = {}, value = 11) {
    const body = Buffer.alloc(final ? 1 : 960001, value);
    body[0] = Number(final);
    return call(join + "/audio", body, status, "POST", {
      "Content-Type": "application/octet-stream",
      "X-Participant-Token": token,
      "X-Collection": "initial",
      "X-Recording-Id": rid,
      "X-Live-Index": String(n),
      ...opts,
    });
  }
  let audio = 0,
    extract = 0;
  const a = "Moins de réunions.",
    b = "Nous voulons des pauses.",
    c = "Prévoir un bilan.";
  app.get(AIRouter).run = async (_, task, input) => {
    if (task === "transcribe") {
      const wav = Buffer.from(await input.audio.arrayBuffer());
      assert.equal(wav.toString("ascii", 0, 4), "RIFF");
      assert.equal(wav.readUInt32LE(24), 16000);
      assert.equal(wav.length, 960044);
      return ++audio === 1 ? a + " Nous voulons" : "des pauses. " + a + " " + c;
    }
    assert.equal(task, "extract_pops");
    if (++extract === 2) throw Error("Interruption simulée");
    const quotes = extract === 1 ? [a] : extract === 3 ? [b, a] : [a, b, c];
    return JSON.stringify({ pops: quotes.map((text) => ({ text, keyword: "Temps", sources: [text] })) });
  };
  async function until(fn) {
    for (let i = 0; i < 200; i++) {
      const state = await call(path);
      if (fn(state)) return state;
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    assert.fail(JSON.stringify((await call(path)).direct));
  }
  await send(1, false, 409);
  await send(0, false, 409, { "X-Collection": "autre" });
  await send(0);
  await send(0);
  await send(0, false, 409, {}, 3);
  const first = (await until((s) => s.pops.length === 1)).pops[0];
  assert.equal(first.author, "Table 1");
  await call(path + "/commands", {
    type: "edit",
    id: first.id,
    version: 1,
    text: "Correction",
    keyword: "Durée",
  });
  await send(1);
  await until((s) => s.direct[0]?.stage === "failed");
  await call(path + "/audio/direct/retry", { recording: rid });
  const second = await until((s) => s.pops.length === 3);
  assert.equal(second.pops[1].source, b);
  assert.equal(second.pops[2].recording.seconds, 30);
  await call(path + "/commands", { type: "remove", id: second.pops[1].id, deleted: true });
  await send(2, true);
  const last = await until((s) => !s.direct.length);
  assert.equal(last.pops.length, 4);
  assert.equal(last.pops[0].text, "Correction");
  assert.equal(last.pops[1].deleted, true);
  assert.equal(last.pops[3].source, c);
  await send(2, true);
  await send(3, true, 409);
  assert.equal(audio, 2);
  assert.equal(extract, 4);
  const remaining = await app
    .get(Store)
    .query("SELECT n FROM direct_blocks WHERE pcm IS NOT NULL OR transcript IS NOT NULL");
  assert.equal(remaining.length, 0);
});

test("Téléphone • perte de confirmation, reprise après rechargement et dernier lot partiel", async () => {
  const ts = require("typescript");
  const source = ts.transpileModule(readFileSync("apps/web/collect/live-upload.ts", "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  let saved = Array.from({ length: 12 }, (_, index) => ({
    id: "prise",
    index,
    bytes: new ArrayBuffer(160000),
  }));
  const sent = [];
  let completed = 0,
    offline = true;
  const storage = {
    liveBatch: async (_, start) => saved.filter((p) => p.index >= start).slice(0, 6),
    trimLive: async (_, before) => {
      saved = saved.filter((p) => p.index >= before);
    },
    erase: async () => {
      saved = [];
    },
  };
  vm.runInNewContext(source, {
    exports,
    require: (name) => (name === "./shared" ? { message: String } : storage),
    AbortSignal,
    Blob,
    DOMException,
    setTimeout,
    clearTimeout,
    fetch: async (_, req) => {
      const index = Number(req.headers["X-Live-Index"]);
      const final = !!new Uint8Array(await req.body.arrayBuffer())[0];
      sent.push([index, final, req.body.size]);
      if (offline) {
        offline = false;
        throw Error("coupure");
      }
      return { ok: true, json: async () => ({ index, final, id: "prise" }) };
    },
  });
  const create = () =>
    new exports.Uploader(
      { base: "join", token: "token", channel: "initial" },
      "scope",
      () => {},
      () => completed++,
    );
  const first = create();
  await first.send();
  assert.equal(saved.length, 12);
  assert.equal(completed, 0);
  await first.send();
  assert.equal(saved[0].index, 6);
  first.dispose();
  saved.push({ index: 12, id: "prise", bytes: new ArrayBuffer(160000) });
  await create().send(true);
  assert.deepEqual(sent, [
    [0, false, 960001],
    [0, false, 960001],
    [1, false, 960001],
    [1, false, 960001],
    [2, true, 160001],
  ]);
  assert.equal(completed, 1);
  assert.equal(saved.length, 0);
});
