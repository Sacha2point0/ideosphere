// Run from application/ on a provisioned Mac with Qwen. No external
// connections. Only the router's DNS answers and the phone are simulated.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { join } = require("node:path");
const { tmpdir, homedir } = require("node:os");
const { once } = require("node:events");
const { randomUUID, X509Certificate } = require("node:crypto");
const { Resolver } = require("node:dns/promises");
const https = require("node:https");
const net = require("node:net");
const { io } = require("socket.io-client");
const { makeApp } = require("../dist/apps/api/main");
const { LiveHub } = require("../dist/apps/api/live");
const { Store } = require("../dist/apps/api/store");
const { restoreSnapshot } = require("../dist/apps/api/snapshots");
const { localIdentity } = require("../dist/apps/api/local-tls");
const { publicIdentity } = require("../dist/apps/api/public-lan");

(async () => {
  const dir = await fs.mkdtemp(join(tmpdir(), "ideosphere-hors-ligne-"));
  const addr = "127.0.0.1";
  const main = join(homedir(), "Library", "Application Support", "Ideosphere");
  const tmp = net.createServer().listen(0, addr);
  await once(tmp, "listening");
  const port = tmp.address().port;
  await new Promise((r) => tmp.close(r));
  for (const k of ["DATABASE_URL", "PARTICIPANT_HOST", "CONTAINER", "IDEOSPHERE_PRESET"])
    delete process.env[k];
  Object.assign(process.env, {
    PGLITE_DIR: "memory://",
    IDEOSPHERE_HOME: dir,
    NODE_ENV: "test",
    OLLAMA_BASE_URL: "http://127.0.0.1:11434/v1",
    PARTICIPANT_PORT: String(port),
  });
  const originalFetch = global.fetch;
  global.fetch = (url, ...args) => {
    assert.equal(new URL(url).hostname, addr);
    return originalFetch(url, ...args);
  };
  await fs.symlink(join(main, "HTTPS"), join(dir, "HTTPS"));
  const cert = await publicIdentity(dir);
  assert(cert, "Le certificat public doit être configuré.");
  let correct = false;
  Resolver.prototype.resolve4 = async (name) => {
    assert.equal(name, cert.host);
    return [correct ? addr : "192.168.9.15"];
  };
  Resolver.prototype.resolve6 = async () => [];
  const lookup = (name, o, cb) => {
    assert.equal(name, cert.host);
    cb(null, ...(o.all ? [[{ address: addr, family: 4 }]] : [addr, 4]));
  };
  const local = await localIdentity(dir, addr);
  const ca = new X509Certificate(local.root).toString();
  const app = await makeApp({ key: local.key, cert: local.cert });
  app.get(LiveHub).address = () => addr;
  await app.listen(0, addr);
  const base = await app.getUrl();
  const call = async (origin, path, body, status = body ? 201 : 200) => {
    assert(origin === base || origin === "https://" + cert.host + ":" + port);
    const text = await new Promise((resolve, reject) => {
      const req = https.request(
        origin + path,
        {
          method: body ? "POST" : "GET",
          ...(origin === base ? { ca } : { lookup }),
          agent: false,
          rejectUnauthorized: true,
          headers: { Origin: origin, "Content-Type": "application/json" },
        },
        (r) => {
          let s = "";
          r.setEncoding("utf8");
          r.on("data", (v) => (s += v));
          r.on("end", () => {
            if (r.statusCode === status) resolve(s);
            else reject(Error("HTTP " + r.statusCode + " " + s.slice(0, 140)));
          });
        },
      );
      req.on("error", reject);
      req.setTimeout(75000, () => req.destroy(Error("Délai dépassé")));
      req.end(body ? JSON.stringify(body) : undefined);
    });
    return text && text.startsWith("<") ? text : text ? JSON.parse(text) : null;
  };
  const host = (path, ...args) => call(base, "/api/" + path, ...args);
  let socket;
  try {
    const { models, charters } = await host("settings");
    assert(models.ai.localOnly);
    for (let n = 0; n < 100; n++) {
      const h = await host("local/status");
      if (!h.pending) {
        assert(
          !h.failed && h.checks.length === 2 && h.checks.every((c) => c.state === "ready"),
          JSON.stringify(h),
        );
        break;
      }
      if (n === 99) throw Error("Chargement IA trop long");
      await new Promise((r) => setTimeout(r, 500));
    }
    console.log("HTTPS du Mac, modèles Qwen et sauvegarde initiale OK");
    const { id } = await host("workshops", {
      open: true,
      charterId: charters[0].id,
      title: "Test hors ligne",
      question: "Comment faciliter les déplacements ?",
      context: "Essai fictif",
      minutes: 0,
    });
    const route = "workshops/" + id;
    await host(route + "/share", { enabled: true }, 400);
    correct = true;
    const url = new URL((await host(route + "/share", { enabled: true })).url);
    assert.equal(url.protocol, "https:");
    const code = url.searchParams.get("participer");
    assert.notEqual(code, (await host(route)).code);
    const path = "/api/participate/" + code;
    const guest = (suffix, ...args) => call(url.origin, path + suffix, ...args);
    assert((await call(url.origin, url.pathname + url.search)).includes("/assets/"));
    for (const name of ["settings", "models", "local/status", "workshops", "local/backup"])
      await call(url.origin, "/api/" + name, undefined, 403);
    const pub = await guest("");
    assert(!pub.pops && !pub.context);
    socket = io(url.origin, {
      transports: ["websocket"],
      reconnection: false,
      auth: { room: "join:" + code },
      extraHeaders: { Origin: url.origin },
      agent: new https.Agent({ lookup }),
      rejectUnauthorized: true,
      autoConnect: false,
    });
    const wait = new Promise((ok, fail) => {
      const timeout = setTimeout(() => fail(Error("WSS indisponible")), 7000);
      socket.once("refresh", () => {
        clearTimeout(timeout);
        ok();
      });
      socket.once("connect_error", (e) => fail(e.description?.error ?? e));
    });
    socket.connect();
    await wait;
    console.log("DNS erroné bloqué, HTTPS public et WSS validés, console inaccessible au téléphone");
    const { token } = await guest("/identity", { alias: "Camille" });
    const ideas = [
      "Installer un abri pour les vélos près de l’entrée.",
      "Mettre des arceaux à vélo dans la cour.",
      "Prévoir davantage de navettes le soir.",
    ].map((text) => ({ text, requestId: randomUUID().replaceAll("-", ""), token }));
    for (const i of ideas) await guest("/ideas", i);
    assert((await guest("/ideas", ideas[0])).duplicate);
    let s;
    for (let i = 0; i < 80; i++) {
      s = await host(route);
      if (s.pops.length === 3) break;
      await new Promise((r) => setTimeout(r, 350));
    }
    assert.equal(s.pops.length, 3);
    assert(s.pops.every((p) => p.author === "Camille" && p.keyword));
    await host(route + "/proximity", {
      revision: s.revision,
      modelRevision: models.revision,
      confirmRemote: false,
    });
    const selected = s.pops.filter((p) => p.text.includes("vélo"));
    await host(route + "/commands", {
      type: "structure",
      action: { kind: "group", ids: selected.map((p) => p.id) },
      version: s.board.version,
    });
    const common = {
      group: 1,
      contextRevision: s.contextRevision,
      modelRevision: models.revision,
      confirmRemote: false,
    };
    const theme = await host(route + "/themes", {
      ...common,
      version: 0,
      members: Object.fromEntries(selected.map((p) => [p.id, p.version])),
      title: s.title,
      question: s.question,
      method: "model",
    });
    assert.equal(theme.sources.length, 2);
    assert(theme.illustrationModel);
    const draft = await host(route + "/rewrite", {
      ...common,
      version: 1,
      field: "title",
      action: "rewrite",
      text: theme.title,
    });
    assert(draft.text && draft.references.length);
    console.log("3 pops sans doublon, proximités, groupe, thème, illustration et assistant OK");
    socket.disconnect();
    await host(route + "/share", { enabled: false });
    const next = await host(route + "/share", { enabled: true });
    assert.notEqual(next.url, url.href);
    await guest("", undefined, 403);
    await host(route + "/share", { enabled: false });
    const result = await host("local/backup", {});
    assert(!result.failed);
    const dirCopies = join(dir, "Sauvegardes");
    const last = (await fs.readdir(dirCopies)).sort().at(-1);
    const target = join(dir, "reprise");
    assert.equal(await restoreSnapshot(join(dirCopies, last), target), 1);
    const restored = await Store.connect({ PGLITE_DIR: target });
    try {
      const [{ data }] = await restored.query("SELECT data FROM collect_sessions");
      assert.equal(data.pops.length, 3);
      assert.equal(data.pops[0].author, "Camille");
      assert.equal(data.themes[1][0].title, theme.title);
      assert.equal(data.board.groups[0].ids.length, 2);
      assert.equal((await restored.query("SELECT id FROM collect_participants")).length, 1);
      console.log("Ancien QR code refusé. Restauration du groupe, du thème et des sources OK.");
    } finally {
      await restored.onApplicationShutdown();
    }
  } finally {
    socket?.disconnect();
    await app.close();
    await fs.rm(dir, { recursive: true, force: true });
  }
})().catch((err) => {
  console.error(err.message, err.stack?.split("\n")[1]);
  process.exitCode = 1;
});
