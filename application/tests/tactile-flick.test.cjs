const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  velocity,
  shouldLaunch,
  dragOffset,
  flightTarget,
} = require("../apps/web/collect/tactile-flick.ts");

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

test("Un grand geste sur écran réduit conserve la fin de la trajectoire à l’écran", () => {
  for (const [center, height] of [
    [110, 120],
    [165, 140],
    [221, 194],
    [300, 290],
    [490, 560],
  ]) {
    assert.equal(dragOffset(-20, center, height), -20);
    const y = dragOffset(-510, center, height);
    assert.ok(center + y >= 70);
    assert.ok(center + y > height * 0.46 + 10);
    assert.ok(y <= dragOffset(-170, center, height));
    const end = flightTarget(center, 95, y, 3800, -4900, 290);
    assert.ok(end.y < y);
    assert.equal(center + end.y, 26);
    assert.ok(Math.abs(end.x) < 145);
    assert.ok(end.duration >= 260 && end.duration < 500);
  }
});

test("Le bouton et le glissement gardent le même point de fuite, avec un rythme adapté à l’élan", () => {
  const button = flightTarget(340, 0, 0, 100, -950, 360);
  const fast = flightTarget(340, -20, -110, -380, -1800, 360);
  const slow = flightTarget(340, -20, -110, -380, 0, 360);
  assert.equal(fast.y, button.y);
  assert.ok(fast.x < -20 && fast.duration < slow.duration);
  assert.ok(button.duration > fast.duration);
});
