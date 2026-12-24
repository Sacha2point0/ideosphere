const { test } = require("node:test");
const assert = require("node:assert/strict");
const { makeApp } = require("../dist/apps/api/main");
const { Store } = require("../dist/apps/api/store");
const { guestPath } = require("../dist/apps/api/live");
const { activity } = require("../dist/packages/contracts/agenda");

test("Météo · QR unique, envois simultanés, confidentialité, modification et reprise", async (t) => {
  delete process.env.DATABASE_URL;
  process.env.NODE_ENV = "test";
  process.env.PGLITE_DIR = "memory://";
  const app = await makeApp();
  t.after(() => app.close());
  await app.listen(0, "127.0.0.1");
  const base = await app.getUrl();
  async function call(path, body, status, method = body ? "POST" : "GET") {
    const res = await fetch(base + "/api/" + path, {
      method,
      headers: { "content-type": "application/json", Origin: base },
      body: JSON.stringify(body),
    });
    const data = await res.json();
    assert.equal(res.status, status ?? (method === "POST" ? 201 : 200), JSON.stringify(data).slice(0, 200));
    return data;
  }
  const store = app.get(Store);
  const { id } = await call("workshops", {
    charterId: (await store.list())[0].id,
    title: "Notre atelier",
    question: "Quels sujets ?",
    minutes: 0,
    open: true,
  });
  const path = "workshops/" + id,
    agenda = path + "/agenda";
  const first = await call(agenda);
  const ice = activity("ice"),
    second = activity("ice"),
    sheet = activity("sheet");
  const plan = { ...first.plan, items: [ice, second, sheet, ...first.plan.items] };
  await call(agenda, { plan, revision: 0 }, 200, "PUT");
  const { code } = await call(path),
    guest = "participate/" + code,
    route = guest + "/weather",
    host = agenda + "/weather/" + ice.id;
  assert(guestPath("POST", "/api/" + route, code));
  assert(!guestPath("GET", "/api/" + host, code));
  const { token } = await call(guest + "/identity", { alias: "Lou" });
  await call(host, { revision: 1, open: true }, 409);
  await call(host, { revision: 1, open: true, replace: id });
  const phone = await call(guest);
  assert.equal(phone.weather, true);
  assert.equal(phone.mobileText, false);
  assert.equal(phone.status, "open");
  assert.equal((await call(agenda)).weather, ice.id);
  const run = phone.channel;
  const other = await call(guest + "/identity", { alias: "Jules" });
  const choice = { region: "53", sky: "Tornade" };
  await Promise.all([token, other.token].map((token) => call(route, { token, run, choice })));
  assert.equal((await call(host)).answers.length, 2);
  assert(!/Lou|Jules|Tornade|answers/.test(JSON.stringify(await call(guest))));
  assert.deepEqual((await call(route, { run, token })).choice, choice);
  await call(route, { token, run, choice: { sky: "Soleil", region: "01" } });
  const result = await call(host);
  assert.equal(result.answers.length, 2);
  assert.equal(result.answers.find((a) => a.name === "Lou").region, "01");
  assert(!JSON.stringify(result).includes(token));
  await call(route, { run, token: "x".repeat(48), choice }, 403);
  await call(route, { run, token, choice: { ...choice, region: "00" } }, 400);
  await call(route, { run, token, choice: { ...choice, sky: "Neige" } }, 400);
  await call(agenda + "/open", { revision: 2, activity: id }, 409);
  await call(agenda + "/weather/" + second.id, { revision: 2, open: true }, 409);
  await call(host, { revision: 2, open: false });
  assert.equal((await call(guest)).status, "closed");
  await call(route, { run, token, choice }, 409);
  await call(host, { revision: 3, open: true });
  await call(route, { run, token, choice }, 409);
  assert.equal((await call(host)).answers.length, 2);
  await call(host, { revision: 4, open: false });
  await call(agenda + "/weather/" + second.id, { revision: 5, open: true });
  assert.equal((await call(agenda + "/weather/" + second.id)).answers.length, 0);
  await call(agenda + "/weather/" + second.id, { revision: 6, open: false });
  await call(agenda + "/open", { revision: 7, activity: id });
  assert.equal((await call(guest)).weather, undefined);
  assert.equal((await call(guest)).status, "open");
});
