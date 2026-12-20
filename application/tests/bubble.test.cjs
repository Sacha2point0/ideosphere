const { test } = require("node:test");
const assert = require("node:assert/strict");
const { bubblePlacement } = require("../apps/web/collect/bubble-placement.ts");
const { arrange } = require("../apps/web/collect/layout.ts");

const screen = { width: 1280, height: 720 };
const stage = { left: 34, right: 1246, top: 176, bottom: 635 };

test("La bulle se place dans le plateau, sans recouvrir le mot, même aux quatre bords", () => {
  const width = 410,
    height = 235;
  for (const [side, left, top] of [
    ["bottom", 35, 180],
    ["top", 1124, 592],
    ["right", 40, 380],
    ["left", 1120, 380],
  ]) {
    const word = { left, right: left + 120, top, bottom: top + 36 };
    const b = bubblePlacement(word, stage, screen, width, height, false);
    assert.equal(b.side, side);
    assert.equal(b.height, height);
    assert.ok(b.x >= 0 && b.x + width <= screen.width);
    assert.ok(b.y >= stage.top && b.y + height <= stage.bottom);
    if (side === "top" || side === "bottom") {
      assert.ok(b.y + height < word.top || b.y > word.bottom);
      assert.equal(b.x + b.pin, left + 60);
    } else {
      assert.ok(b.x + width < word.left || b.x > word.right);
      assert.equal(b.y + b.pin, top + 18);
    }
  }
});

test("Sur téléphone, un texte long dispose de la hauteur libre sans déborder de l’écran", () => {
  const mobile = { width: 390, height: 844 };
  const board = { left: 10, right: 380, top: 150, bottom: 756 };
  const word = { left: 124, right: 238, top: 372, bottom: 422 };
  const b = bubblePlacement(word, board, mobile, 358, 620, true);
  assert.equal(b.side, "bottom");
  assert.equal(b.y, word.bottom + b.gap);
  assert.equal(b.y + b.height, mobile.height - 12);
  assert.ok(b.height < 620);
  assert.ok(b.x >= 0 && b.x + 358 <= mobile.width);
});

test("L’appui long privilégie le dessus du mot si le texte tient au-dessus du doigt", () => {
  const word = { left: 462, right: 550, top: 358, bottom: 392 };
  assert.equal(bubblePlacement(word, stage, screen, 410, 145, false).side, "bottom");
  assert.equal(bubblePlacement(word, stage, screen, 410, 145, true).side, "top");
});

test("Deux pops avec le même mot restent distincts et de même taille dans le nuage", () => {
  const items = ["Temps", "Écoute", "Temps"].map((keyword, id) => ({
    pop: { id: String(id), keyword },
    w: 105,
    h: 36,
  }));
  const { positions } = arrange(items, 1024, 540);
  assert.equal(positions.size, 3);
  const a = positions.get("0"),
    b = positions.get("2");
  assert.equal(a.w, b.w);
  assert.equal(a.h, b.h);
  assert.ok(Math.abs(a.x - b.x) >= a.w || Math.abs(a.y - b.y) >= a.h);
});
