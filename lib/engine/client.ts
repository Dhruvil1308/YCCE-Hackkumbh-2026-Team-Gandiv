// Run the whole prediction in the browser.
//
// The model files are static assets under /model. They are fetched once, parsed
// by the same code the server uses, and from then on every prediction is a local
// function call. Nothing about the uploaded sequence is sent anywhere, the app
// works with the network off once the page has loaded, and moving a kinetics
// slider re-integrates in milliseconds instead of waiting on a round trip.

import { MODEL_FILES, parseBundle, parseFluBundle, type ReplayTables } from "./parse.ts";
import type { Models } from "./analysis.ts";
import type { FluBundle } from "./flu.ts";

export type LoadedModels = Models & { replay: ReplayTables | null };

let pending: Promise<LoadedModels> | null = null;

async function text(url: string): Promise<string> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url} (HTTP ${r.status}).`);
  return r.text();
}

async function bytes(url: string): Promise<ArrayBuffer> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`Could not load ${url} (HTTP ${r.status}).`);
  return r.arrayBuffer();
}

/** Fetch and parse the models once per page. A failed load can be retried. */
export function loadModels(): Promise<LoadedModels> {
  if (pending) return pending;
  pending = (async () => {
    const [sarsJson, sarsBin] = await Promise.all([
      text(MODEL_FILES.sars2.json),
      bytes(MODEL_FILES.sars2.bin),
    ]);
    const sars = parseBundle(sarsJson, sarsBin);

    // Influenza is optional: without its files the app still serves SARS-CoV-2.
    let flu: FluBundle | null = null;
    let replay: ReplayTables | null = null;
    try {
      const [fluJson, fluBin, replayJson] = await Promise.all([
        text(MODEL_FILES.influenza.json),
        bytes(MODEL_FILES.influenza.bin),
        text(MODEL_FILES.replay),
      ]);
      flu = parseFluBundle(fluJson, fluBin);
      replay = JSON.parse(replayJson) as ReplayTables;
    } catch {
      flu = null;
    }
    return { sars, flu, replay };
  })();
  // Do not cache a failure: a dropped connection should be retryable.
  pending.catch(() => {
    pending = null;
  });
  return pending;
}
