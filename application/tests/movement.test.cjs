const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  boardState,
  changeOfBoard,
  delta,
  landingFrames,
} = require("../apps/web/collect/movement-model.ts");
const { soundMovement } = require("../apps/web/collect/movement-sound.ts");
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

test("Pour un groupe, seuls les mots rattachés comptent dans la cascade", () => {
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

function recordPops(t) {
  const previous = global.document;
  global.document = { hidden: false };
  t.after(() => {
    if (previous) global.document = previous;
    else delete global.document;
  });
  t.mock.method(PopSounds, "prepare", () => ({ state: "running" }));
  return t.mock.method(PopSounds, "play", () => {}).mock;
}

test("De 1 à 5 idées, un son par idée, puis une cascade plafonnée à 16 avec chacun des huit timbres", (t) => {
  const calls = recordPops(t);
  const counts = [0, 1, 2, 3, 4, 5, 6, 10, 15, 50, 100, 102, 5000];
  for (const tone of PopSounds.presets) {
    const before = calls.callCount();
    const hits = counts.map((count) => {
      const first = calls.callCount();
      soundMovement({ tone, enabled: true, volume: 60 }, { kind: "move", count });
      return calls.callCount() - first;
    });
    assert.deepEqual(hits, [0, 1, 2, 3, 4, 5, 6, 8, 9, 13, 16, 16, 16]);
    const plays = calls.calls.slice(before).map((c) => c.arguments);
    assert(plays.every(([name, p]) => name === tone && p.volume > 0 && p.volume <= 0.6));
    const single = plays[0][1];
    assert.deepEqual(single, { volume: 0.6, pitchMultiplier: 1, pan: 0, delay: 0 });
  }
});

test("La cascade accélère doucement, monte légèrement et reste courte même pour 102 pops", (t) => {
  const calls = recordPops(t);
  for (const kind of ["move", "cloud"]) {
    for (const count of [3, 5, 15, 102]) {
      const first = calls.callCount();
      soundMovement({ tone: "bubble", enabled: true, volume: 70 }, { kind, count, x: 1 });
      const hits = calls.calls.slice(first).map((c) => c.arguments[1]);
      assert.equal(hits[0].delay, 0);
      assert(hits.at(-1).delay < 0.62);
      assert(hits.every((p) => p.pan === 0.55 && p.pitchMultiplier > 0.93 && p.pitchMultiplier < 1.08));
      let lastGap = Infinity;
      for (let i = 1; i < hits.length; i++) {
        const gap = hits[i].delay - hits[i - 1].delay;
        assert(gap > 0.035 && gap < lastGap);
        assert(hits[i].pitchMultiplier > hits[i - 1].pitchMultiplier);
        lastGap = gap;
      }
    }
  }
});

test("Le dernier pop suit le dernier mot du groupe, sans attente initiale en mouvement réduit", (t) => {
  const calls = recordPops(t);
  const opts = { tone: "bubble", enabled: true, volume: 70 };
  for (const [count, last] of [
    [1, 0.52],
    [2, 0.558],
    [3, 0.596],
    [4, 0.62],
    [15, 0.62],
    [102, 0.62],
  ]) {
    const play = (reduced) => {
      const first = calls.callCount();
      soundMovement(opts, { kind: "group", count, reduced });
      return calls.calls.slice(first).map((c) => c.arguments[1].delay);
    };
    const flight = play(false);
    const reduced = play(true);
    assert.equal(flight.length, count <= 5 ? count : count === 15 ? 9 : 16);
    assert.equal(flight.length, reduced.length);
    assert(Math.abs(flight.at(-1) - last) < 1e-6);
    assert.equal(reduced[0], 0);
    flight.forEach((when, i) => assert(Math.abs(when - flight[0] - reduced[i]) < 1e-6));
  }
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
    exponentialRampToValueAtTime(v) {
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
    createOscillator() {
      return {
        ...connect(),
        frequency: parameter(),
        start(at) {
          this.at = at;
          sounds.push(this);
        },
        stop() {},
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
  const cue = { kind: "group", count: 1, x: 0 };
  const play = (enabled, volume) => soundMovement({ enabled, volume, tone: "bubble" }, cue);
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
  assert.equal(sounds[0].frequency.value, 240);
  assert.equal(sounds[0].frequency.end, 920);
  assert.equal(sounds[0].at, 0.52);
  const master = sounds[0].to.to;
  assert.equal(master.gain.value, 0.46);
  assert.equal(master.to.pan.value, -0.55);
  PopSounds.stop();
  assert.equal(master.gain.target, 0);
  sounds[0].onended();
  assert.equal(master.to, null);
  ctx.destination.channelCount = 1;
  play(true, 40);
  assert.equal(sounds[1].to.to.to, ctx.destination);
  sounds[1].onended();

  // Muting must also silence every future hit already queued in Web Audio.
  cue.count = 15;
  play(true, 60);
  const pending = sounds.slice(2);
  assert.equal(pending.length, 9);
  assert(pending.every((osc) => osc.at > ctx.currentTime));
  PopSounds.stop();
  for (const osc of pending) {
    const gain = osc.to.to;
    assert.equal(gain.gain.target, 0);
    osc.onended();
    assert.equal(gain.to, null);
  }
});
