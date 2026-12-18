// Load the cached model bundle from disk, once per process.
//
// Server side only: the bundle is 142 KB of JSON plus a 100 KB float array,
// which belongs in the Node process rather than on the wire to every visitor.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Bundle } from "./escape.ts";
import type { FluBundle } from "./flu.ts";

let cached: Bundle | null = null;
let cachedError: string | null = null;

export function bundleDir(): string {
  return join(process.cwd(), "cache", "runtime");
}

/**
 * Read bundle.json and esm_llr.bin. Throws a message meant to be shown to a
 * person, because the usual cause is that the pipeline has not been run yet.
 */
export function loadBundle(): Bundle {
  if (cached) return cached;
  if (cachedError) throw new Error(cachedError);

  const dir = bundleDir();
  let raw: string;
  try {
    raw = readFileSync(join(dir, "bundle.json"), "utf8");
  } catch {
    cachedError =
      "Model bundle missing. Run: py pipeline/fetch_data.py && " +
      "py pipeline/build_features.py && py pipeline/esm_scan.py --mode wt && " +
      "py pipeline/fit_and_eval.py && py pipeline/export_runtime.py";
    throw new Error(cachedError);
  }

  const parsed = JSON.parse(raw) as Omit<Bundle, "llr">;
  const buf = readFileSync(join(dir, "esm_llr.bin"));
  const expected = parsed.esm.rows * parsed.esm.cols * 4;
  if (buf.byteLength !== expected) {
    cachedError =
      `esm_llr.bin is ${buf.byteLength} bytes but the bundle declares ` +
      `${parsed.esm.rows} x ${parsed.esm.cols} float32 (${expected} bytes). ` +
      "Re-run py pipeline/export_runtime.py.";
    throw new Error(cachedError);
  }
  const llr = new Float32Array(
    buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
  );

  if (parsed.reference.sequence.length !== parsed.reference.length) {
    cachedError = "Bundle reference length disagrees with its own sequence.";
    throw new Error(cachedError);
  }

  cached = { ...parsed, llr } as Bundle;
  return cached;
}

/** Test seam: forget the cached bundle. */
export function resetBundle(): void {
  cached = null;
  cachedError = null;
}

let fluCached: FluBundle | null = null;
let fluError: string | null = null;

/**
 * Read flu.json and flu_tables.bin. Same contract as loadBundle: a failure
 * message a person can act on, because the usual cause is an unrun pipeline.
 */
export function loadFluBundle(): FluBundle {
  if (fluCached) return fluCached;
  if (fluError) throw new Error(fluError);

  const dir = bundleDir();
  let raw: string;
  try {
    raw = readFileSync(join(dir, "flu.json"), "utf8");
  } catch {
    fluError =
      "Influenza model missing. Run: py pipeline/flu_split.py && py pipeline/flu_build.py && " +
      "py pipeline/esm_scan.py --mode wt --fasta cache/flu/reference.fasta --out cache/flu && " +
      "py pipeline/flu_eval.py && py pipeline/flu_export.py";
    throw new Error(fluError);
  }
  const parsed = JSON.parse(raw) as Omit<FluBundle, "lp" | "freq" | "recent" | "entropy" | "rsa">;
  const { rows, cols } = parsed.tables;
  const block = rows * cols;
  const expected = (3 * block + 2 * rows) * 8;
  const buf = readFileSync(join(dir, "flu_tables.bin"));
  if (buf.byteLength !== expected) {
    fluError =
      `flu_tables.bin is ${buf.byteLength} bytes but flu.json declares ${expected}. ` +
      "Re-run py pipeline/flu_export.py.";
    throw new Error(fluError);
  }
  const all = new Float64Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  if (parsed.reference.sequence.length !== parsed.reference.length) {
    fluError = "Influenza bundle reference length disagrees with its own sequence.";
    throw new Error(fluError);
  }
  fluCached = {
    ...parsed,
    lp: all.subarray(0, block),
    freq: all.subarray(block, 2 * block),
    recent: all.subarray(2 * block, 3 * block),
    entropy: all.subarray(3 * block, 3 * block + rows),
    rsa: all.subarray(3 * block + rows, 3 * block + 2 * rows),
  } as FluBundle;
  return fluCached;
}
