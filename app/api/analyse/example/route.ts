// Worked examples for command-line clients. The browser builds the same
// examples locally from lib/engine/examples.ts.

import { NextResponse } from "next/server";
import { loadBundle, loadFluBundle, loadReplay } from "../../../../lib/engine/bundle.ts";
import { fluReplay, sarsExample } from "../../../../lib/engine/examples.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const influenza = new URL(request.url).searchParams.get("pathogen") === "influenza";
  try {
    if (influenza) {
      const replay = loadReplay();
      if (!replay) throw new Error("Influenza replay tables are missing. Run py pipeline/flu_export.py.");
      return NextResponse.json(fluReplay(loadFluBundle(), replay));
    }
    return NextResponse.json(sarsExample(loadBundle()));
  } catch (e) {
    return NextResponse.json(
      { error: e instanceof Error ? e.message : "Could not build an example." },
      { status: 503 },
    );
  }
}
