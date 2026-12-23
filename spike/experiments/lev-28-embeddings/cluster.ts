// Grouping by similarity, with no library. "Similarity" is cosine similarity: 1 = same direction
// (same meaning), 0 = unrelated. Input: a table where sim[i][j] is the similarity of texts i and j.

// Average linkage: every text starts alone. Join the two groups whose members are, ON AVERAGE, the
// most similar; repeat until no two groups reach the threshold. A text cannot enter a big group just
// because it resembles one member, which is what stops chaining. This is the method we use.
export function averageLinkage(sim: number[][], threshold: number): number[][] {
  const groups: (number[] | null)[] = sim.map((_, i) => [i]);
  const s = sim.map((row) => [...row]); // s[a][b] = average similarity between groups a and b
  for (;;) {
    let best = { a: -1, b: -1, sim: threshold };
    for (let a = 0; a < s.length; a++) {
      if (!groups[a]) continue;
      for (let b = a + 1; b < s.length; b++) {
        if (groups[b] && s[a][b] >= best.sim) best = { a, b, sim: s[a][b] };
      }
    }
    if (best.a < 0) break;
    const { a, b } = best;
    const [sizeA, sizeB] = [groups[a]!.length, groups[b]!.length];
    // The joined group's similarity to every other group k is the weighted average of both.
    for (let k = 0; k < s.length; k++) {
      s[a][k] = s[k][a] = (sizeA * s[a][k] + sizeB * s[b][k]) / (sizeA + sizeB);
    }
    groups[a] = [...groups[a]!, ...groups[b]!];
    groups[b] = null;
  }
  return groups.filter((g): g is number[] => g !== null);
}

// The naive version, kept only to show the problem: link every pair above the threshold and take
// whatever is connected. A~B and B~C puts A and C together even when they have nothing in common.
export function singleLinkage(sim: number[][], threshold: number): number[][] {
  const seen = new Set<number>();
  const groups: number[][] = [];
  for (let start = 0; start < sim.length; start++) {
    if (seen.has(start)) continue;
    seen.add(start);
    const group = [start];
    for (let at = 0; at < group.length; at++) {
      sim[group[at]].forEach((v, j) => {
        if (v >= threshold && !seen.has(j)) {
          seen.add(j);
          group.push(j);
        }
      });
    }
    groups.push(group);
  }
  return groups;
}

export function cosine(a: number[], b: number[]): number {
  let [dot, na, nb] = [0, 0, 0];
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] ** 2;
    nb += b[i] ** 2;
  }
  return dot / Math.sqrt(na * nb);
}

// Average similarity over all pairs of a group: how tight it is.
export function cohesion(sim: number[][], group: number[]): number {
  const pairs = group.flatMap((i, at) => group.slice(at + 1).map((j) => sim[i][j]));
  return pairs.length ? pairs.reduce((x, y) => x + y, 0) / pairs.length : 1;
}
