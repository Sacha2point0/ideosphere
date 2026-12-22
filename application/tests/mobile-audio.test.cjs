const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomBytes, randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { createServer } = require("node:net");
const { makeApp } = require("../dist/apps/api/main");
const { LiveHub } = require("../dist/apps/api/live");
const { Store } = require("../dist/apps/api/store");
const { AIRouter } = require("../dist/packages/ai");
const { activity } = require("../dist/packages/contracts/agenda");
const { audioPartSize } = require("../dist/packages/contracts/audio");

test("Audio mobile • collecte mixte, reprise par fragments, autorisations, sources et effacement", async (t) => {
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = "memory://";
  process.env.NODE_ENV = "test";
  process.env.IDEOSPHERE_PRESET = "mac";
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  process.env.PARTICIPANT_PORT = String(probe.address().port);
  await new Promise((resolve) => probe.close(resolve));
  const app = await makeApp();
  t.after(() => app.close());
  app.get(LiveHub).address = () => "127.0.0.1";
  await app.listen(0, "127.0.0.1");
  const host = await app.getUrl(),
    db = app.get(Store);
  const bytes = randomBytes(audioPartSize + 200);
  bytes.writeUInt32BE(0x1a45dfa3);
  const phrase = "Nous avons besoin de temps.";
  const calls = [];
  let release,
    rejectAudio = false;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  async function until(fn) {
    for (let i = 0; i < 200; i++) {
      if (await fn()) return;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.fail("Traitement audio non terminé");
  }
  app.get(AIRouter).run = async (_, task, input) => {
    if (task === "suggest_keyword") return require("./keywords-fixture.cjs").labels(input);
    calls.push(task);
    if (task === "transcribe") {
      if (rejectAudio) throw Error("indisponible");
      await gate;
      assert.equal(input.filename, "atelier.webm");
      assert.deepEqual(Buffer.from(await input.audio.arrayBuffer()), bytes);
      return phrase;
    }
    assert.equal(task, "extract_pops");
    assert.equal(input.text, phrase);
    return JSON.stringify({ pops: [{ keyword: "Temps", text: phrase, sources: [phrase] }] });
  };
  async function call(
    path,
    body,
    status = body ? 201 : 200,
    method = body ? "POST" : "GET",
    origin = host,
    headers = {},
  ) {
    const res = await fetch(origin + "/api/" + path, {
      method,
      headers: { Origin: origin, "Content-Type": "application/json", ...headers },
      body: Buffer.isBuffer(body) ? body : JSON.stringify(body),
    });
    const data = await res.json().catch(() => ({}));
    assert.equal(res.status, status, path + " " + JSON.stringify(data).slice(0, 160));
    return data;
  }
  const charterId = (await call("settings")).charters[0].id;
  const { id } = await call("workshops", {
    charterId,
    title: "Atelier",
    question: "Quel frein ?",
    minutes: 3,
    open: true,
  });
  const first = "workshops/" + id,
    agenda = first + "/agenda";
  const { url } = await call(first + "/share", { enabled: true });
  const guest = new URL(url).origin,
    join = "participate/" + new URL(url).searchParams.get("participer");
  const phone = (suffix = "", body, status) =>
    call(join + suffix, body, status, body ? "POST" : "GET", guest);
  const { token } = await phone("/identity", { alias: "Groupe A" });
  const rid = () => randomBytes(16).toString("hex");
  const recording = rid();
  const part = (
    offset,
    status = 201,
    headers = {},
    data = bytes.subarray(offset, offset + audioPartSize),
  ) =>
    call(join + "/audio", data, status, "POST", guest, {
      "Content-Type": "application/octet-stream",
      "X-Participant-Token": token,
      "X-Collection": "initial",
      "X-Recording-Id": recording,
      "X-Audio-Format": "webm",
      "X-Audio-Offset": String(offset),
      "X-Audio-Size": String(bytes.length),
      "X-Audio-Seconds": "66",
      ...headers,
    });
  await part(0, 409);
  const { plan } = await call(agenda);
  plan.items[0].audio = "later";
  const audio = {
    ...activity("collect", randomUUID()),
    title: "Table ronde",
    text: false,
    audio: "later",
  };
  plan.items.push(audio);
  await call(agenda, { plan, revision: 0 }, 200, "PUT");
  assert.equal((await phone()).mobileAudio, false);
  await call(agenda + "/open", { revision: 1, activity: id });
  const publicView = await phone();
  assert.equal(publicView.mobileAudio, true);
  assert.equal(publicView.mobileText, true);
  assert.equal(publicView.recordings, undefined);
  await phone("/ideas", { text: "Un écrit", requestId: rid(), token });
  await part(0, 403, { "X-Participant-Token": randomBytes(24).toString("hex") });
  await part(0, 409, { "X-Collection": "other" });
  await part(0, 400, { "X-Audio-Size": 25000001 });
  await part(0, 400, {}, Buffer.alloc(audioPartSize));
  await part(audioPartSize, 409);
  assert.deepEqual(await part(0), { written: audioPartSize, complete: false });
  assert.deepEqual((await call(first)).recordings, []);
  assert.equal((await part(0)).written, audioPartSize);
  const other = await phone("/identity", { alias: "Groupe B" });
  await part(0, 409, { "X-Participant-Token": other.token });
  const modified = Buffer.from(bytes.subarray(0, audioPartSize));
  modified[45] ^= 1;
  await part(0, 409, {}, modified);
  assert.equal((await part(audioPartSize)).complete, true);
  assert.equal((await part(0)).written, bytes.length);
  const received = (await call(first)).recordings;
  assert.equal(received.length, 1);
  assert.equal(received[0].author, "Groupe A");
  assert.equal((await phone()).recordings, undefined);
  const path = first + "/audio/";
  await call(path + "transcribe", { recording }, 403, "POST", guest);
  await until(async () => (await call(first)).recordings[0]?.processing === "transcribing");
  await call(path + "transcribe", { recording }, 409);
  await part(audioPartSize);
  assert.deepEqual(calls, ["transcribe"]);
  release();
  await until(async () => !(await call(first)).recordings.length);
  assert.deepEqual(calls, ["transcribe", "extract_pops"]);
  const published = await call(first);
  assert.equal(published.recordings.length, 0);
  assert.equal(published.pops.filter((p) => p.recording).length, 1);
  const pop = published.pops.find((p) => p.recording);
  assert.equal(pop.author, "Groupe A");
  assert.equal(pop.source, phrase);
  assert.equal(pop.recording.id, recording);
  assert.equal((await db.query("SELECT recording FROM mobile_parts")).length, 0);
  await call(path + "transcribe", { recording }, 404);
  rejectAudio = true;
  assert.equal((await part(0)).complete, true);
  const second = await call(agenda + "/open", { revision: 2, activity: audio.id, replace: id });
  const current = await phone();
  assert.equal(current.mobileText, false);
  assert.equal(current.mobileAudio, true);
  await phone(
    "/ideas",
    { token, requestId: rid(), text: "Écrit interdit", channel: current.channel },
    409,
  );
  await part(0, 409);
  const mp4 = Buffer.from("0000ftypisom");
  const another = rid();
  await part(
    0,
    201,
    {
      "X-Recording-Id": another,
      "X-Audio-Size": mp4.length,
      "X-Audio-Format": "mp4",
      "X-Collection": current.channel,
    },
    mp4,
  );
  await call(path + "remove", { recording: another }, 409);
  const child = "workshops/" + second.id;
  assert.equal((await call(child)).recordings[0].id, another);
  await until(async () => (await call(child)).recordings[0]?.processing === "failed");
  assert.equal((await call(child)).pops.length, 0);
  await call(child + "/audio/retry", { recording: another });
  await call(child + "/audio/retry", { recording: another }, 409);
  await until(async () => (await call(child)).recordings[0]?.processing === "failed");
  assert.deepEqual(calls, ["transcribe", "extract_pops", "transcribe", "transcribe"]);
  // An ungrounded quote never gets projected. Manual recovery still requires consent.
  const childPath = child + "/audio/";
  let valid = false;
  app.get(AIRouter).run = async (_, task) =>
    task === "transcribe"
      ? phrase
      : JSON.stringify({
          pops: [{ keyword: "Temps", text: phrase, sources: [valid ? phrase : "citation absente"] }],
        });
  await call(childPath + "retry", { recording: another });
  await until(async () => (await call(child)).recordings[0]?.processing === "unverified");
  assert.equal((await call(child)).pops.length, 0);
  valid = true;
  const manual = (status, confirm) =>
    call(childPath + "transcribe", { recording: another }, status, "POST", host, {
      "X-Model-Revision": "1",
      "X-Confirm-Remote": String(confirm),
    });
  await manual(400, false);
  const { ticket } = await manual(201, true);
  await call(childPath + "extract", { ticket, revision: 1, confirmRemote: true });
  await call(childPath + "publish", { ticket, indices: [1] }, 400);
  assert.equal((await call(child)).recordings.length, 1);
  await call(childPath + "publish", { ticket, indices: [0] });
  await call(childPath + "publish", { ticket, indices: [0] });
  assert.equal((await call(child)).pops.length, 1);
  const sendMp4 = (rid) =>
    part(
      0,
      201,
      {
        "X-Recording-Id": rid,
        "X-Audio-Size": mp4.length,
        "X-Audio-Format": "mp4",
        "X-Collection": current.channel,
      },
      mp4,
    );
  const dropped = rid();
  app.get(AIRouter).run = async (_, task) =>
    task === "transcribe" ? phrase : JSON.stringify({ pops: [] });
  await sendMp4(dropped);
  await until(async () => (await call(child)).recordings[0]?.processing === "empty");
  await call(childPath + "remove", { recording: dropped });
  const firstTake = rid(),
    secondTake = rid();
  app.get(AIRouter).run = async (_, task) =>
    task === "transcribe"
      ? "Gagner du temps. Écouter davantage."
      : JSON.stringify({
          pops: ["Gagner du temps.", "Écouter davantage."].map((s, i) => ({
            text: s,
            keyword: i ? "Écoute" : "Temps",
            sources: [s],
          })),
        });
  await Promise.all([sendMp4(firstTake), sendMp4(secondTake)]);
  await until(async () => !(await call(child)).recordings.length);
  const final = await call(child);
  for (const recording of [firstTake, secondTake])
    assert.equal(final.pops.filter((p) => p.recording.id === recording).length, 2);
  assert.equal(final.pops.length, 5);
  assert.equal((await call(child)).recordings.length, 0);
  assert.equal((await db.query("SELECT recording FROM mobile_parts")).length, 0);
});

test("Audio mobile • une prise en attente survit au redémarrage, reste hors sauvegarde et expire", async (t) => {
  const { mkdtemp, rm, readdir, readFile } = require("node:fs/promises");
  const { join } = require("node:path"),
    { tmpdir } = require("node:os");
  const { gunzipSync } = require("node:zlib");
  const { Snapshots } = require("../dist/apps/api/snapshots");
  const { receive, inbox, loadRecording } = require("../dist/apps/api/mobile-audio");
  const { initialSession } = require("../dist/apps/api/collect-domain");
  const dir = await mkdtemp(join(tmpdir(), "ideosphere-mobile-"));
  delete process.env.DATABASE_URL;
  process.env.PGLITE_DIR = join(dir, "database");
  process.env.NODE_ENV = "test";
  let app;
  t.after(async () => {
    if (app) await app.close();
    await rm(dir, { recursive: true, force: true });
  });
  const restart = async () => {
    if (app) await app.close();
    app = await makeApp();
    await app.init();
    return app.get(Store);
  };
  let db = await restart();
  const charter = (await db.list())[0];
  const session = randomUUID(),
    participant = randomUUID(),
    id = randomBytes(16).toString("hex");
  const data = initialSession(charter, { title: "Collecte", question: "Quoi ?", minutes: 3 }, true);
  data.mobileAudio = true;
  await db.query("INSERT INTO collect_sessions(id,code,charter_id,data) VALUES ($1,'abc',$2,$3)", [
    session,
    charter.id,
    JSON.stringify(data),
  ]);
  await db.query(
    "INSERT INTO collect_participants(id,session_id,alias,token) VALUES ($1,$2,'A','test')",
    [participant, session],
  );
  const bytes = Buffer.from("0000ftypisom-prise-privee");
  await receive(db, session, participant, {
    id,
    seconds: 10,
    size: bytes.length,
    format: "mp4",
    offset: 0,
    bytes,
  });
  const copies = new Snapshots(db, join(dir, "copies"));
  await copies.save(true);
  assert.equal(copies.failed, false);
  const [file] = await readdir(copies.directory);
  const contents = gunzipSync(await readFile(join(copies.directory, file))).toString();
  assert(!contents.includes(id));
  assert(!contents.includes(bytes.toString("hex")));
  db = await restart();
  assert.equal((await inbox(db, session)).length, 1);
  assert.deepEqual((await loadRecording(db, session, id)).bytes, bytes);
  await db.query("UPDATE mobile_recordings SET received=now()-interval '25 hours'");
  assert.equal((await inbox(db, session)).length, 0);
  await assert.rejects(loadRecording(db, session, id), { status: 404 });
  db = await restart();
  assert.equal((await db.query("SELECT recording FROM mobile_parts")).length, 0);
  assert.equal((await db.query("SELECT id FROM mobile_recordings")).length, 0);
});
