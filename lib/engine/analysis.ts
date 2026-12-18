// The one analysis function. The browser, the API route and the command line
// all call this, so they cannot give different answers for the same file.
//
// It takes already-parsed models rather than loading them, which is what lets
// it run in a browser tab with no server: the model files are fetched and
// parsed once (parse.ts), and from then on a prediction needs no network and
// the uploaded sequence never leaves the device.

import type { Bundle } from "./escape.ts";
import { analyseRecords } from "./escape.ts";
import type { FluBundle } from "./flu.ts";
import { analyseFlu } from "./flu.ts";
import { chooseRouting, inputWarnings, routeRecords, type Reference } from "./router.ts";
import { affinityFoldChange, organEntry, type OrganEntry } from "./tropism.ts";
import { DEFAULTS, sensitivity, simulate, type Parameters } from "./ode.ts";
import { conservedPatches, conservedSites } from "./conserved.ts";

export const MAX_CHARS = 32 * 1024 * 1024;

export type Models = { sars: Bundle; flu: FluBundle | null };

/** An error whose message is meant to be shown to a person. */
export class AnalysisError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export type KineticParams = Pick<Parameters, "affinityScale" | "kNeut" | "days" | "seedOrgan">;

function num(value: unknown, fallback: number, lo: number, hi: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

/** Clamp whatever the caller sent to ranges the model is stable over. */
export function normaliseParams(input: unknown): KineticParams {
  const p = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  return {
    affinityScale: num(p.affinityScale, DEFAULTS.affinityScale, 0.1, 10),
    kNeut: num(p.kNeut, DEFAULTS.kNeut, 0, 20),
    days: Math.round(num(p.days, DEFAULTS.days, 7, 90)),
    seedOrgan: typeof p.seedOrgan === "string" ? p.seedOrgan : DEFAULTS.seedOrgan,
  };
}

// The conserved-site ranking depends only on the reference and the cached
// features, so it is computed once per loaded model rather than per upload.
const conservedCache = new WeakMap<
  Bundle,
  { sites: ReturnType<typeof conservedSites>; patches: ReturnType<typeof conservedPatches> }
>();

function conserved(b: Bundle) {
  let hit = conservedCache.get(b);
  if (!hit) {
    const sites = conservedSites(b);
    hit = { sites, patches: conservedPatches(sites) };
    conservedCache.set(b, hit);
  }
  return hit;
}

/** What changes when only the kinetic controls move. Cheap: no scoring, no alignment. */
export function kinetics(organs: OrganEntry[], params: KineticParams) {
  return { trajectory: simulate(organs, params), sensitivity: sensitivity(organs, params) };
}

export type RoutingSummary = {
  pathogen: string;
  matched: { id: string; match: number }[];
  unmatched: { id: string; match: number; scores: { [id: string]: number } }[];
};

export function runAnalysis(models: Models, fasta: string, rawParams?: unknown) {
  const started = performance.now();
  if (!fasta.trim()) throw new AnalysisError("No FASTA text supplied.");
  if (fasta.length > MAX_CHARS) throw new AnalysisError("Input too large.", 413);

  const { sars: bundle, flu } = models;
  const params = normaliseParams(rawParams);

  // Decide which pathogen this upload is about before scoring anything. The
  // influenza model is optional: without its files the app still serves
  // SARS-CoV-2 rather than failing outright.
  const refs: Reference[] = [
    { id: "sars2", label: "SARS-CoV-2 spike", sequence: bundle.reference.sequence },
    ...(flu ? [{ id: "influenza" as const, label: flu.label, sequence: flu.reference.sequence }] : []),
  ];
  let routing;
  try {
    routing = chooseRouting(routeRecords(fasta, refs));
  } catch (e) {
    throw new AnalysisError(e instanceof Error ? e.message : "Could not read that FASTA.");
  }
  const routingSummary: RoutingSummary = {
    pathogen: routing.pathogen,
    matched: routing.records.map((r) => ({ id: r.id, match: r.match })),
    unmatched: routing.unmatched.map((r) => ({ id: r.id, match: r.match, scores: r.scores })),
  };

  if (routing.pathogen === "influenza" && flu) {
    const results = analyseFlu(flu, routing.records);
    return {
      pathogen: "influenza" as const,
      label: flu.label,
      routing: routingSummary,
      warnings: results.flatMap((r) =>
        inputWarnings(r.record, r.identity, r.indels.length, {
          label: flu.label,
          length: flu.reference.length,
        }),
      ),
      meta: {
        reference: flu.reference.description,
        boundary: flu.boundary,
        elapsedMs: Math.round((performance.now() - started) * 10) / 10,
        computedAt: new Date().toISOString(),
        flagRate: flu.operating_point.flag_rate,
        threshold: flu.operating_point.threshold,
        rareCandidates: flu.operating_point.rare_candidates,
        recentDays: flu.recent_days,
        headline: flu.headline,
      },
      records: results.map((r) => ({
        id: r.record.id,
        description: r.record.description,
        kind: r.record.kind,
        frame: r.record.frame,
        length: r.record.sequence.length,
        identity: r.identity,
        threats: r.threats,
        notFlagged: r.notFlagged,
        notApplicable: r.notApplicable,
        indels: r.indels,
        mutations: r.mutations,
      })),
      // Stated rather than silently omitted: drawing SARS-CoV-2 organ curves
      // for an influenza upload would present an unvalidated picture as real.
      notModelled: [
        "Organ tropism: this build has no measured receptor data or affinity measurements for influenza.",
        "Within-host kinetics: the organ curves depend on that receptor map, so they are not drawn.",
        "Conserved targets: there is no antibody-escape map for H3N2 to validate a ranking against.",
      ],
    };
  }

  let records;
  try {
    records = analyseRecords(bundle, routing.records);
  } catch (e) {
    throw new AnalysisError(e instanceof Error ? e.message : "Could not read that FASTA.");
  }

  // Every record is scored; the organ model runs on the union of their
  // mutations, which is what a multi-record blind file implies.
  const all = records.flatMap((r) => r.mutations);
  const organs = organEntry(bundle, all);
  const { trajectory, sensitivity: probes } = kinetics(organs, params);
  const { sites, patches } = conserved(bundle);

  // Best available escape per site, for colouring the 3D protein.
  const siteEscape: (number | null)[] = new Array(bundle.reference.length).fill(null);
  for (const s of sites) siteEscape[s.site - 1] = Math.round(s.escapability * 1000) / 1000;

  return {
    pathogen: "sars2" as const,
    routing: routingSummary,
    warnings: records.flatMap((r) =>
      inputWarnings(r.record, r.identity, r.indels.length, {
        label: "SARS-CoV-2 spike",
        length: bundle.reference.length,
      }),
    ),
    meta: {
      reference: bundle.reference.uniprot,
      referenceLength: bundle.reference.length,
      esmMode: bundle.esm.mode,
      cutoff: bundle.model.cutoff,
      threshold: bundle.model.threat_threshold,
      headline: bundle.headline,
      elapsedMs: Math.round((performance.now() - started) * 10) / 10,
      computedAt: new Date().toISOString(),
    },
    records: records.map((r) => ({
      id: r.record.id,
      description: r.record.description,
      kind: r.record.kind,
      frame: r.record.frame,
      length: r.record.sequence.length,
      identity: r.identity,
      threats: r.threats,
      decoys: r.decoys,
      indels: r.indels,
      mutations: r.mutations.map((m) => ({
        label: m.label,
        site: m.site,
        from: m.from,
        to: m.to,
        score: m.score,
        percentile: m.percentile,
        threat: m.threat,
        viability: m.viability,
        viable: m.viable,
        viabilityNote: m.viabilityNote,
        why: m.why,
        region: sites.find((s) => s.site === m.site)?.region ?? null,
        features: {
          esm_llr: m.features.esm_llr,
          rsa: m.features.rsa,
          ab_escape: m.features.ab_escape,
          dissimilarity: m.features.dissimilarity,
          pre_entropy: m.features.pre_entropy,
          dms_bind: m.features.dms_bind,
          has_dms: m.features.has_dms,
        },
      })),
    })),
    affinity: affinityFoldChange(all),
    organs,
    trajectory,
    sensitivity: probes,
    conserved: {
      top: sites.slice(0, 25),
      patches: patches.slice(0, 8),
      ranked: sites.length,
      siteEscape,
    },
    params,
  };
}

export type AnalysisResult = ReturnType<typeof runAnalysis>;
export type Sars2Analysis = Extract<AnalysisResult, { pathogen: "sars2" }>;
export type FluAnalysis = Extract<AnalysisResult, { pathogen: "influenza" }>;
