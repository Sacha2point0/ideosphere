import type { Theme } from "./index";
export type Option = {
  group: number;
  symbol?: number;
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
  if (!scores) return [];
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

// One card per theme. The index always refers to the frozen ballot, never the ranking.
export function pollCards(options: Option[]) {
  const cards = new Map<
    number,
    {
      group: number;
      title: string;
      symbol: number;
      whole?: number;
      items: { text: string; index?: number }[];
    }
  >();
  options.forEach((o, index) => {
    const card = cards.get(o.group) ?? {
      group: o.group,
      title: o.parent ?? o.title,
      symbol: o.symbol ?? (o.group - 1) % 11,
      items: [],
    };
    if (o.idea === undefined) {
      card.whole = index;
      card.items = o.bullets.map((text) => ({ text }));
    } else card.items.push({ text: o.title, index });
    cards.set(o.group, card);
  });
  return [...cards.values()];
}
export type PollCard = ReturnType<typeof pollCards>[number];
