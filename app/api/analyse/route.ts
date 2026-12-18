// Live analysis endpoint, for command-line clients and anything that cannot run
// the models itself. The workspace and the /predict page do NOT use it: they run
// the same function in the browser so the uploaded sequence never leaves the
// device. Both call lib/engine/analysis.ts, so the answers cannot differ.

import { NextResponse } from "next/server";
import { loadBundle, loadFluBundle } from "../../../lib/engine/bundle.ts";
import { AnalysisError, runAnalysis } from "../../../lib/engine/analysis.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    body = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Send JSON with a 'fasta' field." }, { status: 400 });
  }
  const fasta = typeof body.fasta === "string" ? body.fasta : "";

  let sars;
  try {
    sars = loadBundle();
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Model bundle unavailable." },
      { status: 503 },
    );
  }
  let flu = null;
  try {
    flu = loadFluBundle();
  } catch {
    flu = null;
  }

  try {
    return NextResponse.json(runAnalysis({ sars, flu }, fasta, body.params));
  } catch (e) {
    if (e instanceof AnalysisError) {
      return NextResponse.json({ error: e.message }, { status: e.status });
    }
    throw e;
  }
}
