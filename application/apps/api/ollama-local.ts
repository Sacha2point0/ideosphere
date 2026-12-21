import { spawn, type ChildProcess } from "node:child_process";
import { access } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
let owned: ChildProcess | undefined;
export async function installedModels() {
  try {
    const r = await fetch("http://127.0.0.1:11434/api/tags", {
      redirect: "error",
      signal: AbortSignal.timeout(1600),
    });
    if (r.ok) return ((await r.json()) as { models: { name: string }[] }).models.map((m) => m.name);
  } catch {
    /* Local service stopped or starting */
  }
}
export async function ensureOllama() {
  const installed = await installedModels();
  if (installed || process.env.NODE_ENV === "test") return installed;
  if (!owned) {
    const paths = [
      "/Applications/Ollama.app/Contents/Resources/ollama",
      "/usr/local/bin/ollama",
      "/opt/homebrew/bin/ollama",
    ];
    for (const executable of paths) {
      try {
        await access(executable);
      } catch {
        continue;
      }
      const child = spawn(executable, ["serve"], {
        env: {
          ...process.env,
          OLLAMA_NO_CLOUD: "1",
          OLLAMA_HOST: "127.0.0.1:11434",
        },
        stdio: "ignore",
      });
      owned = child;
      const clear = () => {
        if (owned === child) owned = undefined;
      };
      child.once("error", clear);
      child.once("exit", clear);
      break;
    }
  }
  for (let attempt = 0; attempt < 32; attempt++) {
    await pause(350);
    const tags = await installedModels();
    if (tags) return tags;
    if (!owned) break;
  }
}
export function stopOwnOllama() {
  owned?.kill("SIGTERM");
}
