const { test } = require("node:test");
const assert = require("node:assert/strict");
const { velocity, shouldLaunch } = require("../apps/web/collect/tactile-flick.ts");

test("Un lancer exige une montée ample ou une impulsion brève vers le haut", () => {
  assert.equal(shouldLaunch(-126, 0), true);
  assert.equal(shouldLaunch(-125, 0), false);
  assert.equal(shouldLaunch(-23, -451), true);
  assert.equal(shouldLaunch(-22, -2000), false);
  assert.equal(shouldLaunch(-68, -450), false);
  assert.equal(shouldLaunch(90, 600), false);
});

test("Seules les dernières 115 ms donnent l’élan et une pause l’annule", () => {
  const points = [
    { x: 0, y: 0, t: 0 },
    { x: 0, y: 0, t: 100 },
    { x: 0, y: 0, t: 125 },
    { x: 5, y: -50, t: 140 },
    { x: 15, y: -120, t: 240 },
  ];
  assert.deepEqual(velocity(points, 240), { vx: 100, vy: -700 });
  assert.deepEqual(velocity(points, 341), { vx: 0, vy: 0 });
  assert.deepEqual(velocity([], 10), { vx: 0, vy: 0 });
  assert.equal(shouldLaunch(-120, velocity(points, 341).vy), false);
  assert.equal(shouldLaunch(-140, velocity(points, 341).vy), true);
});
