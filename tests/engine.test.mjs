import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { loadBundle } from "../lib/engine/bundle.ts";
import {
  analyseFasta,
  scoreSubstitution,
  featuresFor,
  medianRsa,
} from "../lib/engine/escape.ts";
import { align } from "../lib/engine/align.ts";
import {
  parseFasta,
  classify,
  translateFrame,
  readRecords,
} from "../lib/engine/fasta.ts";
import { grantham, dissimilarity, chargeShift } from "../lib/engine/aminoacids.ts";

const bundle = loadBundle();
const REF = bundle.reference.sequence;

test("the cached bundle is internally consistent", () => {
  assert.equal(REF.length, 1273, "spike is 1273 aa");
  assert.equal(bundle.esm.rows, 1273);
  assert.equal(bundle.esm.cols, 20);
  assert.equal(bundle.llr.length, 1273 * 20);
  assert.equal(bundle.sites.rsa.length, 1273);
  assert.equal(bundle.model.score_quantiles.length, 101);
  // Quantiles must be non-decreasing or the percentile lookup is meaningless.
  for (let i = 1; i < bundle.model.score_quantiles.length; i++) {
    assert.ok(
      bundle.model.score_quantiles[i] >= bundle.model.score_quantiles[i - 1],
      `quantile ${i} went backwards`,
    );
  }
});

test("Grantham distances match the published matrix", () => {
  // Published extremes and a midpoint, to catch a wrong scale constant.
  assert.ok(Math.abs(grantham("C", "W") - 215) < 1.5, grantham("C", "W"));
  assert.ok(Math.abs(grantham("L", "I") - 5) < 1.0, grantham("L", "I"));
  assert.ok(Math.abs(grantham("S", "R") - 110) < 2.0, grantham("S", "R"));
  assert.equal(grantham("A", "A"), 0);
  assert.equal(dissimilarity("K", "K"), 0);
  assert.equal(chargeShift("D", "K"), 2);
  assert.equal(chargeShift("L", "I"), 0);
});

test("the TypeScript scorer reproduces the evaluated Python model", () => {
  const fixture = JSON.parse(
    readFileSync(new URL("./engine-parity.fixture.json", import.meta.url), "utf8"),
  );
  const medRsa = medianRsa(bundle);

  for (const c of fixture.cases) {
    const feats = featuresFor(bundle, c.site, c.from, c.to, medRsa);
    for (let j = 0; j < feats.length; j++) {
      assert.ok(
        Math.abs(feats[j] - c.features[j]) < 1e-5,
        `${c.from}${c.site}${c.to} feature ${fixture.features_order[j]}: ` +
          `ts=${feats[j]} py=${c.features[j]}`,
      );
    }
    const s = scoreSubstitution(bundle, c.site, c.from, c.to, medRsa);
    assert.ok(
      Math.abs(s.score - c.score) < 1e-4,
      `${s.label} score ts=${s.score} py=${c.score}`,
    );
  }
});

test("FASTA parsing handles the shapes judges actually upload", () => {
  const recs = parseFasta(
    "\ufeff>one some description\r\nMFVF\r\nLVLL\r\n\r\n>two\nMFVF\n",
  );
  assert.equal(recs.length, 2);
  assert.equal(recs[0].id, "one");
  assert.equal(recs[0].description, "some description");
  assert.equal(recs[0].raw, "MFVFLVLL");

  assert.equal(classify("ACGTACGTTTGGCCAA"), "nucleotide");
  assert.equal(classify(REF.slice(0, 60)), "protein");
  assert.equal(translateFrame("ATGTTTGTTTTT", 0), "MFVF");
  // Frame 1 of the same string is a different, valid translation.
  assert.notEqual(translateFrame("ATGTTTGTTTTT", 1), "MFVF");
});

test("a nucleotide upload is translated in the correct frame", () => {
  const codon = {
    M: "ATG", F: "TTT", V: "GTT", L: "CTT", S: "TCT", Q: "CAA", C: "TGT",
    N: "AAT", T: "ACT", R: "CGT", P: "CCT", A: "GCT", Y: "TAT", D: "GAT",
    K: "AAA", G: "GGT", I: "ATT", H: "CAT", E: "GAA", W: "TGG",
  };
  const head = REF.slice(0, 120);
  const dna = [...head].map((a) => codon[a]).join("");
  // Prefix two bases so the open frame is not frame 0.
  const shifted = "GG" + dna;
  const recs = readRecords(">shifted\n" + shifted + "\n", REF);
  assert.equal(recs[0].kind, "nucleotide");
  assert.ok(recs[0].sequence.startsWith(head.slice(0, 40)), recs[0].sequence.slice(0, 40));
});

test("alignment calls substitutions at the right reference positions", () => {
  const q = REF.split("");
  q[483] = "A"; // E484A, 1-based
  q[613] = "G"; // D614G
  const a = align(REF, q.join(""));
  const labels = a.mutations.map((m) => `${m.from}${m.site}${m.to}`);
  assert.deepEqual(labels.sort(), ["D614G", "E484A"]);
  assert.equal(a.identity > 0.99, true);
});

test("a deletion does not frame-shift every downstream call", () => {
  // Drop residues 69 and 70, the real NTD deletion. A naive index-by-index
  // comparison would report hundreds of phantom substitutions after it.
  const q = REF.slice(0, 68) + REF.slice(70);
  const a = align(REF, q);
  const subs = a.mutations.filter((m) => m.kind === "substitution");
  const dels = a.mutations.filter((m) => m.kind === "deletion");
  assert.equal(dels.length, 2, "two deleted residues");
  assert.ok(subs.length <= 2, `expected ~0 substitutions, got ${subs.length}`);
});

test("escape scores separate a known escape site from a buried one", () => {
  const medRsa = medianRsa(bundle);
  const e484a = scoreSubstitution(bundle, 484, REF[483], "A", medRsa);
  // A buried S2 position with no measured antibody pressure.
  const buried = scoreSubstitution(bundle, 1100, REF[1099], "W", medRsa);
  assert.ok(
    e484a.score > buried.score,
    `E484A ${e484a.score} should outrank ${buried.label} ${buried.score}`,
  );
  assert.ok(e484a.percentile >= 0 && e484a.percentile <= 100);
  assert.ok(e484a.viability >= 0 && e484a.viability <= 1);
  assert.ok(Array.isArray(e484a.why));
});

test("a full FASTA upload is analysed end to end", () => {
  const q = REF.split("");
  q[483] = "A";
  q[485] = "P";
  q[1099] = "W"; // a buried decoy
  const text = `>variant_under_test\n${q.join("")}\n>wildtype_control\n${REF}\n`;
  const out = analyseFasta(bundle, text);

  assert.equal(out.length, 2);
  assert.equal(out[1].mutations.length, 0, "wild type has no mutations");
  const labels = out[0].mutations.map((m) => m.label);
  assert.ok(labels.includes("E484A"), labels.join(","));
  assert.equal(out[0].threats + out[0].decoys, out[0].mutations.length);
  // Results arrive ranked.
  for (let i = 1; i < out[0].mutations.length; i++) {
    assert.ok(out[0].mutations[i - 1].score >= out[0].mutations[i].score);
  }
});

test("malformed input fails with a message a person can act on", () => {
  assert.throws(() => readRecords("", REF), /No FASTA records/);
  assert.throws(() => readRecords(">only a header\n", REF), /no sequence/);
});
