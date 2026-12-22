import { mkdir, readFile, writeFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";
import { createServer } from "node:net";
import { once } from "node:events";
import { AIRouter } from "../../packages/ai";
import { localKeys } from "./local-keys";
import { macKeys } from "./mac-keys";
import { makeApp } from "./main";
import { localIdentity } from "./local-tls";
import { stopOwnOllama } from "./ollama-local";

// The desktop package uses its own data directory. It never uses the VPS
// preset, the developer's dotenv, a remote database or a public listener.
async function launch() {
  process.umask(0o077);
  const home = join(homedir(), "Library", "Application Support", "Ideosphere");
  const address = "127.0.0.1",
    port = 4317;
  for (const key of [
    "PARTICIPANT_HOST",
    "DATABASE_URL",
    "CONTAINER",
    "IDEOSPHERE_PRESET",
    "NODE_ENV",
    "PARTICIPANT_PORT",
  ])
    delete process.env[key];
  process.env.IDEOSPHERE_HOME = home;
  process.env.IDEOSPHERE_PRESET = "mac";
  process.env.PGLITE_DIR = join(home, "Ateliers");
  process.env.OLLAMA_BASE_URL = "http://127.0.0.1:11434/v1";
  await mkdir(home, { mode: 0o700, recursive: true });
  // Reserve the console port before touching PGlite. Two launchers must never
  // attach to the same data directory, even if they start simultaneously.
  const reserve = createServer((s) => s.destroy());
  reserve.listen(port, address);
  await once(reserve, "listening");
  const lock = join(home, "application.pid");
  const existing = await readFile(lock, "utf8").catch(() => "");
  if (existing) {
    const pid = Number(existing);
    if (!Number.isSafeInteger(pid) || pid <= 1) throw Error("locked");
    try {
      process.kill(pid, 0);
      throw Error("locked");
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ESRCH") throw e;
    }
    await rm(lock);
  }
  await writeFile(lock, String(process.pid), { mode: 0o600, flag: "wx" });
  const { key, cert } = await localIdentity(home, address);
  const app = await makeApp({ key, cert });
  await app.get(AIRouter).attachKeyStore(localKeys(home), macKeys());
  await new Promise<void>((ok) => reserve.close(() => ok()));
  await app.listen(port, address);
  let stopping = false;
  const parent = process.ppid;
  const close = async () => {
    if (stopping) return;
    stopping = true;
    try {
      await app.close();
      await rm(lock, { force: true });
    } finally {
      stopOwnOllama();
      process.exit(0);
    }
  };
  process.on("SIGTERM", () => void close());
  process.on("SIGINT", () => void close());
  process.on("SIGHUP", () => void close());
  setInterval(() => {
    if (parent !== process.ppid) void close();
  }, 2000).unref();
  if (process.env.IDEOSPHERE_KEYCHAIN === "1") console.error("IDEOSPHERE_READY");
  else console.log("IDEOSPHERE_READY");
}
launch().catch((err) => {
  stopOwnOllama();
  console.error(
    err?.code === "EADDRINUSE" || err?.message === "locked"
      ? "IDEOSPHERE_BUSY"
      : "IDEOSPHERE_START_FAILED",
  );
  process.exit(1);
});
