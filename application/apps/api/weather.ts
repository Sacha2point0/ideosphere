import { ConflictException, ForbiddenException } from "@nestjs/common";
import { z } from "zod";
import { regions, skies, type Forecast } from "../../packages/contracts/weather";
import type { SessionData } from "./collect-domain";
import type { Store } from "./store";

export type WeatherRun = {
  activity: string;
  run: string;
  open: boolean;
  until: number | null;
  answers: Record<string, Forecast & { name: string }>;
};
export const weatherFor = (data: SessionData, id = data.agenda?.active) =>
  data.weatherRuns?.find((w) => w.activity === id);
export const weatherAnswer = z.strictObject({
  token: z.string().length(48),
  run: z.uuid(),
  choice: z.strictObject({ sky: z.enum(skies), region: z.enum(regions) }).optional(),
});
export async function recordWeather(store: Store, code: string, input: z.infer<typeof weatherAnswer>) {
  return store.transaction(async (q) => {
    const [row] = await q<{ id: string; data: SessionData; actor: string; alias: string }>(
      "SELECT s.id,s.data,p.id AS actor,p.alias FROM collect_sessions s JOIN collect_participants p ON p.session_id=s.id WHERE s.code=$1 AND p.token=$2 FOR UPDATE OF s",
      [code, input.token],
    );
    if (!row) throw new ForbiddenException("Identifiez-vous à nouveau pour cet atelier.");
    const game = weatherFor(row.data);
    if (!game?.open || game.run !== input.run) throw new ConflictException("Cette météo n’est plus diffusée.");
    if (input.choice) {
      game.answers[row.actor] = { ...input.choice, name: row.alias };
      await q("UPDATE collect_sessions SET data=$2,revision=revision+1 WHERE id=$1", [
        row.id,
        JSON.stringify(row.data),
      ]);
    }
    const answer = game.answers[row.actor];
    return {
      changed: input.choice ? row.id : undefined,
      choice: answer ? { sky: answer.sky, region: answer.region } : null,
    };
  });
}
