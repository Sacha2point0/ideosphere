const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { localProposals } = require("../dist/packages/contracts/group-proposals");
const { blankBoard, changeBoard } = require("../dist/apps/api/groups");
const { makeApp } = require("../dist/apps/api/main");
const { guestPath } = require("../dist/apps/api/live");
const { Store } = require("../dist/apps/api/store");
const { AIRouter, ModelError } = require("../dist/packages/ai");

test("Les suggestions locales distinguent les phrases malgré un même mot-clé et protègent les groupes", () => {
  const texts = [
    "Nous souhaitons gagner du temps.",
    "Nous manquons de temps pour nous former.",
    "Préserver les temps d’échange entre collègues.",
    "Augmenter la productivité.",
    "Davantage de formations.",
    "Créons des moments de discussion.",
    "Réparer le vélo.",
  ];
  const ideas = texts.map((text, i) => ({ text, id: String(i), keyword: "Temps" }));
  const result = localProposals(ideas, [], "Que changer dans notre organisation ?", false);
  assert.deepEqual(result.map((p) => p.ids.sort().join()).sort(), ["0,3", "1,4", "2,5"]);
  const group = { number: 1, ids: ["0", "6"], links: [["0", "6"]] };
  const fresh = localProposals(ideas, [group], "", false);
  assert(fresh.every((p) => !p.anchor && !p.ids.some((id) => group.ids.includes(id))));
  const attachments = localProposals(ideas, [group], "", true);
  assert(attachments.some((p) => p.anchor === "0" && p.ids.includes("3")));
  assert.deepEqual(
    localProposals(
      [
        { id: "a", text: "Soleil" },
        { id: "b", text: "Marée" },
      ],
      [],
      "",
      false,
    ),
    [],
  );
});

test("Un lot ajusté ajoute ses seuls liens, et une annulation restaure tout le plateau", () => {
  const board = blankBoard();
  const pops = Array.from({ length: 10 }, (_, i) => ({
    id: String(i),
    version: 1,
    detail: i % 2 === 0,
    source: "Source " + i,
  }));
  changeBoard(board, pops, 0, { kind: "group", ids: ["0", "1"] });
  const before = structuredClone(board),
    original = structuredClone(pops);
  const versions = Object.fromEntries(pops.map((p) => [p.id, p.version]));
  const proposals = [{ ids: ["4", "3", "2"] }, { ids: ["6", "5"] }, { ids: ["7", "8"], anchor: "1" }];
  const apply = (ps, vs = versions) =>
    changeBoard(board, pops, 1, { kind: "accept-groups", proposals: ps, versions: vs });
  for (const invalid of [
    { ids: ["5", "6"] },
    { ids: ["9", "9"] },
    { ids: ["0", "9"] },
    { ids: ["9"], anchor: "4" },
    { ids: ["9"], anchor: "missing" },
    { ids: ["9"] },
    { ids: ["missing", "9"] },
    { ids: [] },
  ]) {
    assert.throws(() => apply([...proposals, invalid]));
    assert.deepEqual(board, before);
  }
  assert.throws(() => apply(proposals, { ...versions, 8: 2 }), /changé/);
  assert.throws(() => apply(proposals, {}), /changé/);
  assert.deepEqual(board, before);
  apply(proposals);
  assert.equal(board.version, 2);
  assert.equal(board.groups.length, 3);
  assert.deepEqual(board.groups[0].links, [
    ["0", "1"],
    ["1", "7"],
    ["1", "8"],
  ]);
  assert.deepEqual(board.groups[1].links, [
    ["4", "3"],
    ["4", "2"],
  ]);
  assert.deepEqual(board.groups[2].ids, ["6", "5"]);
  assert.throws(() => apply(proposals), /changé/);
  changeBoard(board, pops, 2, { kind: "undo" });
  assert.deepEqual(board.groups, before.groups);
  assert.deepEqual(pops, original);
  assert.deepEqual(board.history, before.history);
});

test(
  "Séparation entre consultation, consentement, modèle par client et validation des propositions",
  { timeout: 30000 },
  async (t) => {
    delete process.env.DATABASE_URL;
    process.env.NODE_ENV = "test";
    process.env.PGLITE_DIR = "memory://";
    const app = await makeApp();
    t.after(() => app.close());
    await app.listen(0, "127.0.0.1");
    const base = await app.getUrl();
    async function call(path, body, expected = body ? 201 : 200) {
      const response = await fetch(
        base + "/api/" + path,
        body
          ? {
              method: "POST",
              headers: { origin: base, "content-type": "application/json" },
              body: JSON.stringify(body),
            }
          : {},
      );
      const data = await response.json();
      assert.equal(response.status, expected, JSON.stringify(data).slice(0, 200));
      return data;
    }
    const store = app.get(Store),
      ai = app.get(AIRouter);
    const calls = [];
    let answer = '{"groups":[[1,2],[3]]}';
    ai.run = async (settings, task, input, clientId) => {
      calls.push({ task, input, clientId });
      return answer;
    };
    const [initial] = await store.list();
    const { id } = await call("workshops", {
      profileId: initial.id,
      title: "Collecte",
      question: "Comment avancer ?",
      open: true,
      minutes: 0,
    });
    const path = "workshops/" + id,
      endpoint = path + "/group-suggestions";
    const command = (cmd, status) => call(path + "/commands", cmd, status);
    const write = async (text) =>
      (
        await command({
          type: "write",
          text,
          keyword: "Confidentiel",
          requestId: randomUUID().replaceAll("-", ""),
        })
      ).id;
    const a = await write("A"),
      b = await write("B"),
      c = await write("Source ancienne"),
      d = await write("D"),
      e = await write("E"),
      removed = await write("Exclu");
    await command({ type: "edit", id: c, text: "C", keyword: "Mot privé", version: 1 });
    await command({ type: "remove", id: removed, deleted: true });
    await command({ type: "structure", action: { kind: "group", ids: [a, b] }, version: 0 });
    const before = await call(path);
    assert(!guestPath("POST", "/api/" + endpoint, before.code));
    const query = {
      revision: before.revision,
      profileRevision: initial.revision,
      includeGroups: false,
      confirmRemote: true,
    };
    await call(endpoint, query, 400);
    const options = initial.ai;
    options.localOnly = false;
    options.routes.suggest_groups = { provider: "anthropic", model: "simulated" };
    const save = () => ({ name: initial.name, theme: initial.theme, ai: options });
    const profile = await store.save(initial.id, initial.revision, save());
    await call(endpoint, query, 409);
    query.profileRevision = profile.revision;
    await call(endpoint, { ...query, confirmRemote: false }, 400);
    await call(endpoint, { ...query, provider: "local" }, 400);
    await call(endpoint, { ...query, revision: 0 }, 409);
    assert.equal(calls.length, 0);
    assert.deepEqual(await call(endpoint, query), [{ ids: [c, d] }]);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].task, "suggest_groups");
    assert.equal(calls[0].clientId, initial.id);
    assert.deepEqual(JSON.parse(calls[0].input.text), {
      title: before.title,
      question: before.question,
      ideas: [
        { id: 1, text: "C" },
        { id: 2, text: "D" },
        { id: 3, text: "E" },
      ],
    });
    assert.deepEqual((await call(path)).board, before.board);
    query.includeGroups = true;
    answer = '{"groups":[[1],[2],[3],[4]]}';
    assert.deepEqual(await call(endpoint, query), []);
    assert.deepEqual(JSON.parse(calls.at(-1).input.text).ideas, [
      { id: 1, text: "A B" },
      { id: 2, text: "C" },
      { id: 3, text: "D" },
      { id: 4, text: "E" },
    ]);
    for (const invalid of [
      "not-json",
      null,
      {
        groups: [
          [1, 2],
          [2, 4],
        ],
      },
      { groups: [[1, 3]], title: "Titre" },
      { groups: [[1, 2, 2]] },
      { groups: [[0, 1]] },
      { groups: [[3, 5]] },
      { groups: [[]] },
    ]) {
      answer = JSON.stringify(invalid);
      await call(endpoint, query, 502);
    }
    assert.deepEqual((await call(path)).board, before.board);
    ai.run = async () => {
      throw new ModelError("unavailable");
    };
    await call(endpoint, query, 502);
    ai.run = async () => {
      await write("Arrivée tardive");
      return '{"groups":[[2,3],[1,4]]}';
    };
    const proposals = await call(endpoint, query);
    assert.deepEqual(proposals, [{ ids: [c, d] }, { ids: [e], anchor: a }]);
    const versions = Object.fromEntries(
      before.pops.filter((p) => !p.deleted).map((p) => [p.id, p.version]),
    );
    const action = {
      kind: "accept-groups",
      proposals,
      versions,
      title: before.title,
      question: before.question,
    };
    const accept = { type: "structure", version: 1, action };
    await command({ ...accept, action: { ...action, question: "Autre" } }, 409);
    await command(accept);
    const changed = await call(path);
    assert.deepEqual(
      changed.board.groups.map((g) => g.ids),
      [
        [a, b, e],
        [c, d],
      ],
    );
    assert(!("board" in (await call("participate/" + before.code))));
    await command({ type: "structure", version: 2, action: { kind: "undo" } });
    const previous = await call(path);
    assert.deepEqual(previous.board.groups, before.board.groups);
    options.localOnly = true;
    options.routes.suggest_groups = { provider: "ollama", model: "test" };
    const local = await store.save(initial.id, profile.revision, save());
    query.profileRevision = local.revision;
    query.confirmRemote = false;
    query.revision = previous.revision;
    ai.run = async () => {
      await command({ type: "edit", id: c, text: "Corrigé", keyword: "Changement", version: 2 });
      return '{"groups":[[2,3]]}';
    };
    await call(endpoint, query, 409);
    await command({ ...accept, version: previous.board.version }, 409);
    assert.deepEqual((await call(path)).board, previous.board);
  },
);
