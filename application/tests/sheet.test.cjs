const { test } = require("node:test");
const assert = require("node:assert/strict");

const { makeApp } = require("../dist/apps/api/main");
const { Store } = require("../dist/apps/api/store");
const { guestPath } = require("../dist/apps/api/live");
const { activity } = require("../dist/packages/contracts/agenda");

test("Fiches • groupes isolés, éditions concurrentes, reprise, audio et historique", async (t) => {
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
  const sheet = {
    ...activity("sheet"),
    audio: "live",
    subjects: ["Préparer", "Animer"],
    groups: 2,
    hints: ["Action précise"],
  };
  const plan = { ...first.plan, items: [...first.plan.items, sheet] };
  await call(agenda, { plan, revision: 0 }, 200, "PUT");
  const route = agenda + "/sheet/" + sheet.id;
  const { code } = await call(path),
    guest = "participate/" + code;
  assert(guestPath("POST", "/api/" + guest + "/sheet", code));
  const initial = await call(route);
  const draftWrite = {
    run: initial.info.run,
    initial: { activity: sheet.id, revision: 1 },
    group: 1,
    field: 4,
    action: "write",
    text: "Avant ouverture",
    version: 0,
  };
  await call(path + "/sheet", draftWrite);
  await call(path + "/sheet", draftWrite, 409);
  assert.equal((await call(route)).groups[1].cells[4].text, "Avant ouverture");
  const pendingLink = (await call(route)).info.linkId;
  assert.ok(pendingLink);
  assert.equal((await call(route)).info.linkId, pendingLink);
  await call(route, { revision: 1, open: true }, 409);
  await call(route, { revision: 1, open: true, replace: id });
  const { run, linkId } = (await call(guest)).sheet;
  assert.equal(linkId, pendingLink);
  const register = async (alias) => (await call(guest + "/identity", { alias })).token;
  const token = await register("Ana"),
    other = await register("Bob");
  const access = { run, group: 0, token };
  const post = (body, status) => call(guest + "/sheet", { ...access, ...body }, status);
  await post({ action: "get" }, 409);
  await post({ action: "join" });
  await post({ action: "join", group: 1, token: other });
  await post({ action: "get", group: 1 }, 409);
  const write = { action: "write", field: 0, version: 0, text: "Former les équipes" };
  await post(write);
  await post({ ...write, text: "Conflit" }, 409);
  assert.equal((await post({ action: "get", token: other, group: 1 })).cells[0].text, "");
  assert(!JSON.stringify(await call(guest)).includes("Former les équipes"));
  const host = await call(route);
  assert.deepEqual(host.info.people, [1, 1]);
  assert.equal(host.groups[0].cells[0].text, write.text);
  await call(path + "/sheet", { run, group: 0, field: 0, action: "undo", version: 1 });
  assert.equal((await post({ action: "get" })).cells[0].text, "");
  await post({ action: "redo", field: 0, version: 2 });
  const { AIRouter } = require("../dist/packages/ai");
  const ai = app.get(AIRouter);
  const models = await store.getModels();
  const { suggestion } = require("../dist/packages/contracts/suggestions");
  models.ai.routes.transcribe = suggestion("transcribe", "whisper");
  models.ai.routes.edit_content = suggestion("edit_content", "ollama");
  await store.saveModels(models);
  ai.run = async (_config, task) =>
    task === "transcribe"
      ? "Camille propose vendredi."
      : JSON.stringify({
          items: [
            { field: 0, text: "Essai vendredi", quote: "vendredi" },
            { field: 1, text: "Marie", quote: "invention" },
            { field: 2, text: "Camille", quote: "Camille" },
          ],
        });
  const response = await fetch(base + "/api/" + guest + "/audio", {
    method: "POST",
    headers: {
      Origin: base,
      "Content-Type": "application/octet-stream",
      "x-sheet-run": run,
      "x-sheet-group": "0",
      "x-audio-format": "webm",
      "x-participant-token": token,
    },
    body: "fixture",
  });
  const data = await response.json();
  assert.equal(response.status, 201, JSON.stringify(data));
  assert.equal(data.suggestions.length, 2);
  assert.equal(data.cells[0].text, write.text);
  await post({ action: "apply", field: 0, id: data.suggestions[0].id, version: 3 });
  assert.equal((await post({ action: "get" })).cells[0].source, "vendredi");
  const dictation = await fetch(base + "/api/" + guest + "/audio", {
    method: "POST",
    headers: {
      Origin: base,
      "Content-Type": "application/octet-stream",
      "x-sheet-run": run,
      "x-sheet-group": "0",
      "x-sheet-field": "1",
      "x-audio-format": "webm",
      "x-participant-token": token,
    },
    body: "fixture",
  });
  const proposed = (await dictation.json()).suggestions;
  assert.equal(proposed[1].text, "Camille propose vendredi.");
  const batch = { action: "applyAll", ids: proposed.map((p) => p.id) };
  await post({ ...batch, ids: batch.ids.slice(1) }, 409);
  const accepted = await post(batch);
  assert.equal(accepted.cells[2].text, "Camille");
  assert.equal(accepted.cells[1].source, "Camille propose vendredi.");
  assert.equal(accepted.suggestions.length, 0);
  await post(batch, 409);
  await post({ action: "undo", field: 2, version: 1 });
  assert.equal((await post({ action: "get" })).cells[2].text, "");
  const { sheetAction } = require("../dist/apps/api/sheet");
  const proposals = [3, 4].map((field) => ({
    id: require("node:crypto").randomUUID(),
    field,
    version: 0,
    text: "Vendredi",
    source: "vendredi",
  }));
  await sheetAction(store, { code }, { ...access, action: "audio" }, proposals);
  await post({ action: "write", field: 4, version: 0, text: "Samedi" });
  await post({ action: "applyAll", ids: proposals.map((p) => p.id) }, 409);
  const after = await post({ action: "get" });
  assert.equal(after.cells[3].text, "");
  assert.equal(after.cells[4].text, "Samedi");
  assert.equal(after.suggestions.length, 2);
  await call(agenda + "/open", { revision: 2, activity: id }, 409);
  await call(route, { revision: 2, open: false });
  await post({ action: "get" }, 409);
  await call(route, { revision: 3, open: true });
  await post({ action: "get" }, 409);
  assert.equal((await call(route)).groups[0].cells[0].text, "Essai vendredi");
  assert.equal((await call("workshops"))[0].status, "open");
  const saveGroup = async (change) =>
    call(route + "/groups", { revision: (await call(agenda)).revision, change });
  const old = (await call(route)).info.run;
  await saveGroup({ action: "save", title: "Suivi", description: "Mesurer les résultats" });
  assert.equal((await call(route)).groups[2].description, "Mesurer les résultats");
  await call(route + "/groups", { revision: 4, change: { action: "remove", index: 0 } }, 409);
  await saveGroup({ action: "remove", index: 0 });
  assert.notEqual((await call(route)).info.run, old);
  assert.notEqual((await call(route)).info.linkId, pendingLink);
  await saveGroup({ action: "restore" });
  assert.equal((await call(route)).groups[2].cells[0].text, "Essai vendredi");
  const prev = await call(agenda);
  const a = prev.plan.items.find((x) => x.id === sheet.id);
  const fields = a.fields;
  a.fields = ["Objectif"];
  a.hints = [];
  a.source = prev.plan.items[0].id;
  await call(agenda, { plan: prev.plan, revision: prev.revision }, 200, "PUT");
  assert.equal((await call(route)).groups[2].cells[0].text, "");
  a.fields = fields;
  await call(agenda, { plan: prev.plan, revision: prev.revision + 1 }, 200, "PUT");
  assert.equal((await call(route)).groups[2].cells[0].text, "Essai vendredi");
});

test("QR de groupe • conserve l’invitation et limite le raccourci à sa fiche", () => {
  const { sheetLink, linkedGroup } = require("../dist/packages/contracts/sheet");
  const base = "https://atelier.test/?participer=invitation";
  const { hash, pathname, search } = new URL(sheetLink(base, "run-a", 1));
  assert(guestPath("GET", pathname + search, "invitation"));
  assert.equal(linkedGroup(hash, "run-a", 2), 1);
  assert.equal(linkedGroup(hash, "run-b", 2), undefined);
  assert.equal(linkedGroup(hash, "run-a", 1), undefined);
  assert.equal(linkedGroup("", "run-a", 2), undefined);
  assert.equal(linkedGroup("#fiche=run-a&groupe=0", "run-a", 2), undefined);
});
