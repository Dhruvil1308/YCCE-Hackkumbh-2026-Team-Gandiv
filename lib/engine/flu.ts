// Live scorer for influenza A (H3N2) hemagglutinin.
//
// This is the code path an uploaded influenza FASTA takes. It walks the same
// boosted trees that pipeline/flu_eval.py selected by inner cross-validation
// and reported on, exported as arrays by pipeline/flu_export.py. A parity test
// checks it against scikit-learn's own predictions on a fixed set, so the
// model on stage is the model in EVAL_REPORT.md rather than a lookalike.
//
// WHAT THIS MODEL IS AND IS NOT. It ranks substitutions that are RARE in the
// training period by how likely they are to be circulating a year later. It was
// built from frequency history, a protein language model and structure, and on
// the held-out future it does not beat a simple recent-frequency rule. No
// mutation that was never seen in training emerged in that data, so the model
// has nothing to say about a genuinely novel substitution beyond language-model
// and structural priors. The UI and the report both state this.

import { dissimilarity, chargeShift, hydropathyShift, AA } from "./aminoacids.ts";
import { align, type Mutation } from "./align.ts";
import { percentileOf } from "./escape.ts";
import type { RoutedRecord } from "./router.ts";

export type Tree = {
  feature: number[];
  threshold: number[];
  left: number[];
  right: number[];
  value: number[];
  leaf: boolean[];
};

export type Gbm = {
  baseline: number;
  trees: Tree[];
  mean: number[];
  sd: number[];
  features: string[];
};

export type FluBundle = {
  pathogen: "influenza";
  label: string;
  reference: { sequence: string; length: number; description: string };
  tables: { rows: number; cols: number; alphabet: string };
  rare_threshold: number;
  common_threshold: number;
  recent_days: number;
  boundary: string;
  regions: { from: number; to: number; name: string }[];
  model: Gbm;
  operating_point: {
    flag_rate: number;
    threshold: number;
    rare_candidates: number;
    score_quantiles: number[];
  };
  headline: {
    auroc: number;
    auroc_ci95: [number, number];
    average_precision: number;
    random_auroc: number;
    hard_auroc: number;
    hard_random_auroc: number;
    hard_recent_rule_auroc: number;
    positives: number;
    candidates: number;
    tp: number;
    fp: number;
    fn: number;
    f1: number;
    establishment_f1: number;
    train_strains: number;
    test_strains: number;
  };
  // Loaded from flu_tables.bin, each rows x cols unless noted.
  lp: Float64Array;
  freq: Float64Array;
  recent: Float64Array;
  entropy: Float64Array;
  rsa: Float64Array;
};

export type FluScored = {
  site: number;
  from: string;
  to: string;
  label: string;
  region: string | null;
  /** Predicted probability of emerging, when the question applies. */
  score: number | null;
  /** Percentile among all rare candidates, or null when not applicable. */
  percentile: number | null;
  /** Flagged at the operating point fixed from training data. */
  threat: boolean;
  /** False once the substitution was already circulating in training. */
  applicable: boolean;
  trainFrequency: number;
  recentFrequency: number;
  why: string[];
  features: { [k: string]: number };
};

/** Probability from the exported trees, mirroring sklearn's predict_proba. */
export function gbmProbability(m: Gbm, raw: number[]): number {
  const x = raw.map((v, j) => (v - m.mean[j]) / m.sd[j]);
  let sum = m.baseline;
  for (const t of m.trees) {
    let n = 0;
    while (!t.leaf[n]) n = x[t.feature[n]] <= t.threshold[n] ? t.left[n] : t.right[n];
    sum += t.value[n];
  }
  return 1 / (1 + Math.exp(-sum));
}

/** Feature vector in the order pipeline/flu_eval.py defines. */
export function fluFeatures(b: FluBundle, site: number, from: string, to: string): number[] {
  const i = site - 1;
  const cols = b.tables.cols;
  const a = AA.indexOf(to);
  const w = AA.indexOf(from);
  const fAll = b.freq[i * cols + a];
  const fRec = b.recent[i * cols + a];
  return [
    b.lp[i * cols + a] - b.lp[i * cols + w],
    b.rsa[i],
    dissimilarity(from, to),
    chargeShift(from, to),
    hydropathyShift(from, to) / 9,
    Math.log10(fAll + 1e-4),
    Math.log10(fRec + 1e-4),
    fRec - fAll,
    b.entropy[i],
  ];
}

export function fluRegion(b: FluBundle, site: number): string | null {
  for (const r of b.regions) if (site >= r.from && site <= r.to) return r.name;
  return null;
}

const pctText = (x: number) => (x * 100).toFixed(x < 0.001 ? 3 : 2) + "%";

export function scoreFluSubstitution(
  b: FluBundle,
  site: number,
  from: string,
  to: string,
): FluScored {
  const f = fluFeatures(b, site, from, to);
  const names = b.model.features;
  const features: { [k: string]: number } = {};
  names.forEach((n, j) => (features[n] = f[j]));

  const i = site - 1;
  const cols = b.tables.cols;
  const a = AA.indexOf(to);
  const trainFrequency = b.freq[i * cols + a];
  const recentFrequency = b.recent[i * cols + a];
  const applicable = trainFrequency < b.rare_threshold;

  const why: string[] = [];
  if (!applicable) {
    why.push(
      `already circulating in training at ${pctText(trainFrequency)}, so the emergence question does not apply`,
    );
  } else {
    if (trainFrequency === 0) {
      why.push("never observed in training: ranked on language-model and structure priors only");
    } else {
      why.push(`seen in ${pctText(trainFrequency)} of training strains`);
      if (recentFrequency > trainFrequency * 1.5) why.push("rising in the last 90 days before the cutoff");
    }
    if (features.rsa > 0.35) why.push("exposed on the surface");
    if (features.esm_llr < -4) why.push("poorly tolerated by the protein language model");
  }

  let score: number | null = null;
  let percentile: number | null = null;
  let threat = false;
  if (applicable) {
    score = gbmProbability(b.model, f);
    percentile = percentileOf(b.operating_point.score_quantiles, score);
    threat = score >= b.operating_point.threshold;
  }

  return {
    site,
    from,
    to,
    label: `${from}${site}${to}`,
    region: fluRegion(b, site),
    score,
    percentile,
    threat,
    applicable,
    trainFrequency,
    recentFrequency,
    why,
    features,
  };
}

export type FluRecordAnalysis = {
  record: RoutedRecord;
  identity: number;
  mutations: FluScored[];
  indels: Mutation[];
  threats: number;
  notFlagged: number;
  notApplicable: number;
};

/** Align each routed record to the consensus and score its substitutions. */
export function analyseFlu(b: FluBundle, records: RoutedRecord[]): FluRecordAnalysis[] {
  return records.map((record) => {
    const a = align(b.reference.sequence, record.sequence);
    const subs = a.mutations.filter((m) => m.kind === "substitution");
    const indels = a.mutations.filter((m) => m.kind !== "substitution");
    const scored = subs
      .map((m) => scoreFluSubstitution(b, m.site, m.from, m.to))
      // Applicable calls first, by score; the rest follow by training frequency.
      .sort((x, y) => {
        if (x.applicable !== y.applicable) return x.applicable ? -1 : 1;
        if (x.applicable) return (y.score ?? 0) - (x.score ?? 0);
        return y.trainFrequency - x.trainFrequency;
      });
    const threats = scored.filter((s) => s.threat).length;
    const notApplicable = scored.filter((s) => !s.applicable).length;
    return {
      record,
      identity: a.identity,
      mutations: scored,
      indels,
      threats,
      notFlagged: scored.length - threats - notApplicable,
      notApplicable,
    };
  });
}
