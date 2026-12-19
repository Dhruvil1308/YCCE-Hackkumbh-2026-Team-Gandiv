// Conserved, low-escape sites: where to aim a durable vaccine or drug.
//
// This is the escape model run backwards. A good target is a position where
// the virus has no good move: every substitution is either poorly tolerated,
// chemically pointless, or invisible to antibodies anyway. Formally a site
// qualifies when
//
//   constraint     every substitution is penalised by the language model
//   escapability   even the site's BEST escape option scores low
//   accessibility  an antibody or drug can physically reach it
//   stability      the position was not already drifting before the cutoff
//
// Accessibility matters as much as conservation. The most conserved residues
// in spike are buried in the trimer core, where nothing can bind them, so
// ranking by conservation alone produces a list of undruggable sites.

import type { Bundle } from "./escape.ts";
import { scoreSubstitution, medianRsa } from "./escape.ts";
import { AA } from "./aminoacids.ts";

export type ConservedSite = {
  site: number;
  residue: string;
  /** Mean ESM2 log-likelihood ratio over all 19 substitutions; lower = tighter. */
  constraint: number;
  /** Best escape score the virus could achieve here. Lower is a better target. */
  escapability: number;
  /** The substitution that achieves it. */
  bestEscape: string;
  accessibility: number;
  /** Pre-cutoff substitution entropy at this position. */
  drift: number;
  /** Combined target quality, higher is better. */
  score: number;
  /** Distance to ACE2 in the 6M0J complex, where resolved. */
  ace2Distance: number | null;
  /** Named structural region, for the report. */
  region: string;
};

// Spike domain boundaries, used only to label a result for a human reader.
// Nothing in the ranking depends on these.
export const REGIONS: { from: number; to: number; name: string }[] = [
  { from: 1, to: 13, name: "signal peptide" },
  { from: 14, to: 305, name: "N-terminal domain" },
  { from: 306, to: 330, name: "NTD-RBD linker" },
  { from: 331, to: 531, name: "receptor-binding domain" },
  { from: 532, to: 685, name: "SD1/SD2, furin site" },
  { from: 686, to: 815, name: "S2 N-terminal" },
  { from: 816, to: 834, name: "fusion peptide" },
  { from: 835, to: 1035, name: "heptad repeat 1" },
  { from: 1036, to: 1140, name: "central helix / CD" },
  { from: 1141, to: 1197, name: "stem helix / HR2" },
  { from: 1198, to: 1273, name: "TM and cytoplasmic tail" },
];

export function regionOf(site: number): string {
  for (const r of REGIONS) if (site >= r.from && site <= r.to) return r.name;
  return "unassigned";
}

function stats(xs: number[]): { mean: number; sd: number } {
  const mean = xs.reduce((a, b) => a + b, 0) / (xs.length || 1);
  const v = xs.reduce((a, b) => a + (b - mean) ** 2, 0) / (xs.length || 1);
  return { mean, sd: Math.sqrt(v) || 1 };
}

/**
 * Rank every position in spike as a durable target.
 *
 * `ectodomainOnly` keeps the search to residues an antibody could meet: the
 * signal peptide and the membrane-anchored tail are not antibody targets, and
 * including them fills the top of the list with sites nothing can bind.
 */
export function conservedSites(
  b: Bundle,
  opts: { ectodomainOnly?: boolean } = {},
): ConservedSite[] {
  const { ectodomainOnly = true } = opts;
  const ref = b.reference.sequence;
  const medRsa = medianRsa(b);
  const rows: Omit<ConservedSite, "score">[] = [];

  for (let site = 1; site <= b.reference.length; site++) {
    const wt = ref[site - 1];
    if (!AA.includes(wt)) continue;
    if (ectodomainOnly && (site < 14 || site > 1197)) continue;

    let llrSum = 0;
    let best = -Infinity;
    let bestAa = wt;
    for (const aa of AA) {
      if (aa === wt) continue;
      const s = scoreSubstitution(b, site, wt, aa, medRsa);
      llrSum += s.features.esm_llr;
      if (s.score > best) {
        best = s.score;
        bestAa = aa;
      }
    }
    const rsaRaw = b.sites.rsa[site - 1];
    rows.push({
      site,
      residue: wt,
      constraint: llrSum / 19,
      escapability: best,
      bestEscape: `${wt}${site}${bestAa}`,
      accessibility: rsaRaw === null || rsaRaw === undefined ? medRsa : rsaRaw,
      drift: b.sites.pre_entropy[site - 1] ?? 0,
      ace2Distance: b.sites.ace2_distance[site - 1] ?? null,
      region: regionOf(site),
    });
  }

  const c = stats(rows.map((r) => r.constraint));
  const e = stats(rows.map((r) => r.escapability));
  const a = stats(rows.map((r) => r.accessibility));
  const d = stats(rows.map((r) => r.drift));

  return rows
    .map((r) => ({
      ...r,
      // Tight constraint, low escapability, reachable, and not already
      // drifting. Equal weights, as in the escape ensemble, so there is no
      // tuning here either.
      score:
        -(r.constraint - c.mean) / c.sd -
        (r.escapability - e.mean) / e.sd +
        (r.accessibility - a.mean) / a.sd -
        (r.drift - d.mean) / d.sd,
    }))
    .sort((x, y) => y.score - x.score);
}

/**
 * Group a ranked site list into contiguous stretches.
 *
 * A vaccine immunogen or a drug pocket needs a patch of surface, not one
 * residue, so adjacent high-scoring positions are worth more together than
 * the same count scattered across the protein.
 */
export function conservedPatches(
  sites: ConservedSite[],
  opts: { top?: number; gap?: number; minLength?: number } = {},
): { from: number; to: number; region: string; mean: number; sites: number[] }[] {
  const { top = 120, gap = 2, minLength = 3 } = opts;
  const chosen = sites.slice(0, top).sort((x, y) => x.site - y.site);
  const byScore = new Map(sites.map((s) => [s.site, s.score]));

  const runs: number[][] = [];
  let run: number[] = [];
  for (const s of chosen) {
    if (!run.length || s.site - run[run.length - 1] <= gap) run.push(s.site);
    else {
      runs.push(run);
      run = [s.site];
    }
  }
  if (run.length) runs.push(run);

  return runs
    .filter((r) => r.length >= minLength)
    .map((r) => ({
      from: r[0],
      to: r[r.length - 1],
      region: regionOf(r[0]),
      mean: r.reduce((a, s) => a + (byScore.get(s) ?? 0), 0) / r.length,
      sites: r,
    }))
    .sort((x, y) => y.mean - x.mean);
}
