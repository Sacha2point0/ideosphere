/** A projection plan only. No sources, labels, embeddings or workshop groups. */
export type Proximity = {
  neighbors: Record<string, string[]>;
  areas: string[][];
};
export function vectorProximity(
  ids: string[],
  vectors: number[][],
  cutoff = { minimum: 0.25, mutual: 0.25 },
): Proximity {
  if (vectors.length !== ids.length) throw new Error("Missing vectors");
  const unit = vectors.map((row) => {
    const norm = Math.sqrt(row.reduce((sum, v) => sum + v * v, 0));
    if (!norm || !Number.isFinite(norm) || row.length !== vectors[0]!.length)
      throw new Error("Invalid vector");
    return row.map((v) => v / norm);
  });
  return plan(
    ids,
    (i, j) => {
      const a = unit[i]!,
        b = unit[j]!;
      let dot = 0;
      for (let k = 0; k < a.length; k++) dot += a[k]! * b[k]!;
      return dot;
    },
    cutoff,
  );
}

type Edge = { i: number; j: number; score: number };
// Keep just four suggestions per idea, even for large workshops. Build short
// sequences from the strongest edges, without assigning any editorial category.
function plan(
  ids: string[],
  similarity: (i: number, j: number) => number,
  { minimum, mutual }: { minimum: number; mutual: number },
): Proximity {
  const best = ids.map(() => [] as Edge[]);
  function offer(i: number, j: number, score: number) {
    const row = best[i]!;
    if (row.length === 4 && row[3]!.score >= score) return;
    const at = row.findIndex((e) => e.score < score);
    row.splice(at < 0 ? row.length : at, 0, { i, j, score });
    if (row.length > 4) row.pop();
  }
  for (let i = 0; i < ids.length; i++)
    for (let j = i + 1; j < ids.length; j++) {
      const score = similarity(i, j);
      if (score >= Math.min(minimum, mutual)) {
        offer(i, j, score);
        offer(j, i, score);
      }
    }
  // A pair just below the main threshold is relevant when both ideas
  // independently have the other as their closest neighbour.
  const closest = best.map((edges) => edges[0]?.j);
  for (const [i, edges] of best.entries())
    best[i] = edges.filter((e) => e.score >= minimum || (closest[i] === e.j && closest[e.j] === i));
  const neighbors = Object.fromEntries(best.map((row, i) => [ids[i]!, row.map((e) => ids[e.j]!)]));
  const lines = ids.map((_, i) => [i]);
  const limit = Math.max(3, Math.ceil(Math.sqrt(ids.length) * 1.25));
  for (const { i, j } of best.flat().sort((a, b) => b.score - a.score)) {
    const a = lines[i]!,
      b = lines[j]!;
    if (a === b || a.length + b.length > limit) continue;
    // A single shared word must not chain several unrelated neighborhoods.
    // For two established sequences require evidence from another pair.
    if (
      a.length > 1 &&
      b.length > 1 &&
      !a.some((left) => best[left]!.some((edge) => b.includes(edge.j) && (left !== i || edge.j !== j)))
    )
      continue;
    if (a.indexOf(i) < (a.length - 1) / 2) a.reverse();
    if (b.indexOf(j) > (b.length - 1) / 2) b.reverse();
    a.push(...b);
    for (const k of b) lines[k] = a;
  }
  return { neighbors, areas: [...new Set(lines)].map((line) => line.map((i) => ids[i]!)) };
}
