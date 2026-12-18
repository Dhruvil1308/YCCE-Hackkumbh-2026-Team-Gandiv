import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { loadBundle, loadFluBundle, loadReplay } from "../lib/engine/bundle.ts";
import { parseBundle, parseFluBundle } from "../lib/engine/parse.ts";
import { AnalysisError, kinetics, normaliseParams, runAnalysis } from "../lib/engine/analysis.ts";
import { fluReplay, sarsExample } from "../lib/engine/examples.ts";
import { loadModels } from "../lib/engine/client.ts";

const sars = loadBundle();
const flu = loadFluBundle();
const models = { sars, flu };
const model = (n) => new URL(`../public/model/${n}`, import.meta.url);

test("parsing raw bytes reproduces what the Node loader gives, whatever the buffer layout", () => {
  // The browser hands over a plain ArrayBuffer; Node's readFileSync can hand
  // back a slice of a shared pool. Both must parse to the same model.
  const json = readFileSync(model("bundle.json"), "utf8");
  const node = readFileSync(model("esm_llr.bin"));
  const plain = node.buffer.slice(node.byteOffset, node.byteOffset + node.byteLength);
  for (const bytes of [plain, node, new Uint8Array(plain)]) {
    const b = parseBundle(json, bytes);
    assert.equal(b.llr.length, sars.llr.length);
    assert.deepEqual(Array.from(b.llr.slice(0, 50)), Array.from(sars.llr.slice(0, 50)));
    assert.equal(b.reference.sequence, sars.reference.sequence);
  }

  const fj = readFileSync(model("flu.json"), "utf8");
  const fb = readFileSync(model("flu_tables.bin"));
  const f = parseFluBundle(fj, fb.buffer.slice(fb.byteOffset, fb.byteOffset + fb.byteLength));
  assert.deepEqual(Array.from(f.lp.slice(0, 40)), Array.from(flu.lp.slice(0, 40)));
  assert.deepEqual(Array.from(f.rsa), Array.from(flu.rsa));
  assert.equal(f.model.trees.length, 120);
});

test("a truncated or mismatched model file is rejected with a message that names the fix", () => {
  const json = readFileSync(model("bundle.json"), "utf8");
  const bin = readFileSync(model("esm_llr.bin"));
  assert.throws(() => parseBundle(json, bin.subarray(0, bin.length - 4)), /esm_llr\.bin is \d+ bytes/);
  const fj = readFileSync(model("flu.json"), "utf8");
  assert.throws(() => parseFluBundle(fj, new Uint8Array(100)), /flu_tables\.bin is 100 bytes/);
});

test("the browser loader fetches /model, parses it, and yields working models", async () => {
  // Stand in for the network with the files on disk, exactly as a static server
  // would serve them. This is the path a tab takes, with no Node file access.
  const real = globalThis.fetch;
  const requested = [];
  globalThis.fetch = async (url) => {
    requested.push(String(url));
    const name = String(url).replace("/model/", "");
    try {
      const body = readFileSync(model(name));
      return new Response(body, { status: 200 });
    } catch {
      return new Response("nope", { status: 404 });
    }
  };
  try {
    const loaded = await loadModels();
    assert.ok(requested.every((u) => u.startsWith("/model/")), requested.join());
    assert.ok(loaded.sars && loaded.flu && loaded.replay);
    const r = runAnalysis(loaded, sarsExample(loaded.sars).fasta);
    assert.equal(r.pathogen, "sars2");
    assert.equal(r.organs.length, 5);
    // Cached: a second call makes no further requests.
    const before = requested.length;
    await loadModels();
    assert.equal(requested.length, before);
  } finally {
    globalThis.fetch = real;
  }
});

test("runAnalysis gives the same answer for the same file, and says why when it refuses", () => {
  const fasta = sarsExample(sars).fasta;
  const strip = (r) => {
    const c = JSON.parse(JSON.stringify(r));
    delete c.meta.elapsedMs;
    delete c.meta.computedAt;
    return JSON.stringify(c);
  };
  assert.equal(strip(runAnalysis(models, fasta)), strip(runAnalysis(models, fasta)));

  assert.throws(() => runAnalysis(models, "   "), (e) => e instanceof AnalysisError && e.status === 400);
  assert.throws(() => runAnalysis(models, ">x\nMKKLLPPQQRRSSTTVVWWYYMKKLLPPQQRRSSTTVV\n"),
    (e) => e instanceof AnalysisError && /do not match a supported pathogen/.test(e.message));
});

test("the SARS-CoV-2 result carries what the body view and protein view draw", () => {
  const r = runAnalysis(models, sarsExample(sars).fasta);
  assert.equal(r.pathogen, "sars2");
  assert.deepEqual(r.organs.map((o) => o.organ), ["nasal", "lung", "gut", "cns", "liver"]);
  assert.equal(r.trajectory.time.length, 29);
  for (const o of r.organs) assert.equal(r.trajectory.load[o.organ].length, 29);
  // One escape value per residue of the 1273-residue spike; null outside the ectodomain.
  assert.equal(r.conserved.siteEscape.length, 1273);
  assert.equal(r.conserved.siteEscape[2], null, "signal peptide is not an antibody target");
  assert.ok(Number.isFinite(r.conserved.siteEscape[483]), "E484 should have an escape value");
});

test("moving a kinetic control re-simulates from the organs alone, without re-scoring", () => {
  const r = runAnalysis(models, sarsExample(sars).fasta);
  const same = kinetics(r.organs, r.params);
  assert.deepEqual(same.trajectory.load.gut, r.trajectory.load.gut);

  const faster = kinetics(r.organs, normaliseParams({ ...r.params, affinityScale: 3 }));
  assert.notDeepEqual(faster.trajectory.load.liver, r.trajectory.load.liver);
  // Out-of-range input is clamped, not trusted.
  assert.equal(normaliseParams({ affinityScale: 999 }).affinityScale, 10);
  assert.equal(normaliseParams({ kNeut: -5 }).kNeut, 0);
  assert.equal(normaliseParams("garbage").days, 28);
});

test("the influenza replay is built from the frequency tables, not listed by hand", () => {
  const replay = loadReplay();
  assert.ok(replay);
  const ex = fluReplay(flu, replay);
  const real = ex.key.emergedAfterCutoff;
  assert.equal(real.length, 12);
  for (const label of real) {
    const site = Number(label.slice(1, -1));
    const key = `${site}:${label.slice(-1)}`;
    assert.ok((replay.pre[key] ?? 0) < flu.rare_threshold, `${label} was not rare before the cutoff`);
    assert.ok((replay.post[key] ?? 0) >= flu.common_threshold, `${label} did not spread afterwards`);
  }
  assert.equal(ex.key.replay, true);
  assert.match(ex.key.note, /not a blind result/);
});
