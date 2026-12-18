// Load the model files from disk, once per process. Server and command line.
//
// The browser loads the very same files from /model/ and parses them with the
// same code (parse.ts), so the two cannot disagree. This file is the only one
// that touches Node's file system.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Bundle } from "./escape.ts";
import type { FluBundle } from "./flu.ts";
import { parseBundle, parseFluBundle, type ReplayTables } from "./parse.ts";

let cached: Bundle | null = null;
let cachedError: string | null = null;
let fluCached: FluBundle | null = null;
let fluError: string | null = null;

/** public/model is served as /model by Next and copied into the portable demo. */
export function bundleDir(): string {
  return join(process.cwd(), "public", "model");
}

function readText(name: string): string | null {
  try {
    return readFileSync(join(bundleDir(), name), "utf8");
  } catch {
    return null;
  }
}

function readBytes(name: string): Buffer | null {
  try {
    return readFileSync(join(bundleDir(), name));
  } catch {
    return null;
  }
}

/**
 * Throws a message meant to be shown to a person, because the usual cause is
 * that the pipeline has not been run yet.
 */
export function loadBundle(): Bundle {
  if (cached) return cached;
  if (cachedError) throw new Error(cachedError);
  const json = readText("bundle.json");
  const bin = readBytes("esm_llr.bin");
  if (json === null || bin === null) {
    cachedError =
      "Model bundle missing. Run: py pipeline/fetch_data.py && " +
      "py pipeline/build_features.py && py pipeline/esm_scan.py --mode wt && " +
      "py pipeline/fit_and_eval.py && py pipeline/export_runtime.py";
    throw new Error(cachedError);
  }
  try {
    cached = parseBundle(json, bin);
  } catch (e) {
    cachedError = e instanceof Error ? e.message : String(e);
    throw new Error(cachedError);
  }
  return cached;
}

export function loadFluBundle(): FluBundle {
  if (fluCached) return fluCached;
  if (fluError) throw new Error(fluError);
  const json = readText("flu.json");
  const bin = readBytes("flu_tables.bin");
  if (json === null || bin === null) {
    fluError =
      "Influenza model missing. Run: py pipeline/flu_split.py && py pipeline/flu_build.py && " +
      "py pipeline/esm_scan.py --mode wt --fasta cache/flu/reference.fasta --out cache/flu && " +
      "py pipeline/flu_eval.py && py pipeline/flu_export.py";
    throw new Error(fluError);
  }
  try {
    fluCached = parseFluBundle(json, bin);
  } catch (e) {
    fluError = e instanceof Error ? e.message : String(e);
    throw new Error(fluError);
  }
  return fluCached;
}

/** Retrospective-replay frequency tables for the influenza worked example. */
export function loadReplay(): ReplayTables | null {
  const raw = readText("flu_replay.json");
  return raw === null ? null : (JSON.parse(raw) as ReplayTables);
}

/** Test seam: forget the cached bundles. */
export function resetBundle(): void {
  cached = null;
  cachedError = null;
  fluCached = null;
  fluError = null;
}
