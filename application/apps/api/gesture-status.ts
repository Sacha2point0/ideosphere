import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import { z } from "zod";

const status = z.strictObject({
  hands: z.number().int().min(0).max(2),
  mode: z.enum(["active", "standby", "simulation", "blocked", "calibration"]),
  at: z.number().int(),
});

export async function gestureStatus(path = join(homedir(), "Library/Caches/Ideosphere/gestes.json")) {
  try {
    const { hands, mode, at } = status.parse(JSON.parse(await readFile(path, "utf8")));
    const age = Date.now() - at;
    if (age >= 0 && age < 2000) return { mode, hands };
  } catch {
    // The controller runs independently and may not have started yet.
  }
  return { mode: "offline", hands: null };
}
