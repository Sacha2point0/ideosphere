import { createInterface } from "node:readline";
import { fstatSync } from "node:fs";
import type { KeyStore } from "../../packages/ai";

// Only the native launcher connects these two anonymous pipes. Never use a
// console, file, command argument, environment variable or HTTP for this channel.
export function macKeys(): KeyStore | undefined {
  if (process.env.IDEOSPHERE_KEYCHAIN !== "1" || !fstatSync(0).isFIFO() || !fstatSync(1).isFIFO())
    return;
  const replies = createInterface({ input: process.stdin });
  let sequence = 0;
  const pending = new Map<number, (result?: string) => void>();
  replies.on("line", (line) => {
    try {
      const { id, result } = JSON.parse(line);
      pending.get(id)?.(typeof result === "string" ? result : undefined);
    } catch {
      /* Never log pipe contents. */
    }
  });
  replies.on("close", () => {
    for (const complete of pending.values()) complete();
  });
  return (operation, provider, key) =>
    new Promise<string>((resolve, reject) => {
      const id = ++sequence;
      const complete = (result?: string) => {
        clearTimeout(timer);
        pending.delete(id);
        if (result === undefined) reject(new Error("Trousseau indisponible"));
        else resolve(result);
      };
      const timer = setTimeout(complete, operation === "list" ? 3500 : 60000);
      pending.set(id, complete);
      process.stdout.write("KEYCHAIN " + JSON.stringify({ id, operation, provider, key }) + "\n");
    });
}
