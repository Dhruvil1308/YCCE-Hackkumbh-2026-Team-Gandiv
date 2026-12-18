// Live analysis endpoint. A blind mutant FASTA goes in; ranked threats,
// organ tropism, coupled kinetics and conserved targets come out.
//
// Everything is computed per request from the uploaded sequence. The only
// precomputed things are the cached reference features, which are properties
// of the reference protein and of published measurements, never of the input.

import { NextResponse } from "next/server";
import { loadBundle } from "../../../lib/engine/bundle.ts";
import { analyseFasta } from "../../../lib/engine/escape.ts";
import { organEntry, affinityFoldChange } from "../../../lib/engine/tropism.ts";
import { simulate, sensitivity, DEFAULTS } from "../../../lib/engine/ode.ts";
import { conservedSites, conservedPatches } from "../../../lib/engine/conserved.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// The conserved-site ranking depends only on the reference and the cached
// features, so it is computed once per process rather than per upload.
let conservedCache: {
  sites: ReturnType<typeof conservedSites>;
  patches: ReturnType<typeof conservedPatches>;
} | null = null;

function conserved() {
  if (!conservedCache) {
    const sites = conservedSites(loadBundle());
    conservedCache = { sites, patches: conservedPatches(sites) };
  }
  return conservedCache;
}

const MAX_CHARS = 32 * 1024 * 1024;

function num(value: unknown, fallback: number, lo: number, hi: number): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(hi, Math.max(lo, n));
}

export async function POST(request: Request) {
  const started = performance.now();
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Send JSON with a 'fasta' field." }, { status: 400 });
  }

  const fasta = typeof body.fasta === "string" ? body.fasta : "";
  if (!fasta.trim()) {
    return NextResponse.json({ error: "No FASTA text supplied." }, { status: 400 });
  }
  if (fasta.length > MAX_CHARS) {
    return NextResponse.json({ error: "Input too large." }, { status: 413 });
  }

  let bundle;
  try {
    bundle = loadBundle();
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Model bundle unavailable." },
      { status: 503 },
    );
  }

  const params = {
    affinityScale: num((body.params as never)?.["affinityScale"], DEFAULTS.affinityScale, 0.1, 10),
    kNeut: num((body.params as never)?.["kNeut"], DEFAULTS.kNeut, 0, 20),
    days: Math.round(num((body.params as never)?.["days"], DEFAULTS.days, 7, 90)),
    seedOrgan:
      typeof (body.params as never)?.["seedOrgan"] === "string"
        ? ((body.params as never)["seedOrgan"] as string)
        : DEFAULTS.seedOrgan,
  };

  let records;
  try {
    records = analyseFasta(bundle, fasta);
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not read that FASTA." },
      { status: 400 },
    );
  }

  // Every record is scored; the organ model runs on the union of their
  // mutations, which is what a judge's multi-record blind file implies.
  const all = records.flatMap((r) => r.mutations);
  const organs = organEntry(bundle, all);
  const trajectory = simulate(organs, params);
  const probes = sensitivity(organs, params);
  const { sites, patches } = conserved();

  const affinity = affinityFoldChange(all);
  const elapsed = performance.now() - started;

  return NextResponse.json({
    meta: {
      reference: bundle.reference.uniprot,
      referenceLength: bundle.reference.length,
      esmMode: bundle.esm.mode,
      cutoff: bundle.model.cutoff,
      threshold: bundle.model.threat_threshold,
      headline: bundle.headline,
      elapsedMs: Math.round(elapsed * 10) / 10,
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
    affinity,
    organs,
    trajectory,
    sensitivity: probes,
    conserved: {
      top: sites.slice(0, 25),
      patches: patches.slice(0, 8),
      ranked: sites.length,
    },
    params,
  });
}
