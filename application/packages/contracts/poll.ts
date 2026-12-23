import type { Theme } from "./index";
export type Option = {
  group: number;
  version: number;
  title: string;
  bullets: string[];
  parent?: string;
  idea?: number;
};
export type Poll = {
  id: string;
  title: string;
  question: string;
  points: number;
  minutes: number;
  options: Option[];
  state: "open" | "closed" | "revealed";
  until: number | null;
};
export type Round = Poll & { count: number; scores?: number[] };
export type Voting = {
  channel: string;
  revision: number;
  now: number;
  theme: Theme;
  planRevision: number;
  options: Option[];
  rounds: Round[];
  openCollection?: string;
  problem: string;
};
export function ranking(round: Round) {
  const scores = round.scores;
  if (!scores || round.state !== "revealed") return [];
  return round.options
    .map((option, i) => {
      const score = scores[i]!;
      return {
        option,
        score,
        rank: 1 + scores.filter((n) => n > score).length,
        tied: scores.filter((n) => n === score).length > 1,
      };
    })
    .sort((a, b) => b.score - a.score);
}
