// Load the cached model bundle from disk, once per process.
//
// Server side only: the bundle is 142 KB of JSON plus a 100 KB float array,
// which belongs in the Node process rather than on the wire to every visitor.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Bundle } from "./escape.ts";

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
