// Grades run from best to worst. For an even count, choose the less favourable
// middle grade. Removing successive medians visits the sorted votes centre-out.
export function majority(rows: number[][]) {
  const keys = rows.map((row) => {
    const votes = row.flatMap((count, grade) => Array<number>(count).fill(grade));
    const key: number[] = [];
    let right = Math.floor(votes.length / 2);
    let left = right - 1;
    if (votes.length % 2) key.push(votes[right++]!);
    while (left >= 0) key.push(votes[right++]!, votes[left--]!);
    return key;
  });
  function compare(a: number[], b: number[]) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
    return 0;
  }
  return keys.map((key) => ({
    grade: key[0],
    rank: 1 + keys.filter((other) => compare(other, key) < 0).length,
    tied: keys.some((other) => other !== key && compare(other, key) === 0),
  }));
}

export function gradeColor(i: number, size: number) {
  const palette = ["#64edbd", "#b8ec86", "#ffda72", "#ffa06c", "#ff779d"];
  if (size <= 5) return palette[Math.round((4 * i) / (size - 1))]!;
  return "hsl(" + (160 - (180 * i) / (size - 1)) + " 82% 72%)";
}
