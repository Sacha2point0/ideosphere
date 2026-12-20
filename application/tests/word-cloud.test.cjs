const { test } = require("node:test");
const assert = require("node:assert/strict");
const { cloudLayout, toneIndex } = require("../apps/web/collect/word-cloud.ts");

const sample = Array.from({ length: 102 }, (_, i) => ({
  id: String(i),
  ordinal: i + 1,
  em: 2 + ((i * 53) % 59) / 13,
}));
function checkBoard(board, width) {
  const boxes = Array.from(board.positions.values());
  assert.equal(boxes.length, 102);
  for (const [i, a] of boxes.entries()) {
    assert.ok(a.x >= 0 && a.y >= 0 && a.x + a.w <= width && a.y + a.h <= board.bottom);
    for (const b of boxes.slice(i + 1)) {
      assert.ok(
        a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y,
        "Chevauchement dans le nuage",
      );
    }
  }
}

test("Les 102 mots forment un nuage dense, arrondi, avec sept nuances et sans chevauchement", () => {
  const width = 1364,
    height = 627;
  const cloud = cloudLayout(sample, width, height, false);
  checkBoard(cloud, width);
  assert.equal(cloud.bottom, height);
  const boxes = [...cloud.positions.values()];
  const sizes = boxes.map((box) => box.font);
  assert.ok(Math.max(...sizes) / Math.min(...sizes) > 1.65);
  assert.equal(new Set(sample.map((p) => toneIndex(p.ordinal))).size, 7);
  const centers = boxes.map((a) => [
    Math.abs((a.x + a.w / 2) / width - 0.5),
    Math.abs((a.y + a.h / 2) / height - 0.5),
  ]);
  assert.ok(centers.every(([dx, dy]) => dx < 0.38 || dy < 0.38));
  assert.ok(centers.some(([dx]) => dx > 0.42) && centers.some(([, dy]) => dy > 0.42));
  assert.deepEqual(cloudLayout(sample, width, height, false), cloud);
});

test("Répéter un mot ne fusionne ni ne grossit les pops de même largeur", () => {
  const words = ["Temps", "Temps", "Temps"].map((keyword, i) => ({
    keyword,
    id: String(i),
    ordinal: i + 1,
    em: 2.5,
  }));
  const cloud = cloudLayout(words, 1024, 580, false);
  assert.equal(cloud.positions.size, 3);
  assert.deepEqual(
    cloud,
    cloudLayout(
      words.map((w, i) => ({ ...w, keyword: "Nom " + i })),
      1024,
      580,
      false,
    ),
  );
  assert.notDeepEqual(cloud.positions.get("0"), cloud.positions.get("1"));
});

test("Les positions manuelles sont prioritaires et les détails préservent les autres corps de texte", () => {
  const moved = sample.map((p, i) => (i === 0 ? { ...p, position: { x: 0.08, y: 0.08 } } : p));
  const base = cloudLayout(moved, 1364, 627, false);
  checkBoard(base, 1364);
  const a = base.positions.get("0");
  assert.ok(Math.abs(a.x - 6 - 0.08 * (1360 - a.w - 12)) < 0.01);
  const partial = cloudLayout(
    moved.map((p, i) => (i === 1 ? { ...p, note: { w: 315, h: 135 } } : p)),
    1364,
    627,
    false,
  );
  checkBoard(partial, 1364);
  assert.equal(partial.positions.get("1").w, 315);
  for (const [id, rect] of base.positions)
    if (id !== "1") assert.equal(partial.positions.get(id).font, rect.font);
});
test("Sur téléphone, la hauteur du nuage s’étend sans couper les 102 mots", () => {
  const cloud = cloudLayout(sample, 365, 605, true);
  assert.ok(cloud.bottom > 605);
  checkBoard(cloud, 365);
});
