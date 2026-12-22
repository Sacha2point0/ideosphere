const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes } = require("node:crypto");
const { setTimeout: wait } = require("node:timers/promises");
const { makeApp } = require("../dist/apps/api/main");
const { AIRouter, RateLimitError } = require("../dist/packages/ai");
const { AudioPool } = require("../dist/apps/api/audio-pool");
const { localCollect } = require("../dist/packages/contracts");

async function scenario(t, mode) {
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
    method = body ? "POST" : "GET",
    extra = {},
    status = method === "POST" ? 201 : 200,
  ) {
    const res = await fetch(host + "/api/" + path, {
      method,
      headers: { Origin: host, "Content-Type": "application/json", ...extra },
      body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
    });
    const result = await res.json();
    assert.equal(res.status, status, path + " " + JSON.stringify(result).slice(0, 160));
    return result;
  }
  const { id } = await call("workshops", {
    charterId: (await call("settings")).charters[0].id,
    title: "Dix tables",
    question: "Quel frein ?",
    minutes: 3,
    open: true,
  });
  const path = "workshops/" + id,
    agenda = path + "/agenda";
  const { plan } = await call(agenda);
  plan.items[0].audio = mode;
  plan.items[0].text = false;
  await call(agenda, { plan, revision: 0 }, "PUT");
  await call(agenda + "/open", { revision: 1, activity: id });
  const join = "participate/" + (await call(path)).code;
  const tables = await Promise.all(
    Array.from({ length: 10 }, async (_, i) => {
      const { token } = await call(join + "/identity", { alias: "Table " + (i + 1) });
      const rid = randomBytes(16).toString("hex");
      return async (n = 0) => {
        const body =
          mode === "live"
            ? Buffer.alloc(n ? 321 : 960001, i + 1)
            : Buffer.from("0000ftypisom" + String.fromCharCode(i + 1));
        if (mode === "live") body[0] = Number(n > 0);
        return call(join + "/audio", body, "POST", {
          "Content-Type": "application/octet-stream",
          "X-Participant-Token": token,
          "X-Recording-Id": rid,
          "X-Collection": "initial",
          ...(mode === "live"
            ? { "X-Live-Index": String(n) }
            : {
                "X-Audio-Format": "mp4",
                "X-Audio-Offset": "0",
                "X-Audio-Size": String(body.length),
                "X-Audio-Seconds": "10",
              }),
        });
      };
    }),
  );
  async function until(fn) {
    for (let i = 0; i < 300; i++) {
      const state = await call(path);
      if (fn(state)) return state;
      await wait(20);
    }
    const { direct, recordings, pops } = await call(path);
    assert.fail(JSON.stringify({ direct, recordings, pops: pops.length }));
  }
  return { call, tables, until, path, router: app.get(AIRouter) };
}
for (const mode of ["live", "later"])
  test(
    "10 téléphones • " + mode + " • plafond partagé, ordre, attribution, échec isolé et reprise",
    async (t) => {
      const { call, tables, until, path, router } = await scenario(t, mode);
      const config = "models/audio-parallel";
      assert.deepEqual(await call(config), { limit: 4, effective: 4, local: false });
      await call(config, { limit: 11 }, "PUT", {}, 400);
      const revision = (await call("models")).revision;
      const limit = mode === "live" ? 10 : 3;
      await call(config, { limit }, "PUT");
      assert.equal((await call("models")).revision, revision);
      const gate = Promise.withResolvers();
      t.after(() => gate.resolve());
      const attempts = new Map(),
        finished = new Set(),
        violations = [];
      let active = 0,
        peak = 0,
        fail = true;
      router.run = async (_, task, input) => {
        if (task === "transcribe") {
          const wav = Buffer.from(await input.audio.arrayBuffer());
          const group = wav.at(-1),
            n = mode === "live" && wav.length < 960044 ? 2 : 1;
          if (n === 2 && !finished.has(group)) violations.push(group);
          active++;
          peak = Math.max(peak, active);
          await gate.promise;
          active--;
          attempts.set(group, (attempts.get(group) || 0) + 1);
          if (group === 1 && fail) throw Error("Panne simulée");
          return "Idée " + group + " lot " + n + ".";
        }
        const text = mode === "live" ? JSON.parse(input.text).transcription : input.text;
        const phrase = text.match(/Idée \d+ lot \d+\./g).at(-1);
        await wait(15);
        finished.add(Number(phrase.split(" ")[1]));
        return JSON.stringify({ pops: [{ keyword: "Avis", text: phrase, sources: [phrase] }] });
      };
      await Promise.all(tables.map((send) => send()));
      if (mode === "live") await Promise.all(tables.map((send) => send(1)));
      const running = await until(() => active === limit);
      assert.equal(peak, limit);
      if (mode === "live") {
        assert.equal(running.direct.length, 10);
        assert.equal(new Set(running.direct.map((r) => r.author)).size, 10);
        assert.ok(running.direct.every((r) => r.pending === 2));
      } else assert.equal(running.recordings.filter((r) => r.processing === "queued").length, 7);
      gate.resolve();
      const per = mode === "live" ? 2 : 1;
      const rest = await until((s) => s.pops.length === 9 * per);
      const [failed] = mode === "live" ? rest.direct : rest.recordings;
      assert.equal(failed.author, "Table 1");
      assert.equal(failed.stage ?? failed.processing, "failed");
      assert.equal(attempts.get(1), 1);
      fail = false;
      await call(path + "/audio/" + (mode === "live" ? "direct/" : "") + "retry", {
        recording: failed.id,
      });
      const result = await until((s) => s.pops.length === 10 * per);
      assert.deepEqual(violations, []);
      assert.equal(peak, limit);
      for (let i = 1; i <= 10; i++)
        assert.deepEqual(
          result.pops.filter((p) => p.author === "Table " + i).map((p) => p.source),
          Array.from({ length: per }, (_, n) => "Idée " + i + " lot " + (n + 1) + "."),
        );
      const ai = localCollect();
      ai.routes.transcribe = { provider: "local", model: "whisper" };
      await call("models", { revision, ai }, "PUT");
      assert.deepEqual(await call(config), { limit, effective: 1, local: true });
    },
  );
test("Refus 429 • Retry-After, relance de l’étape seule, aucun rejeu d’une coupure ambiguë", async () => {
  const ai = localCollect();
  ai.localOnly = false;
  ai.routes.transcribe = { provider: "openai", model: "gpt-transcribe" };
  let calls = 0;
  const router = new AIRouter({ OPENAI_API_KEY: "fake" }, async () => {
    if (++calls === 1) return new Response("", { status: 429, headers: { "retry-after": "1" } });
    if (calls === 2) return Response.json({ text: "Bonjour." });
    throw Error("connexion perdue");
  });
  const pool = new AudioPool({}, router, () => {});
  const runner = pool.runner("s", "a", async () => true);
  const data = {
    kind: "audio",
    filename: "x.wav",
    audio: new Blob(["synthetic"], { type: "audio/wav" }),
  };
  const started = Date.now();
  const value = runner.run(ai, "transcribe", data);
  await wait(20);
  assert.equal(pool.isPaused("a"), true);
  assert.equal(await value, "Bonjour.");
  assert.ok(Date.now() - started >= 980);
  assert.equal(pool.isPaused("a"), false);
  await assert.rejects(runner.run(ai, "transcribe", data));
  assert.equal(calls, 3);
  assert.equal(new RateLimitError("2").retryMs, 2000);
  pool.stop();
});

test("Files partagées • hausse et baisse du plafond sans interrompre une prise", async (t) => {
  let limit = 2,
    active = 0,
    peak = 0;
  const jobs = [];
  const pool = new AudioPool(
    {
      query: async (sql, args) => {
        if (args) limit = args[0];
        return [{ limit }];
      },
      getModels: async () => ({
        ai: { routes: { transcribe: { provider: "openai" }, extract_pops: { provider: "openai" } } },
      }),
    },
    {},
    () => {},
  );
  t.after(() => pool.stop());
  function source(name) {
    let left = 3;
    return {
      claim: async () =>
        left-- > 0
          ? async () => {
              active++;
              peak = Math.max(peak, active);
              const gate = Promise.withResolvers();
              jobs.push({ ...gate, name });
              await gate.promise;
              active--;
            }
          : undefined,
    };
  }
  async function until(fn) {
    for (let i = 0; i < 200; i++) {
      if (fn()) return;
      await wait(10);
    }
    assert.fail("Capacité non appliquée");
  }
  pool.start(source("direct"), source("différé"));
  await until(() => jobs.length === 2);
  assert.deepEqual(
    jobs.map((j) => j.name),
    ["direct", "différé"],
  );
  await pool.configure(4);
  await until(() => jobs.length === 4);
  await pool.configure(1);
  jobs.slice(0, 3).forEach((j) => j.resolve());
  await wait(120);
  assert.equal(jobs.length, 4);
  assert.equal(active, 1);
  jobs[3].resolve();
  await until(() => jobs.length === 5);
  jobs[4].resolve();
  await until(() => jobs.length === 6);
  jobs[5].resolve();
  await until(() => !active);
  assert.equal(peak, 4);
});
test("Refus long • aucune nouvelle émission prématurée vers le fournisseur", async () => {
  let calls = 0;
  const pool = new AudioPool(
    {},
    {
      run: async () => {
        calls++;
        throw new RateLimitError("3600");
      },
    },
    () => {},
  );
  const runner = pool.runner("s", "a", async () => true);
  const ai = { routes: { transcribe: { provider: "openai" } } };
  await assert.rejects(runner.run(ai, "transcribe", {}), RateLimitError);
  await assert.rejects(runner.run(ai, "transcribe", {}), RateLimitError);
  assert.equal(calls, 1);
  pool.stop();
});
