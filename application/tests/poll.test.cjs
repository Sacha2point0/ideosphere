const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { makeApp } = require("../dist/apps/api/main");
const { Store } = require("../dist/apps/api/store");
const { guestPath } = require("../dist/apps/api/live");
const { activity } = require("../dist/packages/contracts/agenda");
const { ranking, pollCards, previousSelection } = require("../dist/packages/contracts/poll");

async function fixture(t, method = "points") {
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
  const second = activity("collect");
  const vote = { ...activity("vote"), source: second.id, points: 2, method };
  const plan = { ...first.plan, items: [...first.plan.items, second, vote] };
  await call(agenda, { plan, revision: 0 }, 200, "PUT");
  const poll = agenda + "/vote/" + vote.id;
  const { code } = await call(path);
  const guest = "participate/" + code;
  const register = async (alias) => (await call(guest + "/identity", { alias })).token;
  const token = await register("Ana");
  const { id: child } = await call(agenda + "/open", { revision: 1, activity: second.id, replace: id });
  const options = [
    { group: 1, version: 1 },
    { group: 2, version: 1, ideas: [0, 2] },
  ];
  const open = { action: "open", revision: 2, replace: child, options };
  assert(guestPath("POST", "/api/" + guest + "/ballot", code));
  assert(!guestPath("POST", "/api/" + poll, code));
  await call(poll, open, 400);
  const [{ data }] = await store.query("SELECT data FROM collect_sessions WHERE id=$1", [child]);
  data.board = { version: 3, serial: 3, history: [], groups: [] };
  data.themes = {};
  for (const n of [1, 2, 3]) {
    const uid = randomUUID(),
      text = "Source privée " + n;
    data.pops.push({ id: uid, text, version: 1, deleted: false });
    data.board.groups.push({ number: n, ids: [uid] });
    data.themes[n] = [
      {
        group: n,
        version: 1,
        symbol: [12, 1, 14][n - 1],
        title: ["Mieux préparer les réunions", "Gérer le temps", "Inviter les bonnes personnes"][n - 1],
        sources: [{ id: uid, text }],
        bullets: (n === 2
          ? ["Désigner un gardien du temps", "Idée écartée", "Prévoir des pauses"]
          : ["Préparer un support"]
        ).map((t) => ({ text: t, ids: [uid] })),
      },
    ];
  }
  const persist = () =>
    store.query("UPDATE collect_sessions SET data=$2,revision=revision+1 WHERE id=$1", [
      child,
      JSON.stringify(data),
    ]);
  await persist();
  return {
    call,
    poll,
    path,
    agenda,
    guest,
    register,
    token,
    second,
    id,
    options,
    open,
    data,
    persist,
    plan,
    vote,
  };
}

test("Gommettes • sélection mixte, gel des contenus, confidentialité, concurrence et nouveau tour", async (t) => {
  const { call, poll, path, agenda, guest, register, token, second, id, options, open, data, persist } =
    await fixture(t);
  const before = await call(poll);
  assert.equal(before.options.length, 3);
  for (const ideas of [[], [-1], [3], [0, 0]])
    await call(poll, { ...open, options: [{ ...options[1], ideas }] }, 400);
  await call(poll, { ...open, options: [options[0], options[0]] }, 409);
  await call(poll, { ...open, options: [{ group: 1, version: 2 }] }, 409);
  await call(poll, { ...open, replace: undefined }, 409);
  assert.equal((await call(guest)).status, "open");
  await call(poll, { ...open, budget: 3 }, 400);
  await call(poll, { ...open, budget: 0 }, 400);
  await call(poll, open);
  const phone = await call(guest);
  assert.equal(phone.status, "open");
  assert.equal(phone.mobileText, false);
  assert.equal(phone.poll.options.length, 3);
  assert.deepEqual(
    phone.poll.options.map((x) => x.title),
    ["Mieux préparer les réunions", "Désigner un gardien du temps", "Prévoir des pauses"],
  );
  const cards = pollCards(phone.poll.options);
  assert.equal(cards.length, 2);
  assert.equal(cards[0].whole, 0);
  assert.equal(cards[0].symbol, 12);
  assert.deepEqual(
    cards[1].items.map((i) => i.index),
    [1, 2],
  );
  assert.equal(phone.poll.options[1].parent, "Gérer le temps");
  assert.doesNotMatch(
    JSON.stringify(phone),
    /Source privée|Idée écartée|Inviter les bonnes personnes|voters|totals|scores/,
  );
  assert.equal((await call("workshops"))[0].status, "open");
  data.status = "closed";
  data.inactive = true;
  data.themes[2][0].bullets[0].text = "Autre texte";
  await persist();
  assert.deepEqual((await call(guest)).poll, phone.poll);
  const late = await register("Sam");
  const round = phone.poll.id;
  const send = (token, points, status) => call(guest + "/ballot", { token, id: round, points }, status);
  assert.equal((await send(token)).recorded, false);
  await send("a".repeat(48), [3, 0, 0], 403);
  for (const points of [
    [1, 0, 0],
    [2, 0, 0],
    [1, 1, 1],
    [4, 0, 0],
    [2, 1],
    [-1, 4, 0],
    [1.5, 1.5, 0],
  ])
    await send(token, points, 400);
  await call(agenda + "/open", { revision: 2, activity: id }, 409);
  await call(poll, { action: "reveal", id: round });
  assert.deepEqual((await call(poll)).rounds[0].scores, [0, 0, 0]);
  await send(token, [1, 1, 0]);
  assert.deepEqual((await call(poll)).rounds[0].scores, [1, 1, 0]);
  assert.equal((await call(guest)).status, "open");
  assert.doesNotMatch(JSON.stringify(await call(guest)), /"(voters|scores|totals)"/);
  await call(poll, { action: "hide", id: round });
  const more = await Promise.all(Array.from({ length: 8 }, (_, i) => register("Test " + i)));
  await Promise.all([
    send(token, [0, 1, 1]),
    send(late, [1, 0, 1]),
    ...more.map((x, i) => send(x, i < 6 ? [1, 1, 0] : [0, 1, 1])),
  ]);
  assert.equal((await send(token)).recorded, true);
  assert.equal((await call(poll)).rounds[0].count, 10);
  for (const url of [poll, path, guest, agenda])
    assert.doesNotMatch(JSON.stringify(await call(url)), /"(voters|scores|totals)"/);
  await call(poll, { action: "close", id: round });
  assert.equal((await call(guest)).status, "closed");
  assert(!("scores" in (await call(poll)).rounds[0]));
  await send(late, [1, 1, 1], 409);
  await call(poll, { action: "reveal", id: round });
  const result = (await call(poll)).rounds[0];
  assert.deepEqual(result.scores, [8, 9, 3]);
  assert.deepEqual(
    ranking(result).map((x) => x.rank),
    [1, 2, 3],
  );
  assert.deepEqual(
    ranking({ ...result, scores: [2, 2, 1] }).map((x) => x.rank),
    [1, 1, 3],
  );
  await call(poll, {
    ...open,
    revision: 3,
    replace: undefined,
    options: [{ group: 2, version: 1, ideas: [2] }],
  });
  await send(token, [3, 0, 0], 409);
  const next = await call(guest);
  assert.equal(next.poll.options.length, 1);
  assert.equal(next.poll.points, 1);
  assert(!("scores" in (await call(poll)).rounds[1]));
  assert.equal(next.poll.options[0].title, "Prévoir des pauses");
  assert.equal((await call(guest + "/ballot", { id: next.poll.id, token })).recorded, false);
  assert.deepEqual((await call(poll)).rounds[0], result);
  await call(poll, { action: "hide", id: round });
  assert(!("scores" in (await call(poll)).rounds[0]));
  await call(poll, { action: "reveal", id: next.poll.id });
  await call(poll, { action: "close", id: next.poll.id });
  assert.deepEqual((await call(poll)).rounds[1].scores, [0]);
  await call(poll, { action: "close", id: next.poll.id }, 409);
  // Regrouping archives one theme and changes another after the second round.
  data.board.groups.shift();
  data.board.groups[0].ids.push(data.pops[0].id);
  await persist();
  const saved = await call(poll);
  assert.deepEqual(
    saved.options.map((o) => [o.group, o.availability]),
    [
      [2, "outdated"],
      [3, undefined],
      [1, "archived"],
    ],
  );
  assert.equal(previousSelection(saved.options, result), undefined);
  assert.deepEqual(previousSelection(saved.options, saved.rounds[1]), {
    excluded: [3, 1],
    ideas: { "2-1": [2] },
  });
  const repeat = { ...open, revision: 4, replace: undefined };
  await call(poll, repeat, 409);
  await call(poll, {
    ...repeat,
    options: [
      { group: 1, version: 1, availability: "archived" },
      { group: 2, version: 1, availability: "outdated", ideas: [2] },
    ],
  });
  const replay = (await call(guest)).poll;
  assert.deepEqual(replay.options, [phone.poll.options[0], next.poll.options[0]]);
  assert.deepEqual((await call(poll)).rounds.slice(0, 2), saved.rounds);
  await call(poll, { action: "close", id: replay.id });
  await call(agenda + "/open", { revision: 5, activity: second.id });
  assert.equal((await call(guest)).poll, undefined);
  assert.equal((await call(guest)).mobileText, true);
});

test("Jugement majoritaire • échelle figée, sélection mixte, bulletin complet, secret et tours", async (t) => {
  const { call, poll, agenda, guest, register, token, open, plan, vote } = await fixture(t, "mentions");
  await call(poll, { ...open, budget: 1 }, 400);
  await call(poll, open);
  const phone = (await call(guest)).poll;
  assert.deepEqual(phone.scale, vote.scale.split("\n"));
  const id = phone.id;
  const cast = (token, grades, status) => call(guest + "/ballot", { token, id, grades }, status);
  for (const grades of [[], [0, 1], [0, 1, 2, 3], [0, -1, 2], [5, 1, 2], [0.5, 2, 1]])
    await cast(token, grades, 400);
  await call(guest + "/ballot", { id, token, points: [1, 0, 1] }, 400);
  const other = await register("Jules");
  await Promise.all([cast(token, [0, 0, 4]), cast(token, [0, 0, 4]), cast(other, [1, 0, 2])]);
  const hidden = (await call(poll)).rounds[0];
  assert.equal(hidden.count, 2);
  assert(!hidden.distributions && !hidden.scores);
  await call(poll, { action: "reveal", id });
  const shown = (await call(poll)).rounds[0];
  assert.deepEqual(shown.distributions, [
    [1, 1, 0, 0, 0],
    [2, 0, 0, 0, 0],
    [0, 0, 1, 0, 1],
  ]);
  assert.doesNotMatch(JSON.stringify(await call(guest)), /"(grades|distributions|voters|totals|scores)"/);
  await call(poll, { action: "hide", id });
  assert.equal((await call(poll)).rounds[0].distributions, undefined);
  await call(poll, { action: "close", id });
  await cast(token, [1, 1, 1], 409);
  vote.method = "points";
  await call(agenda, { plan, revision: 3 }, 409, "PUT");
  vote.method = "mentions";
  vote.scale = "Oui\nNon";
  await call(agenda, { plan, revision: 3 }, 200, "PUT");
  await call(poll, { ...open, replace: undefined, revision: 4 });
  const rounds = (await call(poll)).rounds;
  assert.deepEqual(rounds[0].scale, phone.scale);
  assert.deepEqual(rounds[1].scale, ["Oui", "Non"]);
  assert.equal(rounds[1].count, 0);
});

test("Médiane inférieure et départage par retraits successifs, toutes répartitions de 1 à 12 voix sur 4 mentions", () => {
  const { majority } = require("../dist/packages/contracts/majority");
  for (let n = 1; n <= 12; n++) {
    const rows = [];
    for (let a = 0; a <= n; a++)
      for (let b = 0; b <= n - a; b++)
        for (let c = 0; c <= n - a - b; c++) rows.push([a, b, c, n - a - b - c]);
    rows.push([...rows[0]]);
    const reference = rows.map((row) => {
      const votes = row.flatMap((count, i) => Array(count).fill(i)).reverse();
      let order = "";
      while (votes.length) order += votes.splice(Math.floor((votes.length - 1) / 2), 1)[0];
      return order;
    });
    assert.deepEqual(
      majority(rows),
      reference.map((k) => ({
        grade: Number(k[0]),
        rank: 1 + reference.filter((v) => v < k).length,
        tied: reference.filter((v) => v === k).length > 1,
      })),
    );
  }
});

for (const method of ["points", "mentions"])
  test("Fiches liées • source, classement, sélection et réouverture · " + method, async (t) => {
    const { call, agenda, guest, token, open, poll, plan, vote, second, data, persist } = await fixture(
      t,
      method,
    );
    await call(poll, open);
    const id = (await call(guest)).poll.id;
    await call(guest + "/ballot", {
      token,
      id,
      ...(method === "points" ? { points: [0, 1, 1] } : { grades: [2, 0, 1] }),
    });
    const sheet = { ...activity("sheet"), source: vote.id, groups: 2 };
    const themes = { ...activity("sheet"), source: second.id };
    const path = agenda + "/sheet/" + sheet.id;
    const updated = await call(
      agenda,
      { revision: 3, plan: { ...plan, items: [...plan.items, sheet, themes] } },
      200,
      "PUT",
    );
    assert.deepEqual((await call(path)).sets, []);
    assert.equal((await call(agenda + "/sheet/" + themes.id)).sets[0].items.length, 3);
    await call(poll, { action: "reveal", id });
    const [set] = (await call(path)).sets;
    assert.equal(set.items[0].name, "Désigner un gardien du temps");
    assert.equal(set.items[1].rank, method === "points" ? 1 : 2);
    assert.deepEqual(set.items[0].pops, ["Source privée 2"]);
    const group = { title: "Nos réunions", keys: [set.items[0].key] };
    const cmd = {
      revision: updated.revision,
      open: true,
      assignment: {
        set: id,
        groups: [group, { title: "Animation", keys: [...group.keys, set.items[2].key] }],
      },
    };
    await call(
      path,
      { ...cmd, assignment: { set: id, groups: [group, { title: "Autre", keys: ["absent"] }] } },
      409,
    );
    await call(path, cmd);
    const phone = await call(guest);
    assert.deepEqual(phone.sheet.subjects, ["Nos réunions", "Animation"]);
    assert(!JSON.stringify(phone).includes("Source privée"));
    const join = async (run, group) => call(guest + "/sheet", { run, group, token, action: "join" });
    const one = await join(phone.sheet.run, 0);
    assert.equal(one.topics.length, 1);
    assert.equal(one.topics[0].result, undefined);
    assert.deepEqual(one.topics[0].ideas, ["Désigner un gardien du temps"]);
    assert.equal((await join(phone.sheet.run, 1)).topics.length, 2);
    await call(path, { open: false, revision: cmd.revision + 1 });
    data.themes = {};
    data.status = "closed";
    data.inactive = true;
    await persist();
    await call(path, { open: true, revision: cmd.revision + 2 });
    assert.deepEqual((await join((await call(guest)).sheet.run, 0)).topics, one.topics);
  });

test("Diffusion • reprendre un vote après une collecte, puis lancer un nouveau tour sans clôture", async (t) => {
  const { call, poll, agenda, guest, token, open, id } = await fixture(t);
  await call(poll, open);
  const first = (await call(guest)).poll.id;
  const ballot = { id: first, token, points: [1, 0, 1] };
  await call(guest + "/ballot", ballot);
  await call(agenda + "/open", { revision: 3, activity: id });
  assert.equal((await call(guest)).poll, undefined);
  await call(guest + "/ballot", ballot, 409);
  await call(poll, { action: "resume", revision: 4, id: first, replace: id });
  assert.equal((await call(guest)).poll.id, first);
  assert.equal((await call(guest + "/ballot", ballot)).recorded, true);
  assert.equal((await call(poll)).rounds[0].count, 1);
  await call(poll, { ...open, revision: 5, replace: undefined });
  assert.notEqual((await call(guest)).poll.id, first);
  assert.deepEqual((await call(poll)).rounds.map(r => r.count), [1, 0]);
  await call(guest + "/ballot", ballot, 409);
});
