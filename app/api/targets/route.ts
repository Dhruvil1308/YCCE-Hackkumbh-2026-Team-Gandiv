// Conserved vulnerability ranking, computed live from the cached models.
//
//   GET  /api/targets            -> the ranked report (same on every call)
//   POST /api/targets {fasta}    -> which top-tenth target sites a variant has mutated
//
// Nothing here calls a language model: the ranking is lib/engine/conserved.ts
// and the overlap is arithmetic on its output.

import { NextResponse } from "next/server";
import { loadBundle } from "../../../lib/engine/bundle.ts";
import { runAnalysis, AnalysisError } from "../../../lib/engine/analysis.ts";
import { targetReport, variantOverlap, type TargetReport } from "../../../lib/engine/targets.ts";
import check from "../../../docs/conserved-check.json";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cached: TargetReport | null = null;
let computeMs = 0;

function report(): TargetReport {
  if (!cached) {
    const t0 = performance.now();
    cached = targetReport(loadBundle(), { top: 30 });
    computeMs = Math.round(performance.now() - t0);
  }
  return cached;
}

export async function GET() {
  try {
    const r = report();
    return NextResponse.json(
      { ...r, validation: check, elapsedMs: computeMs },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Model bundle unavailable." },
      { status: 503 },
    );
  }
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Send JSON with a 'fasta' field." }, { status: 400 });
  }
  const fasta = typeof body.fasta === "string" ? body.fasta : "";
  if (!fasta.trim()) return NextResponse.json({ error: "Paste or upload a FASTA first." }, { status: 400 });
  try {
    const sars = loadBundle();
    const result = runAnalysis({ sars, flu: null }, fasta, undefined);
    if (result.pathogen !== "sars2")
      return NextResponse.json({ error: "Conserved targets are modelled for SARS-CoV-2 spike only." }, { status: 422 });
    const muts = result.records.flatMap((r) => r.mutations).map((m) => ({ site: m.site, label: m.label }));
    return NextResponse.json({
      identity: result.records[0]?.identity ?? null,
      ...variantOverlap(sars, muts, report().topTenthSites),
    });
  } catch (e) {
    if (e instanceof AnalysisError)
      return NextResponse.json({ error: e.message }, { status: 422 });
    return NextResponse.json({ error: "Could not analyse that file." }, { status: 500 });
  }
}
