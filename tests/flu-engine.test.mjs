import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { loadBundle, loadFluBundle } from "../lib/engine/bundle.ts";
import {
  analyseFlu,
  fluFeatures,
  gbmProbability,
  scoreFluSubstitution,
} from "../lib/engine/flu.ts";
import { chooseRouting, containment, routeRecords } from "../lib/engine/router.ts";
import { AA } from "../lib/engine/aminoacids.ts";

const spike = loadBundle();
const flu = loadFluBundle();
const REFS = [
  { id: "sars2", label: "SARS-CoV-2 spike", sequence: spike.reference.sequence },
  { id: "influenza", label: "Influenza A H3N2 HA", sequence: flu.reference.sequence },
];
const HA = flu.reference.sequence;
const fixture = JSON.parse(
  readFileSync(new URL("./flu-parity.fixture.json", import.meta.url), "utf8"),
);

const mutate = (ref, changes) => {
  const q = ref.split("");
  for (const [site, aa] of changes) q[site - 1] = aa;
  return q.join("");
};
const fasta = (id, seq) => `>${id}\n${seq}\n`;

test("the influenza bundle is internally consistent", () => {
  assert.equal(HA.length, 566);
  assert.equal(flu.tables.rows, 566);
  assert.equal(flu.lp.length, 566 * 20);
  assert.equal(flu.freq.length, 566 * 20);
  assert.equal(flu.recent.length, 566 * 20);
  assert.equal(flu.entropy.length, 566);
  assert.equal(flu.rsa.length, 566);
  assert.equal(flu.model.trees.length, 120);
  assert.equal(flu.model.features.length, 9);

  const q = flu.operating_point.score_quantiles;
  assert.equal(q.length, 101);
  for (let i = 1; i < q.length; i++) assert.ok(q[i] >= q[i - 1], `quantile ${i}`);

  // Regions tile the protein with no gap or overlap.
  let next = 1;
  for (const r of flu.regions) {
    assert.equal(r.from, next, `${r.name} starts at ${r.from}, expected ${next}`);
    next = r.to + 1;
  }
  assert.equal(next, 567);
  // Known H3 architecture: HA1 ends at 345 and HA2 is 221 residues.
  assert.equal(flu.regions[1].to, 345);
  assert.equal(566 - flu.regions[1].to, 221);

  // Frequencies are proportions, and the consensus residue is the majority.
  for (let i = 0; i < 566; i++) {
    let total = 0;
    let top = 0;
    for (let a = 0; a < 20; a++) {
      const v = flu.freq[i * 20 + a];
      assert.ok(v >= 0 && v <= 1, `freq ${i},${a} = ${v}`);
      total += v;
      if (v > flu.freq[i * 20 + top]) top = a;
    }
    assert.ok(total > 0.97 && total <= 1.0000001, `site ${i + 1} frequencies sum to ${total}`);
    assert.equal(AA[top], HA[i], `site ${i + 1} consensus is not the majority residue`);
  }
});

test("the TypeScript scorer reproduces scikit-learn exactly", () => {
  assert.equal(fixture.cases.length, 44);
  let applicable = 0;
  for (const c of fixture.cases) {
    const f = fluFeatures(flu, c.site, c.from, c.to);
    assert.equal(HA[c.site - 1], c.from, `${c.from}${c.site}${c.to}: wrong consensus residue`);
    for (let j = 0; j < f.length; j++) {
      assert.ok(
        Math.abs(f[j] - c.features[j]) < 1e-9,
        `${c.from}${c.site}${c.to} feature ${fixture.features_order[j]}: ts=${f[j]} py=${c.features[j]}`,
      );
    }
    const p = gbmProbability(flu.model, f);
    assert.ok(
      Math.abs(p - c.probability) < 1e-9,
      `${c.from}${c.site}${c.to}: ts=${p} sklearn=${c.probability}`,
    );

    const s = scoreFluSubstitution(flu, c.site, c.from, c.to);
    assert.equal(s.applicable, c.rare, `${s.label} applicability`);
    if (c.rare) {
      applicable++;
      assert.ok(Math.abs(s.score - c.probability) < 1e-9);
      assert.equal(s.threat, c.probability >= fixture.threshold, `${s.label} flag`);
      assert.ok(s.percentile >= 0 && s.percentile <= 100);
    } else {
      assert.equal(s.score, null);
      assert.equal(s.threat, false);
    }
  }
  assert.ok(applicable >= 30, "fixture should mostly cover the emergence case");
});

test("the model is a function of its inputs, not a table of known answers", () => {
  // Every possible substitution at a site is scored, including ones that were
  // never observed anywhere, and the same arithmetic produces each number.
  const site = 145;
  const wt = HA[site - 1];
  const scores = AA.split("")
    .filter((a) => a !== wt)
    .map((a) => scoreFluSubstitution(flu, site, wt, a));
  assert.equal(scores.length, 19);
  const unseen = scores.filter((s) => s.trainFrequency === 0);
  assert.ok(unseen.length > 0, "expected some never-observed substitutions at this site");
  for (const s of unseen) {
    assert.ok(Number.isFinite(s.score), `${s.label} has no score`);
  }
  // And it varies: a constant would mean the features are being ignored.
  const distinct = new Set(unseen.map((s) => s.score.toFixed(9)));
  assert.ok(distinct.size > 1, "unseen substitutions all received the same score");
});

test("the router sends each pathogen to its own reference", () => {
  const spikeMutant = mutate(spike.reference.sequence, [[484, "A"], [614, "G"]]);
  const haMutant = mutate(HA, [[145, "K"], [158, "G"]]);
  const [a] = routeRecords(fasta("s", spikeMutant), REFS);
  const [b] = routeRecords(fasta("h", haMutant), REFS);
  assert.equal(a.pathogen, "sars2");
  assert.equal(b.pathogen, "influenza");
  assert.ok(a.match > 0.9 && b.match > 0.9, `${a.match} ${b.match}`);
  // Each is far from the other reference.
  assert.ok(a.scores.influenza < 0.05, `spike vs HA ${a.scores.influenza}`);
  assert.ok(b.scores.sars2 < 0.05, `HA vs spike ${b.scores.sars2}`);
});

test("unrelated proteins are refused instead of being scored", () => {
  // The failure this guards against: the spike scorer used to accept any
  // protein, align it badly and rank hundreds of phantom mutations.
  let seed = 7;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const random = Array.from({ length: 600 }, () => AA[Math.floor(rnd() * 20)]).join("");
  const [r] = routeRecords(fasta("random", random), REFS);
  assert.equal(r.pathogen, null);
  assert.ok(r.match < 0.02, `random protein matched ${r.match}`);
  assert.throws(() => chooseRouting([r]), /do not match a supported pathogen/);

  // A different influenza subtype shares too little to be trusted.
  const poly = "MKAILVVLLYTFATANADTLCIGYHANNSTDTVDTVLEKNVTVTHSVNLLEDSHNGKLCRLKGIAPLQLGKCNIAGWLLGNPECDPLLPVRSWSYIVETPNSENGICYPGDFIDYEELREQLSSVSSFERFEIFPKTSSWPNHDSNKGVTAACPHAGAKSFYKNLIWLVKKGNSYPKLSKSYINDKGKEVLVLWGIHHPSTSADQQSLYQNADTYVFVGSSRYSKKFKPEIAIRPKVRDQEGRMNYYWTLVEPGDKITFEATGNLVVPRYAFAMERNAGSGIIISDTPVHDCNTTCQTPKGAINTSLPFQNIHPITIGKCPKYVKSTKLRLATGLRNIPSIQSR";
  const [p] = routeRecords(fasta("h1", poly), REFS);
  assert.equal(p.pathogen, null, `an H1 HA was accepted with match ${p.match}`);
});

test("a file must be about one pathogen", () => {
  const mixed =
    fasta("s", mutate(spike.reference.sequence, [[484, "A"]])) +
    fasta("h", mutate(HA, [[145, "K"]]));
  assert.throws(() => chooseRouting(routeRecords(mixed, REFS)), /mixes SARS-CoV-2 spike and influenza/);
  // Records that match nothing are reported, not silently dropped.
  const partial =
    fasta("h", mutate(HA, [[145, "K"]])) + fasta("noise", "MKKLLPPQQRRSSTTVVWWYYMKKLLPPQQRRSSTTVV");
  const r = chooseRouting(routeRecords(partial, REFS));
  assert.equal(r.pathogen, "influenza");
  assert.equal(r.records.length, 1);
  assert.equal(r.unmatched.length, 1);
  assert.equal(r.unmatched[0].id, "noise");
});

test("nucleotide influenza input is translated and routed", () => {
  const codon = {
    M: "ATG", F: "TTT", V: "GTT", L: "CTT", S: "TCT", Q: "CAA", C: "TGT", N: "AAT",
    T: "ACT", R: "CGT", P: "CCT", A: "GCT", Y: "TAT", D: "GAT", K: "AAA", G: "GGT",
    I: "ATT", H: "CAT", E: "GAA", W: "TGG",
  };
  const dna = [...HA.slice(0, 200)].map((a) => codon[a]).join("");
  const [r] = routeRecords(fasta("ha_cds", "GG" + dna), REFS); // frame 2
  assert.equal(r.kind, "nucleotide");
  assert.equal(r.pathogen, "influenza");
  assert.equal(r.frame, 2);
  assert.ok(r.sequence.startsWith(HA.slice(0, 60)), r.sequence.slice(0, 60));
});

test("a full influenza upload is analysed end to end", () => {
  // Pick one substitution of each kind from the fixture, so the check does not
  // depend on any mutation chosen by hand.
  const seenOnce = fixture.cases.find((c) => c.rare && c.features[5] > Math.log10(1e-4) + 1e-9);
  const established = fixture.cases.find((c) => !c.rare);
  assert.ok(seenOnce && established);

  const changes = [seenOnce, established].map((c) => [c.site, c.to]);
  const text = fasta("variant", mutate(HA, changes)) + fasta("wildtype", HA);
  const [chosen] = [chooseRouting(routeRecords(text, REFS))];
  assert.equal(chosen.pathogen, "influenza");
  const out = analyseFlu(flu, chosen.records);
  assert.equal(out.length, 2);
  assert.equal(out[1].mutations.length, 0, "wild type has no substitutions");

  const labels = out[0].mutations.map((m) => m.label);
  assert.ok(labels.includes(`${seenOnce.from}${seenOnce.site}${seenOnce.to}`), labels.join());
  assert.ok(labels.includes(`${established.from}${established.site}${established.to}`));
  assert.equal(
    out[0].threats + out[0].notFlagged + out[0].notApplicable,
    out[0].mutations.length,
  );
  // The already-circulating substitution is reported as outside the question.
  const est = out[0].mutations.find((m) => m.site === established.site);
  assert.equal(est.applicable, false);
  assert.equal(est.score, null);
});

test("a deletion does not turn the rest of the protein into phantom mutations", () => {
  const q = HA.slice(0, 130) + HA.slice(133);
  const [rec] = routeRecords(fasta("del", q), REFS);
  const [out] = analyseFlu(flu, [rec]);
  assert.equal(out.indels.filter((m) => m.kind === "deletion").length, 3);
  assert.ok(out.mutations.length <= 2, `${out.mutations.length} phantom substitutions`);
});

test("containment is high for a mutant and negligible for a stranger", () => {
  const ref = REFS[1];
  assert.equal(containment(HA, ref), 1);
  assert.ok(containment(mutate(HA, [[100, "W"]]), ref) > 0.97);
  assert.ok(containment(spike.reference.sequence.slice(0, 500), ref) < 0.01);
});

test("cautions fire for diverged, partial and ambiguous input, and only then", async () => {
  const { inputWarnings, MIN_IDENTITY } = await import("../lib/engine/router.ts");
  const ref = { label: "SARS-CoV-2 spike", length: 1273 };
  const clean = { id: "ok", ambiguous: 0 };

  // A variant of concern differs in a few percent of positions: no noise.
  assert.deepEqual(inputWarnings(clean, 0.97, 0, ref), []);
  assert.deepEqual(inputWarnings(clean, 1, 3, ref), []);
  assert.ok(MIN_IDENTITY > 0.9 && MIN_IDENTITY < 1);

  const far = inputWarnings(clean, 0.8, 0, ref);
  assert.equal(far.length, 1);
  assert.match(far[0], /80\.0% identical/);
  assert.match(far[0], /unreliable/);

  // A fragment is flagged once the missing part exceeds a fifth of the protein.
  assert.equal(inputWarnings(clean, 0.99, 254, ref).length, 0);
  const partial = inputWarnings(clean, 0.99, 1072, ref);
  assert.equal(partial.length, 1);
  assert.match(partial[0], /only part of the protein/);

  const amb = inputWarnings({ id: "x", ambiguous: 40 }, 0.99, 40, ref);
  assert.equal(amb.length, 1);
  assert.match(amb[0], /40 ambiguous residues/);
  assert.match(inputWarnings({ id: "x", ambiguous: 1 }, 0.99, 0, ref)[0], /1 ambiguous residue /);
});
