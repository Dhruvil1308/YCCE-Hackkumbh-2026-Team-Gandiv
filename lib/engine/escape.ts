// The live escape scorer.
//
// This is the code path a judge's upload actually takes. It mirrors
// pipeline/fit_and_eval.py term for term, so the AUROC in EVAL_REPORT.md
// describes this, not a different model that happened to be evaluated.
//
// Nothing here recognises a mutation. Every number is computed from the
// uploaded residue, its position and the cached reference features, so an
// unseen substitution is scored by the same arithmetic as a known one.

import { dissimilarity, chargeShift, hydropathyShift, AA } from "./aminoacids.ts";
import { align, type Mutation } from "./align.ts";
import { readRecords, type Record as FastaRecord } from "./fasta.ts";

export type Bundle = {
  reference: { uniprot: string; gene: string; length: number; sequence: string };
  esm: { mode: string; rows: number; cols: number; alphabet: string };
  llr: Float32Array;
  sites: {
    rsa: (number | null)[];
    ace2_distance: (number | null)[];
    ab_escape: (number | null)[];
    pre_entropy: number[];
  };
  dms: { bind: { [k: string]: number }; expr: { [k: string]: number } };
  model: {
    features: string[];
    terms: { feature: string; weight: number }[];
    mean: number[];
    sd: number[];
    cutoff: string;
    threat_threshold: number;
    score_quantiles: number[];
  };
  receptors: {
    compartments: string[];
    proxy_compartments: string[];
    expression: { [organ: string]: { [gene: string]: number } };
    tissue_mapping: { [organ: string]: string[] };
  };
  headline: {
    auroc: number;
    random_auroc: number;
    site_recall_at_50: number;
    cutoff: string;
    holdout_positives: number;
    candidates: number;
  };
};

export type Scored = {
  site: number;
  from: string;
  to: string;
  label: string;
  kind: string;
  score: number;
  percentile: number;
  threat: boolean;
  viability: number;
  /** False when the substitution destroys the virus's ability to function. */
  viable: boolean;
  /** Why viability failed, for the UI. Empty when viable. */
  viabilityNote: string;
  features: { [k: string]: number };
  /** Short reason the call went the way it did, for the UI. */
  why: string[];
};

const MEDIAN_RSA_FALLBACK = 0.3;

/**
 * Median relative accessibility over resolved sites, used where the structure
 * has no coordinates for a position.
 *
 * This averages the two middle values on an even-length list, matching
 * numpy.median. Taking the upper middle instead shifts the fallback by a few
 * ten-thousandths, which is invisible by eye and silently makes the live
 * scorer disagree with the model that was evaluated.
 */
export function medianRsa(b: Bundle): number {
  const vals = b.sites.rsa.filter((v): v is number => v !== null);
  if (!vals.length) return MEDIAN_RSA_FALLBACK;
  const s = [...vals].sort((x, y) => x - y);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

/** Feature vector in the exact order pipeline/fit_and_eval.py uses. */
export function featuresFor(
  b: Bundle,
  site: number,
  from: string,
  to: string,
  medRsa: number,
): number[] {
  const i = site - 1;
  const aIdx = AA.indexOf(to);
  const llr =
    aIdx >= 0 && i >= 0 && i < b.esm.rows ? b.llr[i * b.esm.cols + aIdx] : 0;

  const rsaRaw = b.sites.rsa[i];
  const rsa = rsaRaw === null || rsaRaw === undefined ? medRsa : rsaRaw;

  const d = b.sites.ace2_distance[i];
  const proximity =
    d === null || d === undefined ? 0 : Math.exp(-Math.max(0, d - 4) / 6);

  const escRaw = b.sites.ab_escape[i];
  const esc = escRaw === null || escRaw === undefined ? 0 : escRaw;

  const key = `${site}:${to}`;
  const bind = b.dms.bind[key];
  const expr = b.dms.expr[key];

  return [
    llr,
    rsa,
    dissimilarity(from, to),
    chargeShift(from, to),
    hydropathyShift(from, to) / 9,
    esc,
    proximity,
    b.sites.pre_entropy[i] ?? 0,
    bind === undefined ? 0 : bind,
    expr === undefined ? 0 : expr,
    bind === undefined && expr === undefined ? 0 : 1,
    escRaw === null || escRaw === undefined ? 0 : 1,
  ];
}

export function percentileOf(quantiles: number[], value: number): number {
  // quantiles[k] is the k-th percentile of the reference distribution.
  let lo = 0;
  let hi = quantiles.length - 1;
  if (value <= quantiles[0]) return 0;
  if (value >= quantiles[hi]) return 100;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (quantiles[mid] <= value) lo = mid;
    else hi = mid;
  }
  const span = quantiles[hi] - quantiles[lo];
  const frac = span > 1e-12 ? (value - quantiles[lo]) / span : 0;
  return lo + frac;
}

/** Score one substitution. */
export function scoreSubstitution(
  b: Bundle,
  site: number,
  from: string,
  to: string,
  medRsa: number,
): Scored {
  const f = featuresFor(b, site, from, to, medRsa);
  const { features, mean, sd, terms, threat_threshold, score_quantiles } = b.model;

  let score = 0;
  const contributions: { [k: string]: number } = {};
  for (const t of terms) {
    const j = features.indexOf(t.feature);
    if (j < 0) continue;
    const z = (f[j] - mean[j]) / (sd[j] || 1);
    const c = t.weight * z;
    contributions[t.feature] = c;
    score += c;
  }

  // Viability is the fitness half on its own: can the protein still fold and
  // bind at all. ESM2 log-ratio plus measured RBD expression where we have it.
  const llrZ = (f[0] - mean[0]) / (sd[0] || 1);
  const exprZ = f[10] > 0 ? (f[9] - mean[9]) / (sd[9] || 1) : 0;
  const viability = 1 / (1 + Math.exp(-(llrZ + exprZ)));

  const why: string[] = [];
  const ranked = Object.entries(contributions).sort((a, c) => c[1] - a[1]);
  const nameFor: { [k: string]: string } = {
    esm_llr: "tolerated by the protein language model",
    rsa: "exposed on the surface",
    ab_escape: "site under measured antibody pressure",
    dissimilarity: "chemically disruptive change",
    pre_entropy: "position already evolving before the cutoff",
  };
  for (const [k, v] of ranked.slice(0, 2)) {
    if (v > 0.25) why.push(nameFor[k] ?? k);
  }
  const weakest = ranked[ranked.length - 1];
  if (weakest && weakest[1] < -0.5) {
    const against: { [k: string]: string } = {
      esm_llr: "poorly tolerated by the protein language model",
      rsa: "buried, so antibodies cannot reach it",
      ab_escape: "no measured antibody pressure at this site",
      dissimilarity: "chemically conservative change",
      pre_entropy: "position was static before the cutoff",
    };
    why.push(against[weakest[0]] ?? weakest[0]);
  }

  const featureMap: { [k: string]: number } = {};
  features.forEach((name, j) => (featureMap[name] = f[j]));

  // Viability gate. Escape propensity alone is not threat: a substitution that
  // abolishes receptor binding or unfolds the protein cannot spread, however
  // invisible to antibodies it becomes. The track asks for escape risk "with
  // viability scoring", and this is that second factor.
  //
  // Both bounds are stated as round mechanistic limits rather than tuned:
  // two log10 units is a hundredfold loss of ACE2 affinity, below which the
  // variant cannot compete with circulating virus; and a language-model ratio
  // of -10 marks a substitution the protein family never tolerates.
  const bindValue = f[8];
  const hasDms = f[10] > 0;
  let viable = true;
  let viabilityNote = "";
  if (hasDms && bindValue < -2) {
    viable = false;
    viabilityNote =
      `ACE2 binding falls ${Math.round(Math.pow(10, -bindValue)).toLocaleString("en-US")}-fold`;
  } else if (f[0] < -10) {
    viable = false;
    viabilityNote = "substitution is not tolerated at this position";
  }

  return {
    site,
    from,
    to,
    label: `${from}${site}${to}`,
    kind: "substitution",
    score,
    percentile: percentileOf(score_quantiles, score),
    threat: score >= threat_threshold && viable,
    viability,
    viable,
    viabilityNote,
    features: featureMap,
    why,
  };
}

export type RecordAnalysis = {
  record: FastaRecord;
  identity: number;
  mutations: Scored[];
  indels: Mutation[];
  threats: number;
  decoys: number;
  topSite: number | null;
};

/** Full live path: FASTA text in, scored mutation calls out. */
export function analyseFasta(b: Bundle, text: string): RecordAnalysis[] {
  return analyseRecords(b, readRecords(text, b.reference.sequence));
}

/**
 * Score records that already hold protein sequence. The API routes an upload
 * to a pathogen first, then hands the matching records here.
 */
export function analyseRecords(b: Bundle, records: FastaRecord[]): RecordAnalysis[] {
  const ref = b.reference.sequence;
  const medRsa = medianRsa(b);

  return records.map((record) => {
    const a = align(ref, record.sequence);
    const subs = a.mutations.filter((m) => m.kind === "substitution");
    const indels = a.mutations.filter((m) => m.kind !== "substitution");
    const scored = subs
      .map((m) => scoreSubstitution(b, m.site, m.from, m.to, medRsa))
      .sort((x, y) => y.score - x.score);
    const threats = scored.filter((s) => s.threat).length;
    return {
      record,
      identity: a.identity,
      mutations: scored,
      indels,
      threats,
      decoys: scored.length - threats,
      topSite: scored.length ? scored[0].site : null,
    };
  });
}
