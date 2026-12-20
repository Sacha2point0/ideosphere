const { test } = require("node:test");
const assert = require("node:assert/strict");
const { relativePoint, waveCenter, spatialSound } = require("../apps/web/collect/spatial.ts");
const { PopSounds } = require("../apps/web/collect/sounds.js");

const semitones = (settings) => 12 * Math.log2(settings.pitchMultiplier);
const approx = (value, target) => assert.ok(Math.abs(value - target) < 1e-6, value + " != " + target);

test("La hauteur augmente vers le haut, le panoramique suit la gauche et la droite", () => {
  const panel = { left: 60, top: 120, width: 900, height: 600 };
  const top = spatialSound(relativePoint(panel, 60, 120), 0.5);
  const bottom = spatialSound(relativePoint(panel, 960, 720), 0.5);
  approx(semitones(top), 4);
  approx(semitones(bottom), -4);
  approx(top.pan, -0.55);
  approx(bottom.pan, 0.55);
  assert.deepEqual(spatialSound(relativePoint(panel, 510, 420), 0.5), { pitchMultiplier: 1, pan: 0 });
  assert.deepEqual(spatialSound(), { pitchMultiplier: 1, pan: 0 });
  assert.deepEqual(relativePoint(panel, -500, 3000), { x: 0, y: 1 });
});

test("Au même endroit, la variation est limitée à 0,6 demi-ton de chaque côté et conserve la balance", () => {
  const point = { x: 0.22, y: 0.25 };
  const low = spatialSound(point, 0),
    high = spatialSound(point, 1);
  approx(semitones(low), 1.4);
  approx(semitones(high), 2.6);
  assert.equal(low.pan, high.pan);
});

test("Une vague donne un poids égal à chaque mot visible, y compris après défilement", () => {
  const area = { left: 10, top: 200, width: 1000, height: 500 };
  const a = { left: 190, top: 280, width: 40, height: 40 };
  const b = { left: 710, top: 580, width: 200, height: 40 };
  const outside = { ...a, top: -50 };
  assert.deepEqual(waveCenter(area, [a]), { x: 0.2, y: 0.2 });
  assert.deepEqual(waveCenter(area, [a, b, outside]), { x: 0.5, y: 0.5 });
  assert.equal(waveCenter(area, [outside]), undefined);
  assert.equal(waveCenter(area, []), undefined);
});

test("La synthèse conserve le volume et la hauteur en mono ou sans panoramique", (t) => {
  const param = () => ({
    setValueAtTime(value) {
      this.value = value;
    },
    linearRampToValueAtTime() {},
    exponentialRampToValueAtTime(value) {
      this.end = value;
    },
  });
  const node = () => ({
    connect(to) {
      this.to = to;
    },
    disconnect() {
      this.to = null;
    },
  });
  const ctx = {
    currentTime: 0,
    state: "running",
    destination: { channelCount: 2 },
    createGain: () => ({ ...node(), gain: param() }),
    createOscillator() {
      return (this.osc = { ...node(), frequency: param(), start() {}, stop() {} });
    },
    createStereoPanner() {
      return { ...node(), pan: param() };
    },
  };
  const previous = global.window;
  global.window = {
    AudioContext: class {
      constructor() {
        return ctx;
      }
    },
  };
  t.after(() => {
    ctx.state = "closed";
    if (previous === undefined) delete global.window;
    else global.window = previous;
  });
  function fire() {
    PopSounds.play("bubble", { volume: 0.35, pitchMultiplier: 1.2, pan: -0.4 });
    const master = ctx.osc.to.to;
    assert.equal(master.gain.value, 0.35);
    approx(ctx.osc.frequency.value, 240 * 1.2);
    approx(ctx.osc.frequency.end, 920 * 1.2);
    const output = master.to;
    ctx.osc.onended();
    assert.equal(master.to, null);
    return output;
  }
  const panner = fire();
  assert.equal(panner.pan.value, -0.4);
  assert.equal(panner.to, null);
  ctx.destination.channelCount = 1;
  assert.equal(fire(), ctx.destination);
  ctx.destination.channelCount = 2;
  delete ctx.createStereoPanner;
  assert.equal(fire(), ctx.destination);
});
