/** Word error rate via word-level Levenshtein alignment — the benchmark's accuracy metric (spec "Benchmark harness"). Pure. */
const WORD_PATTERN = /[\p{L}\p{N}']+/gu;

export function tokenizeForWer(text: string): string[] {
  return (text.toLowerCase().match(WORD_PATTERN) ?? [])
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter(Boolean);
}

export interface WerResult {
  wer: number;
  substitutions: number;
  deletions: number;
  insertions: number;
  referenceWords: number;
}

export function wordErrorRate(reference: string, hypothesis: string): WerResult {
  const ref = tokenizeForWer(reference);
  const hyp = tokenizeForWer(hypothesis);
  const rows = ref.length + 1;
  const cols = hyp.length + 1;
  // cost[i][j] = { d, s, del, ins } for ref[0..i) vs hyp[0..j)
  const cost: Array<Array<{ d: number; s: number; del: number; ins: number }>> = [];
  for (let i = 0; i < rows; i += 1) {
    cost.push([]);
    for (let j = 0; j < cols; j += 1) {
      if (i === 0) cost[i]!.push({ d: j, s: 0, del: 0, ins: j });
      else if (j === 0) cost[i]!.push({ d: i, s: 0, del: i, ins: 0 });
      else {
        const same = ref[i - 1] === hyp[j - 1];
        const sub = cost[i - 1]![j - 1]!;
        const del = cost[i - 1]![j]!;
        const ins = cost[i]![j - 1]!;
        const candidates = [
          { d: del.d + 1, s: del.s, del: del.del + 1, ins: del.ins },
          { d: ins.d + 1, s: ins.s, del: ins.del, ins: ins.ins + 1 },
          { d: sub.d + (same ? 0 : 1), s: sub.s + (same ? 0 : 1), del: sub.del, ins: sub.ins },
        ];
        candidates.sort((a, b) => a.d - b.d);
        cost[i]!.push(candidates[0]!);
      }
    }
  }
  const best = cost[ref.length]![hyp.length]!;
  const wer = ref.length === 0 ? (hyp.length === 0 ? 0 : 1) : best.d / ref.length;
  return {
    wer,
    substitutions: best.s,
    deletions: best.del,
    insertions: best.ins,
    referenceWords: ref.length,
  };
}
