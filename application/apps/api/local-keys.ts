import { constants } from "node:fs";
import { mkdir, lstat, open, readdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import type { KeyStore } from "../../packages/ai";
import { remoteProviderSchema } from "../../packages/contracts";

// Desktop only. Separate from database, snapshots, app bundle and web assets.
export function localKeys(home: string): KeyStore {
  const dir = join(home, "Cles-API");
  const ids = remoteProviderSchema.options.filter((id) => id !== "custom");
  return async (op, provider, key) => {
    await mkdir(dir, { recursive: true, mode: 0o700 });
    const owner = process.getuid!();
    const meta = await lstat(dir);
    if (!meta.isDirectory() || meta.uid !== owner || meta.mode & 0o077)
      throw Error("Dossier privé requis");
    if (op === "list") {
      const files = await readdir(dir);
      return ids.filter((id) => files.includes(id + ".key")).join(",");
    }
    if (!provider || provider === "custom" || !ids.includes(provider))
      throw Error("Fournisseur inconnu");
    const path = join(dir, provider + ".key");
    if (op === "forget") {
      await unlink(path).catch((e) => {
        if (e.code !== "ENOENT") throw e;
      });
      return "ok";
    }
    if (op === "read") {
      const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
      try {
        const stat = await file.stat();
        if (
          !stat.isFile() ||
          stat.uid !== owner ||
          stat.nlink !== 1 ||
          stat.mode & 0o077 ||
          stat.size > 2048
        )
          throw Error("Accès refusé");
        const value = await file.readFile("utf8");
        if (!/^[!-~]{1,2048}$/.test(value)) throw Error("Clé invalide");
        return value;
      } finally {
        await file.close();
      }
    }
    if (op !== "save" || !key || !/^[!-~]{1,2048}$/.test(key)) throw Error("Clé invalide");
    const tmp = join(dir, "." + randomUUID());
    const file = await open(tmp, "wx", 0o600);
    try {
      try {
        await file.writeFile(key);
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(tmp, path);
    } catch (e) {
      await unlink(tmp).catch(() => {});
      throw e;
    }
    return "ok";
  };
}
