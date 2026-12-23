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
  scale?: string[];
  minutes: number;
  options: Option[];
  state: "open" | "closed" | "revealed";
  until: number | null;
};
export type Round = Poll & { count: number; scores?: number[]; distributions?: number[][] };
export type Candidate = Option & { availability?: "archived" | "outdated" };
export type Voting = {
  channel: string;
  revision: number;
  now: number;
  theme: Theme;
  planRevision: number;
  options: Candidate[];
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

// Only restore an entire matching selection. A newer edit may have reordered the ideas.
export function previousSelection(options: Candidate[], round: Round) {
  const selected = new Set<number>();
  const ideas: Record<string, number[]> = {};
  for (const item of round.options) {
    const theme = options.find((o) => o.group === item.group && o.version === item.version);
    if (!theme || theme.title !== (item.parent ?? item.title)) return;
    if (item.idea !== undefined) {
      if (theme.bullets[item.idea] !== item.title) return;
      (ideas[item.group + "-" + item.version] ??= []).push(item.idea);
    } else if (JSON.stringify(theme.bullets) !== JSON.stringify(item.bullets)) return;
    selected.add(item.group);
  }
  return { ideas, excluded: options.filter((o) => !selected.has(o.group)).map((o) => o.group) };
}
