// Independent check of the conserved-target ranking against broadly
// neutralising epitopes from the literature.
//
//   npm run conserved
//
// The ranking in lib/engine/conserved.ts never sees these regions: it uses only
// language-model constraint, solvent accessibility, best available escape and
// pre-cutoff drift. If it were arbitrary, a region would sit near the middle
// (median rank about N/2). Writes docs/conserved-check.json.
//
// The five regions were chosen BEFORE the ranking was inspected and all five
// are reported, including the ones where it does badly.

import { writeFileSync } from "node:fs";
import { loadBundle } from "../lib/engine/bundle.ts";
import { conservedSites } from "../lib/engine/conserved.ts";

const REGIONS = [
  { name: "fusion peptide", from: 816, to: 834 },
  { name: "HR1 core", from: 912, to: 988 },
  { name: "stem helix", from: 1146, to: 1159 },
  { name: "RBD class 4 (CR3022-like)", from: 369, to: 386 },
  { name: "S2' cleavage site", from: 811, to: 815 },
];

const logFactorial = (() => {
  const t = [0];
  return (n) => {
    for (let i = t.length; i <= n; i++) t.push(t[i - 1] + Math.log(i));
    return t[n];
  };
})();
const logChoose = (n, k) => logFactorial(n) - logFactorial(k) - logFactorial(n - k);

/** P(X >= k) when drawing `draw` sites from N, `good` of which are in the top tier. */
function hypergeometricUpper(N, good, draw, k) {
  let p = 0;
  for (let x = k; x <= Math.min(draw, good); x++) {
    p += Math.exp(logChoose(good, x) + logChoose(N - good, draw - x) - logChoose(N, draw));
  }
  return Math.min(1, p);
}

const sites = conservedSites(loadBundle());
const N = sites.length;
const rank = new Map(sites.map((s, i) => [s.site, i + 1]));
const top = Math.round(N * 0.1);

const rows = REGIONS.map((r) => {
  const ranks = [];
  for (let i = r.from; i <= r.to; i++) if (rank.has(i)) ranks.push(rank.get(i));
  ranks.sort((a, b) => a - b);
  const inTop = ranks.filter((x) => x <= top).length;
  return {
    ...r,
    sitesRanked: ranks.length,
    medianRank: ranks[Math.floor(ranks.length / 2)],
    inTopTenPercent: inTop,
    // A chance result would put about 10% of a region in the top tenth.
    pValueTopTenth: hypergeometricUpper(N, top, ranks.length, inTop),
  };
});

const out = {
  rankedSites: N,
  chanceMedianRank: Math.round(N / 2),
  topTenthSize: top,
  regions: rows,
  note:
    "Regions were fixed before inspecting the ranking and all are listed. " +
    "A small p-value means more of the region sits in the top tenth than chance predicts.",
};
writeFileSync(new URL("../docs/conserved-check.json", import.meta.url), JSON.stringify(out, null, 2) + "\n");
console.log(`ranked ${N} ectodomain sites; chance median rank ${out.chanceMedianRank}\n`);
console.log("region".padEnd(28) + "median rank".padEnd(13) + "in top 10%".padEnd(12) + "p (vs chance)");
for (const r of rows) {
  console.log(
    r.name.padEnd(28) +
      `${r.medianRank}`.padEnd(13) +
      `${r.inTopTenPercent}/${r.sitesRanked}`.padEnd(12) +
      (r.pValueTopTenth < 0.001 ? "<0.001" : r.pValueTopTenth.toFixed(3)),
  );
}
