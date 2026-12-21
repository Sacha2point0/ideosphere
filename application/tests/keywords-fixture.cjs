const assert = require("node:assert/strict");
const { AIRouter } = require("../dist/packages/ai");
function labels(input, word = "Idée") {
  return JSON.stringify(Object.fromEntries(Object.keys(JSON.parse(input.text)).map((k) => [k, word])));
}
function mockKeywords(app) {
  app.get(AIRouter).run = async (_, task, input) => {
    assert.equal(task, "suggest_keyword");
    return labels(input);
  };
}
async function waitFor(get, condition) {
  for (let i = 0; i < 200; i++) {
    const state = await get();
    if (condition(state)) return state;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw Error("État attendu non atteint");
}
const published = (get, n) => waitFor(get, (state) => state.pops.length === n);
module.exports = { labels, mockKeywords, waitFor, published };
