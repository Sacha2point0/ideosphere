const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  boardState,
  changeOfBoard,
  delta,
  landingFrames,
} = require("../apps/web/collect/movement-model.ts");
const {
  renderMotion,
  score,
  soundMovement,
  sampleRate,
} = require("../apps/web/collect/movement-sound.ts");
const { PopSounds } = require("../apps/web/collect/sounds.js");

const words = Array.from({ length: 102 }, (_, i) => ({ id: "w" + i, keyword: "Temps" }));
const board = (groups = [], pops = words, generation = 0) => boardState(pops, groups, generation, false);

test("Un vrai déplacement se distingue de l’arrivée, de la lecture et des doubles notifications", () => {
  const initial = board();
  assert.equal(changeOfBoard(undefined, initial), undefined);
  assert.equal(
    changeOfBoard(
      initial,
      board(
        [],
        words.map((w) => ({ ...w, detail: true })),
      ),
    ),
    undefined,
  );
  assert.equal(changeOfBoard(initial, board([], [...words, { id: "w102" }])), undefined);
  const moved = board(
    [],
    words.map((w, i) => (i < 3 ? { ...w, position: { x: i / 5, y: 0.6 } } : w)),
  );
  assert.deepEqual(changeOfBoard(initial, moved), { kind: "move", focus: new Set(["w0", "w1", "w2"]) });
  assert.equal(changeOfBoard(moved, structuredClone(moved)), undefined);
  assert.equal(changeOfBoard(initial, board([], words, 100)).kind, "cloud");
});

test("Pour un groupe, seuls les mots rattachés donnent le nombre de notes", () => {
  const group = { number: 1, ids: ["w8", "w11", "w81"] };
  const first = board([group]);
  assert.deepEqual(changeOfBoard(board(), first), { kind: "group", focus: new Set(group.ids) });
  assert.equal(changeOfBoard(first, board([{ ...group, links: [["w11", "w81"]] }])), undefined);
  const second = board([{ ...group, ids: [...group.ids, "w5"] }]);
  assert.deepEqual(changeOfBoard(first, second), { kind: "group", focus: new Set(["w5"]) });
  assert.deepEqual(changeOfBoard(second, first), { kind: "move", focus: new Set(["w5"]) });
  const reordered = board([{ ...group, ids: ["w11", "w8", "w81"] }]);
  assert.deepEqual(changeOfBoard(first, reordered), { kind: "move", focus: new Set(["w11", "w8"]) });
});

test("Le vol part de la taille et du centre observés et se termine exactement dans le bloc", () => {
  const a = { left: 85, top: 850, width: 100, height: 32 },
    b = { left: 800, top: 65, width: 200, height: 64 };
  const d = delta(a, b);
  assert.deepEqual(d, { dx: -765, dy: 769, sx: 0.5, sy: 0.5 });
  const plain = landingFrames(d, 1);
  for (const momentum of [
    { vx: 760, vy: -600 },
    { vx: 50000, vy: -80000 },
    { vx: 0, vy: 0 },
  ]) {
    const frames = landingFrames(d, 1, momentum);
    assert.equal(frames[0].transform, "translate3d(-765px,769px,0) scale(0.5,0.5)");
    assert.equal(frames.at(-1).transform, "translate3d(0px,0px,0) scale(1,1)");
    if (momentum.vx) assert.notEqual(frames[4].transform, plain[4].transform);
    assert(frames.every((k) => !/(NaN|Infinity)/.test(k.transform)));
  }
});

test("Une sélection plus grande enrichit et abaisse le son, sans superposer des centaines de voix", () => {
  const one = score({ kind: "move", count: 1 }),
    five = score({ kind: "move", count: 5 }),
    all = score({ kind: "move", count: 102 });
  assert(one.length < five.length && five.length < all.length);
  assert(one.pitch > five.pitch && five.pitch > all.pitch);
  assert.deepEqual([one.voices, five.voices, all.voices], [1, 5, 7]);
  assert.equal(score({ kind: "cloud", count: 5000 }).voices, 7);
  assert(
    score({ kind: "move", count: 3, speed: 30 }).pitch <
      score({ kind: "move", count: 3, speed: 1400 }).pitch,
  );
  assert.equal(renderMotion({ kind: "move", count: 0 }).length, 0);
});

test("Un signal borné par geste, avec une résolution audible à l’arrivée dans le bento", () => {
  for (const kind of ["move", "cloud", "group"])
    for (const count of [1, 3, 7, 102, 5000]) {
      const cue = { kind, count },
        plan = score(cue),
        samples = renderMotion(cue);
      assert.equal(samples.length, Math.ceil(plan.length * sampleRate));
      assert(samples.length < sampleRate);
      assert(samples.every((s) => Number.isFinite(s) && Math.abs(s) < 1));
      assert.equal(Math.abs(samples[0]), 0);
      assert(Math.abs(samples.at(-1)) < 0.001);
      const tail = samples.slice(Math.ceil(plan.flight * sampleRate));
      assert.equal(
        tail.some((s) => Math.abs(s) > 0.1),
        kind === "group",
      );
    }
  assert(
    score({ kind: "group", count: 3, reduced: true }).length < score({ kind: "group", count: 3 }).length,
  );
});

test("Le son respecte l’activation, le volume, la visibilité, la stéréo et l’arrêt immédiat", (t) => {
  const oldDoc = global.document,
    oldWin = global.window;
  const connect = () => ({
    connect(n) {
      this.to = n;
    },
    disconnect() {
      this.to = null;
    },
  });
  const parameter = () => ({
    setValueAtTime(v) {
      this.value = v;
    },
    linearRampToValueAtTime(v) {
      this.end = v;
    },
    cancelScheduledValues() {},
    setTargetAtTime(v) {
      this.target = v;
    },
  });
  const sounds = [];
  const ctx = {
    state: "running",
    currentTime: 0,
    destination: { channelCount: 2 },
    createBuffer(_, n, rate) {
      return {
        duration: n / rate,
        copyToChannel(data) {
          this.samples = data;
        },
      };
    },
    createBufferSource() {
      return {
        ...connect(),
        start() {
          sounds.push(this);
        },
      };
    },
    createStereoPanner() {
      return { ...connect(), pan: parameter() };
    },
    createGain() {
      return { ...connect(), context: ctx, gain: parameter() };
    },
  };
  global.window = {
    AudioContext: class {
      constructor() {
        return ctx;
      }
    },
  };
  global.document = { hidden: false };
  t.after(() => {
    ctx.state = "closed";
    if (oldDoc) global.document = oldDoc;
    else delete global.document;
    if (oldWin) global.window = oldWin;
    else delete global.window;
  });
  const cue = { kind: "group", count: 8, from: 0, to: 1 };
  const play = (enabled, volume) => soundMovement({ enabled, volume }, cue);
  play(false, 60);
  play(true, 0);
  global.document.hidden = true;
  play(true, 60);
  global.document.hidden = false;
  ctx.state = "suspended";
  play(true, 60);
  assert.equal(sounds.length, 0);
  ctx.state = "running";
  play(true, 46);
  assert.equal(sounds.length, 1);
  const master = sounds[0].to;
  assert.equal(master.gain.value, 0.46);
  assert.equal(master.to.pan.value, -0.55);
  assert.equal(master.to.pan.end, 0.55);
  PopSounds.stop();
  assert.equal(master.gain.target, 0);
  sounds[0].onended();
  assert.equal(master.to, null);
  ctx.destination.channelCount = 1;
  play(true, 40);
  assert.equal(sounds[1].to.to, ctx.destination);
  sounds[1].onended();
});
