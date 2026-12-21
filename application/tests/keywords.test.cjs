const { test } = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { once } = require("node:events");
const { EventEmitter } = require("node:events");
const { mkdtemp, rm } = require("node:fs/promises");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { makeApp } = require("../dist/apps/api/main");
const { AIRouter } = require("../dist/packages/ai");
const { Store } = require("../dist/apps/api/store");
const { guestPath } = require("../dist/apps/api/live");
const { localCollect, collectTasks, manual, profileSchema } = require("../dist/packages/contracts");
const { labels, waitFor, published } = require("./keywords-fixture.cjs");

test("Les quatre tâches obligatoires de Collect démarrent sur deux modèles locaux indépendants", () => {
  const ai = localCollect();
  assert(ai.localOnly);
  assert.deepEqual(
    Object.keys(ai.routes)
      .filter((k) => ai.routes[k])
      .sort(),
    [...collectTasks].sort(),
  );
  assert.equal(ai.routes.embed_pops.model, "qwen3-embedding:0.6b");
  for (const task of ["suggest_keyword", "summarize_group", "choose_illustration"]) {
    assert.deepEqual(ai.routes[task], { provider: "ollama", model: "qwen3.5:4b-mlx" });
  }
  ai.routes.choose_illustration.model = "autre";
  assert.equal(ai.routes.summarize_group.model, "qwen3.5:4b-mlx");
  assert(!("suggest_groups" in ai.routes));
});

test(
  "Réception durable et extraction des mots-clés sur les deux écrans",
  { timeout: 30000 },
  async (t) => {
    delete process.env.DATABASE_URL;
    const root = await mkdtemp(join(tmpdir(), "ideosphere-ia-"));
    process.env.NODE_ENV = "test";
    process.env.PGLITE_DIR = root;
    let app, base, ai, store;
    const start = async () => {
      app = await makeApp();
      ai = app.get(AIRouter);
      ai.run = async (_, task, input) => {
        assert.equal(task, "suggest_keyword");
        return labels(input, "Reprise");
      };
      store = app.get(Store);
      await app.listen(0, "127.0.0.1");
      base = await app.getUrl();
    };
    t.after(async () => {
      if (app) await app.close();
      await rm(root, { force: true, recursive: true });
    });
    await start();
    async function call(path, body, expected = body ? 201 : 200) {
      const res = await fetch(
        base + "/api/" + path,
        body
          ? {
              method: "POST",
              headers: { origin: base, "content-type": "application/json" },
              body: JSON.stringify(body),
            }
          : {},
      );
      assert.equal(res.status, expected, path);
      return res.json();
    }
    const [profile] = await store.list();
    const { id } = await call("workshops", {
      profileId: profile.id,
      title: "Atelier confidentiel",
      question: "Question privée",
      open: true,
      minutes: 0,
    });
    const path = "workshops/" + id,
      get = () => call(path),
      code = (await get()).code;
    const guest = "participate/" + code;
    const { token } = await call(guest + "/identity", { alias: "Camille" });
    const requestId = () => randomUUID().replaceAll("-", "");
    const write = (text) => ({ type: "write", text, requestId: requestId() });
    const enqueue = (body) => call(path + "/commands", body);
    const request = (ids, p = profile, confirmRemote = false) => ({
      ids,
      profileRevision: p.revision,
      confirmRemote,
    });
    const keyPath = path + "/keywords";
    await t.test(
      "Le serveur refuse les libellés fournis à la création et les anciennes suggestions",
      async () => {
        await call(path + "/commands", { ...write("Phrase"), keyword: "Contournement" }, 400);
        await call(
          guest + "/ideas",
          { token, requestId: requestId(), text: "Phrase", keyword: "Mot" },
          400,
        );
        await call(path + "/group-suggestions", {}, 404);
        assert(!guestPath("POST", "/api/" + keyPath, code));
        assert(!("keywords" in (await call(guest))));
        assert.equal((await get()).pops.length, 0);
      },
    );
    await t.test(
      "Les envois sont confirmés avant le calcul sans bloquer la collecte ou dupliquer un pop",
      async () => {
        const signal = new EventEmitter();
        const started = once(signal, "start");
        const finish = once(signal, "finish");
        const calls = [];
        ai.run = async (_, task, input, profileId) => {
          calls.push({ task, input, profileId });
          signal.emit("start");
          await finish;
          return labels(input, "Mobilité");
        };
        const phone = { token, requestId: requestId(), text: "  Davantage de garages à vélo.  " };
        const first = await call(guest + "/ideas", phone);
        await started;
        assert((await call(guest + "/ideas", phone)).duplicate);
        const more = await enqueue(write("Un abri pour les vélos."));
        await call(guest + "/ideas", { ...phone, text: "Autre texte" }, 409);
        const waiting = await get();
        assert.equal(waiting.keywords.waiting, 2);
        assert.equal(waiting.pops.length, 0);
        assert.equal((await call("workshops"))[0].count, 2);
        assert.equal(calls.length, 1);
        const { task, input, profileId } = calls[0];
        assert.equal(task, "suggest_keyword");
        assert.equal(profileId, profile.id);
        assert.deepEqual(JSON.parse(input.text), { p1: phone.text });
        assert(!input.text.includes("Camille"));
        assert(!input.text.includes(first.id));
        signal.emit("finish");
        const ready = await published(get, 2);
        assert.deepEqual(
          ready.pops.map((p) => p.id),
          [first.id, more.id],
        );
        assert.deepEqual(
          ready.pops.map((p) => p.keyword),
          ["Mobilité", "Mobilité"],
        );
        assert.equal(ready.pops[0].author, "Camille");
        assert.equal(ready.pops[0].source, phone.text);
        assert.equal(ready.pops[1].author, "Facilitateur");
        assert.equal(calls.length, 2);
        assert.equal((await call(guest + "/ideas", phone)).id, first.id);
      },
    );
    await t.test(
      "Un modèle indisponible ne crée pas de mot de secours et la reprise conserve le texte",
      async () => {
        ai.run = async () => {
          throw Error("Hors ligne");
        };
        const { id } = await enqueue(write("Réduire le bruit des appels."));
        const failed = await waitFor(get, (s) => s.keywords.retry.length === 1);
        assert.equal(failed.pops.length, 2);
        assert.deepEqual(failed.keywords.retry, [id]);
        ai.run = async () => JSON.stringify({ p1: "une longue phrase invalide" });
        await call(keyPath, request([id]), 502);
        assert.equal((await get()).pops.length, 2);
        ai.run = async () => JSON.stringify({ p1: "Acoustique" });
        await call(keyPath, request([id]));
        const state = await published(get, 3);
        assert.equal(state.pops[2].id, id);
        assert.equal(state.pops[2].keyword, "Acoustique");
        assert.deepEqual(state.keywords.retry, []);
      },
    );
    await t.test(
      "Une API externe pour les mots-clés attend la confirmation du facilitateur pour les seuls IDs choisis",
      async () => {
        const { id, name, theme, revision } = profile;
        const options = localCollect();
        options.localOnly = false;
        options.routes.suggest_keyword = { provider: "openai", model: "simulated" };
        const remote = await store.save(id, revision, { name, theme, ai: options });
        const calls = [];
        ai.run = async (_, task, input) => {
          calls.push(JSON.parse(input.text));
          return labels(input, "Accueil");
        };
        const first = await enqueue(write("Recevoir les clients."));
        const other = await enqueue(write("Former les équipes."));
        await waitFor(get, (s) => s.keywords.confirmation.length === 2);
        assert.equal(calls.length, 0);
        await call(keyPath, request([first.id], remote), 400);
        await waitFor(get, (s) => s.keywords.waiting === 0);
        assert.equal(calls.length, 0);
        await call(keyPath, request([first.id], remote, true));
        assert.deepEqual(calls, [{ p1: "Recevoir les clients." }]);
        assert.deepEqual((await get()).keywords.confirmation, [other.id]);
        const local = await store.save(id, remote.revision, { name, theme, ai: localCollect() });
        await call(keyPath, request([other.id], local));
        await published(get, 5);
      },
    );
    await t.test(
      "La file d’attente survit à un redémarrage et la reprise ne duplique pas l’idée",
      async () => {
        const pending = write("Rendre la salle accessible.");
        const first = await enqueue(pending);
        await app.close();
        app = undefined;
        await start();
        const state = await published(get, 6);
        assert.equal(state.pops[5].keyword, "Reprise");
        assert.equal((await enqueue(pending)).id, first.id);
        assert.equal((await get()).pops.length, 6);
      },
    );
    await t.test(
      "Un ancien profil perd la suggestion de groupes sans réutiliser son éventuel fournisseur externe",
      async () => {
        const old = manual();
        delete old.routes.choose_illustration;
        old.routes.suggest_groups = { provider: "anthropic", model: "private" };
        old.localOnly = false;
        old.routes.summarize_group = { provider: "ollama", model: "test" };
        await store.query("UPDATE profiles SET settings=$1 WHERE id=$2", [
          JSON.stringify({ name: "Ancien", theme: profile.theme, ai: old }),
          profile.id,
        ]);
        const { ai, name, theme } = await store.get(profile.id);
        assert(!("suggest_groups" in ai.routes));
        assert.equal(ai.routes.summarize_group.model, "test");
        assert.equal(ai.routes.choose_illustration.provider, "ollama");
        assert.equal(profileSchema.safeParse({ name, theme, ai }).success, true);
      },
    );
  },
);
