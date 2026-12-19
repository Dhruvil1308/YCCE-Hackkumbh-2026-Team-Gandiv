// Conserved vulnerability report: the data behind the /targets page.
//
// Everything here is computed from the cached models by conservedSites() and
// conservedPatches(); nothing is typed in, stored per input, or fitted to a
// holdout. The report only reshapes that ranking for display and answers one
// extra question about an uploaded variant: which of the best target sites
// does it already mutate?
//
// Generative AI never touches this file. The optional plain-language briefing
// (app/api/targets/brief) narrates this report and cannot change a rank.

import type { Bundle } from "./escape.ts";
import { REGIONS, conservedPatches, conservedSites, type ConservedSite } from "./conserved.ts";

export type TargetSite = {
  rank: number;
  site: number;
  residue: string;
  region: string;
  score: number;
  /** Mean ESM2 log-likelihood ratio over the 19 substitutions; lower = tighter. */
  constraint: number;
  /** Best escape score the virus could reach here; lower = better target. */
  escapability: number;
  bestEscape: string;
  /** Relative solvent accessibility in the closed prefusion trimer. */
  accessibility: number;
  /** Pre-cutoff substitution entropy; lower = steadier. */
  drift: number;
};

export type TargetPatch = {
  from: number;
  to: number;
  length: number;
  region: string;
  mean: number;
  sites: number[];
};

export type TargetReport = {
  pathogen: "sars2";
  label: string;
  cutoff: string;
  length: number;
  ranked: number;
  topTenth: number;
  sites: TargetSite[];
  patches: TargetPatch[];
  /** Domain bands for the position ruler. Labels only; the ranking ignores them. */
  regions: { name: string; from: number; to: number }[];
  /** Where the best tenth of sites fall, by named region. */
  regionCounts: { name: string; inTopTenth: number; sites: number }[];
  /** Positions of the best tenth, for the ruler. */
  topTenthSites: number[];
  /** Observed min and max of each ingredient over every ranked site, for bar scaling. */
  ranges: { constraint: [number, number]; escapability: [number, number]; accessibility: [number, number]; drift: [number, number] };
  method: { term: string; direction: string; meaning: string }[];
};

export const METHOD = [
  { term: "Constraint", direction: "tighter is better", meaning: "Mean ESM2 log-likelihood ratio over all 19 substitutions: the protein language model finds every change here costly." },
  { term: "Escapability", direction: "lower is better", meaning: "Escape score of the single best substitution available at the site. Low means even the virus's best move is poor." },
  { term: "Accessibility", direction: "higher is better", meaning: "Solvent exposure in the closed prefusion trimer. An antibody or drug can only bind what it can reach." },
  { term: "Drift", direction: "lower is better", meaning: "Substitution entropy at the site before the cutoff date. A site already changing is a poor long-term target." },
] as const;

const r4 = (x: number) => Math.round(x * 10000) / 10000;

export function targetReport(b: Bundle, opts: { top?: number } = {}): TargetReport {
  const { top = 30 } = opts;
  const all: ConservedSite[] = conservedSites(b);
  const topTenth = Math.round(all.length * 0.1);
  const topTenthSites = all.slice(0, topTenth).map((s) => s.site);
  const inTenth = new Set(topTenthSites);

  const sites: TargetSite[] = all.slice(0, top).map((s, i) => ({
    rank: i + 1,
    site: s.site,
    residue: s.residue,
    region: s.region,
    score: r4(s.score),
    constraint: r4(s.constraint),
    escapability: r4(s.escapability),
    bestEscape: s.bestEscape,
    accessibility: r4(s.accessibility),
    drift: r4(s.drift),
  }));

  const patches: TargetPatch[] = conservedPatches(all)
    .slice(0, 8)
    .map((p) => ({ from: p.from, to: p.to, length: p.to - p.from + 1, region: p.region, mean: r4(p.mean), sites: p.sites }));

  const regionCounts = REGIONS.map((r) => {
    const here = all.filter((s) => s.site >= r.from && s.site <= r.to);
    return { name: r.name, inTopTenth: here.filter((s) => inTenth.has(s.site)).length, sites: here.length };
  }).filter((r) => r.sites > 0);

  const span = (f: (x: ConservedSite) => number): [number, number] => [
    r4(Math.min(...all.map(f))),
    r4(Math.max(...all.map(f))),
  ];

  return {
    pathogen: "sars2",
    label: "SARS-CoV-2 spike",
    cutoff: b.model.cutoff,
    length: b.reference.length,
    ranked: all.length,
    topTenth,
    sites,
    patches,
    regions: REGIONS.map((r) => ({ name: r.name, from: r.from, to: r.to })),
    regionCounts,
    topTenthSites,
    ranges: {
      constraint: span((x) => x.constraint),
      escapability: span((x) => x.escapability),
      accessibility: span((x) => x.accessibility),
      drift: span((x) => x.drift),
    },
    method: METHOD.map((m) => ({ ...m })),
  };
}

export type VariantOverlap = {
  substitutions: number;
  onTopTenth: { site: number; label: string; rank: number }[];
  onTopSites: number;
  note: string;
};

/**
 * Which of the best target sites does an uploaded variant already mutate?
 * A site the variant has changed is, in that lineage, not conserved, so a
 * vaccine or drug aimed there needs checking against the variant first.
 */
export function variantOverlap(
  b: Bundle,
  mutations: { site: number; label: string }[],
  topTenthSites?: number[],
): VariantOverlap {
  const ranking = conservedSites(b);
  const cut = Math.round(ranking.length * 0.1);
  const rank = new Map(ranking.map((s, i) => [s.site, i + 1]));
  const tenth = new Set((topTenthSites ?? ranking.slice(0, cut).map((s) => s.site)));
  const hits = mutations
    .filter((m) => tenth.has(m.site))
    .map((m) => ({ site: m.site, label: m.label, rank: rank.get(m.site) ?? 0 }))
    .sort((x, y) => x.rank - y.rank);
  return {
    substitutions: mutations.length,
    onTopTenth: hits,
    onTopSites: hits.length,
    note:
      hits.length === 0
        ? "None of this variant's substitutions touch the best tenth of target sites, so those sites are intact in this lineage."
        : "Substitutions on a top-ranked site mean that site has already changed in this variant. Check any antibody or immunogen aimed there against the variant before relying on it.",
  };
}
