const { test } = require("node:test");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { recordOnMac } = require("../apps/web/collect/mac-dictation.ts");
const { makeApp } = require("../dist/apps/api/main");
const { AIRouter } = require("../dist/packages/ai");
const { guestPath } = require("../dist/apps/api/live");

function microphone({ peak = -24, refuse = false } = {}) {
  const events = [];
  const meter = Promise.withResolvers();
  const calls = [];
  const input = {
    postMessage: async ({ id, action }) => {
      calls.push({ id, action });
      if (action === "start" && refuse) throw Error("Autorisez le microphone.");
      if (action === "level") return peak;
      if (action === "stop") return btoa("audio synthétique");
      return true;
    },
  };
  const mic = recordOnMac(input, {
    ready: () => events.push("écoute"),
    progress: () => meter.resolve(),
    receive: (text) => events.push(text),
    transcribing: () => events.push("transcription"),
    error: (msg) => events.push(msg),
  });
  return { mic, calls, events, meter: meter.promise };
}
test("Dictée • le micro démarre dès la demande et une seule transcription est déclenchée", async (t) => {
  const original = global.fetch;
  t.after(() => {
    global.fetch = original;
  });
  let sent = 0;
  global.fetch = async (url, request) => {
    assert.equal(url, "/api/dictation");
    assert.equal(request.method, "POST");
    assert.equal(Buffer.from(request.body).toString("latin1"), "audio synthétique");
    sent++;
    return Response.json({ text: "Réunions courtes" });
  };
  const { mic, events, meter, calls } = microphone();
  t.after(() => mic.abort());
  assert.equal(calls[0].action, "start");
  await meter;
  assert.deepEqual(events, ["écoute"]);
  await Promise.all([mic.stop(), mic.stop()]);
  assert.deepEqual(events, ["écoute", "transcription", "Réunions courtes"]);
  assert.equal(sent, 1);
  assert.equal(new Set(calls.map((c) => c.id)).size, 1);
});
test("Dictée • annulation, refus du micro et silence ne modifient pas le champ", async (t) => {
  const original = global.fetch;
  t.after(() => {
    global.fetch = original;
  });
  let sent = 0;
  global.fetch = async () => {
    sent++;
    throw Error();
  };
  const canceled = microphone();
  canceled.mic.abort();
  const refused = microphone({ refuse: true });
  const silent = microphone({ peak: -150 });
  t.after(() => silent.mic.abort());
  await silent.meter;
  await silent.mic.stop();
  assert.equal(sent, 0);
  assert.deepEqual(canceled.events, []);
  assert.equal(canceled.calls.at(-1).action, "cancel");
  assert.match(refused.events[0], /Autorisez/);
  assert.match(silent.events.at(-1), /Aucune voix/);
});
test("Dictée • ignorer les résultats tardifs après annulation", async (t) => {
  const previous = global.fetch;
  t.after(() => {
    global.fetch = previous;
  });
  const gate = Promise.withResolvers();
  global.fetch = async () => gate.promise;
  const { mic, events, meter } = microphone();
  await meter;
  const end = mic.stop();
  await wait(1);
  mic.abort();
  gate.resolve(Response.json({ text: "Résultat tardif" }));
  await end;
  assert.deepEqual(events, ["écoute", "transcription"]);
});
test("Dictée du thème • Whisper exclusivement, même si la collecte utilise une API", async (t) => {
  delete process.env.DATABASE_URL;
  Object.assign(process.env, {
    PGLITE_DIR: "memory://",
    IDEOSPHERE_PRESET: "mac",
    NODE_ENV: "test",
  });
  const app = await makeApp();
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const host = await app.getUrl();
  const router = app.get(AIRouter);
  let called = 0;
  router.catalog = () => ({ whisper: true });
  router.run = async (settings, task, input) => {
    called++;
    assert.equal(settings.localOnly, true);
    assert.equal(settings.routes.transcribe.provider, "whisper");
    assert.equal(task, "transcribe");
    assert.equal(input.audio.type, "audio/wav");
    return "Sous-titrage ST’ 501\nTitre dicté";
  };
  const send = (data, Origin = host) =>
    fetch(host + "/api/dictation", {
      method: "POST",
      headers: { Origin, "Content-Type": "application/octet-stream" },
      body: data,
    });
  const wav = Buffer.alloc(5000);
  wav.write("RIFF");
  wav.write("WAVE", 8);
  assert.equal(guestPath("POST", "/api/dictation", "abc"), false);
  assert.equal((await send(wav, "https://exemple.invalid")).status, 403);
  assert.equal((await send(Buffer.alloc(5000))).status, 400);
  assert.deepEqual(await (await send(wav)).json(), { text: "Titre dicté" });
  router.catalog = () => ({ whisper: false });
  assert.equal((await send(wav)).status, 503);
  assert.equal(called, 1);
});
