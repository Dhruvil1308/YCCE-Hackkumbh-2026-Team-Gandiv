// Turn the model files into the objects the scorers use.
//
// This file imports nothing from Node, so the SAME code that parses the files
// on the server parses them in the browser. That is what makes a prediction
// run entirely on the user's device: the uploaded sequence never has to leave
// it, the app works with no network, and the browser and the server cannot
// disagree about what a model file means.

import type { Bundle } from "./escape.ts";
import type { FluBundle } from "./flu.ts";

/** Anything the two environments can hand us bytes in. */
export type Bytes = ArrayBuffer | ArrayBufferView;

function toBuffer(b: Bytes): ArrayBuffer {
  if (b instanceof ArrayBuffer) return b;
  const v = b as ArrayBufferView;
  // Copy, so an offset view into a larger Node Buffer becomes its own buffer
  // that a typed array can safely wrap at offset zero.
  const copy = new Uint8Array(v.byteLength);
  copy.set(new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
  return copy.buffer;
}

/** SARS-CoV-2 spike model: bundle.json plus the ESM2 matrix. */
export function parseBundle(json: string, bin: Bytes): Bundle {
  const parsed = JSON.parse(json) as Omit<Bundle, "llr">;
  const raw = toBuffer(bin);
  const expected = parsed.esm.rows * parsed.esm.cols * 4;
  if (raw.byteLength !== expected) {
    throw new Error(
      `esm_llr.bin is ${raw.byteLength} bytes but the bundle declares ` +
        `${parsed.esm.rows} x ${parsed.esm.cols} float32 (${expected} bytes). ` +
        "Re-run py pipeline/export_runtime.py.",
    );
  }
  if (parsed.reference.sequence.length !== parsed.reference.length) {
    throw new Error("Bundle reference length disagrees with its own sequence.");
  }
  return { ...parsed, llr: new Float32Array(raw) } as Bundle;
}

/** Influenza H3N2 HA model: flu.json plus its float64 tables. */
export function parseFluBundle(json: string, bin: Bytes): FluBundle {
  const parsed = JSON.parse(json) as Omit<
    FluBundle,
    "lp" | "freq" | "recent" | "entropy" | "rsa"
  >;
  const { rows, cols } = parsed.tables;
  const block = rows * cols;
  const expected = (3 * block + 2 * rows) * 8;
  const raw = toBuffer(bin);
  if (raw.byteLength !== expected) {
    throw new Error(
      `flu_tables.bin is ${raw.byteLength} bytes but flu.json declares ${expected}. ` +
        "Re-run py pipeline/flu_export.py.",
    );
  }
  if (parsed.reference.sequence.length !== parsed.reference.length) {
    throw new Error("Influenza bundle reference length disagrees with its own sequence.");
  }
  const all = new Float64Array(raw);
  return {
    ...parsed,
    lp: all.subarray(0, block),
    freq: all.subarray(block, 2 * block),
    recent: all.subarray(2 * block, 3 * block),
    entropy: all.subarray(3 * block, 3 * block + rows),
    rsa: all.subarray(3 * block + rows, 3 * block + 2 * rows),
  } as FluBundle;
}

/** Pre- and post-cutoff influenza frequencies, for the retrospective replay example. */
export type ReplayTables = {
  boundary: string;
  pre: { [key: string]: number };
  post: { [key: string]: number };
};

/** The files a browser needs, and where they are served from. */
export const MODEL_FILES = {
  sars2: { json: "/model/bundle.json", bin: "/model/esm_llr.bin" },
  influenza: { json: "/model/flu.json", bin: "/model/flu_tables.bin" },
  replay: "/model/flu_replay.json",
  structure: "/model/spike_ca.json",
} as const;
