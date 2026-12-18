import test from "node:test";
import assert from "node:assert/strict";

import { loadBundle } from "../lib/engine/bundle.ts";
import { analyseFasta } from "../lib/engine/escape.ts";
import { organEntry, affinityFoldChange, TRANSPORT } from "../lib/engine/tropism.ts";
import { simulate, sensitivity, DEFAULTS } from "../lib/engine/ode.ts";

const bundle = loadBundle();
const REF = bundle.reference.sequence;

function variant(changes) {
  const q = REF.split("");
  for (const [site, aa] of changes) q[site - 1] = aa;
  return q.join("");
}

function analyse(changes) {
  const [res] = analyseFasta(bundle, ">v\n" + variant(changes) + "\n");
  return res;
}

const wildtype = organEntry(bundle, []);

test("organ entry is built from measured expression, not assigned", () => {
  const organs = wildtype;
  assert.deepEqual(
    organs.map((o) => o.organ),
    ["nasal", "lung", "gut", "cns", "liver"],
  );
  for (const o of organs) {
    assert.ok(o.receptor >= 0 && o.receptor <= 1, `${o.organ} receptor ${o.receptor}`);
    assert.ok(o.entry > 0, `${o.organ} entry ${o.entry}`);
    assert.ok(Number.isFinite(o.expression.ACE2));
  }
  const shares = organs.reduce((s, o) => s + o.share, 0);
  assert.ok(Math.abs(shares - 1) < 1e-9, `shares sum to ${shares}`);

  // The nasal compartment must be flagged as a proxy: HPA publishes no nasal
  // tissue, and claiming otherwise would misrepresent the source.
  assert.equal(organs.find((o) => o.organ === "nasal").proxy, true);
  assert.equal(organs.find((o) => o.organ === "lung").proxy, false);

  // Gut carries by far the most ACE2 transcript, and the model must reflect
  // the data rather than the clinical stereotype.
  const gut = organs.find((o) => o.organ === "gut");
  const lung = organs.find((o) => o.organ === "lung");
  assert.ok(gut.expression.ACE2 > lung.expression.ACE2 * 10);
});

test("ACE2 affinity change comes from measured DMS, not from the site number", () => {
  // N501Y is the canonical affinity-increasing substitution.
  const up = analyse([[501, "Y"]]);
  const upFold = affinityFoldChange(up.mutations);
  assert.equal(upFold.measured, 1, "N501Y should have a DMS measurement");
  assert.ok(upFold.fold > 1, `N501Y should raise affinity, got ${upFold.fold}`);

  // A substitution outside the DMS construct contributes nothing rather than
  // being invented.
  const outside = analyse([[1100, "W"]]);
  const outFold = affinityFoldChange(outside.mutations);
  assert.equal(outFold.measured, 0);
  assert.equal(outFold.fold, 1);
});

test("raising receptor affinity raises entry in every compartment", () => {
  const up = organEntry(bundle, analyse([[501, "Y"]]).mutations);
  for (let i = 0; i < up.length; i++) {
    assert.ok(
      up[i].entry > wildtype[i].entry,
      `${up[i].organ}: ${up[i].entry} should exceed ${wildtype[i].entry}`,
    );
  }
});

test("the simulation is well formed and conservative", () => {
  const tr = simulate(wildtype);
  assert.equal(tr.time.length, DEFAULTS.days + 1);
  for (const o of wildtype) {
    const load = tr.load[o.organ];
    const target = tr.target[o.organ];
    assert.equal(load.length, DEFAULTS.days + 1);
    for (const v of load) assert.ok(Number.isFinite(v) && v >= 0, `load ${v}`);
    // Target cells are consumed, never created.
    for (let i = 1; i < target.length; i++) {
      assert.ok(target[i] <= target[i - 1] + 1e-12, `${o.organ} target rose`);
      assert.ok(target[i] >= 0, `${o.organ} target negative`);
    }
    assert.ok(tr.r0[o.organ] > 0);
  }
  for (const a of tr.antibody) assert.ok(a >= 0 && a <= 1, `antibody ${a}`);
  // Antibody is driven by infection, so it must rise from zero.
  assert.equal(tr.antibody[0], 0);
  assert.ok(tr.antibody[tr.antibody.length - 1] > 0.1);
});

test("the seeded compartment infects the ones it drains into", () => {
  const tr = simulate(wildtype, { seedOrgan: "nasal" });
  // Nasal drains to lung, so lung must become infected without its own seed.
  assert.ok(tr.burden.lung > 0, "lung never seeded from nasal");
  const names = new Set(TRANSPORT.map((t) => `${t.from}->${t.to}`));
  assert.ok(names.has("nasal->lung"));
});

test("curves react quantitatively to receptor affinity", () => {
  // This is the track's hard constraint: a model whose organ curves do not
  // move when receptor affinity moves fails the kinetics check outright.
  const probe = sensitivity(wildtype).find((s) => s.parameter === "affinityScale");
  assert.ok(probe, "affinityScale probe missing");
  assert.ok(
    Math.abs(probe.totalPercentChange) > 5,
    `doubling affinity changed total burden by only ${probe.totalPercentChange}%`,
  );
  assert.ok(
    Math.abs(probe.meanPeakDayShift) > 0.5,
    `peak timing barely moved: ${probe.meanPeakDayShift} d`,
  );
  // Higher affinity must bring peaks forward, not push them back.
  assert.ok(probe.meanPeakDayShift < 0, "higher affinity delayed the peak");
  // The response must differ by organ, or it is a global rescale rather than
  // a mechanistic result.
  const spread = probe.perOrgan.map((o) => o.percentChange);
  assert.ok(
    Math.max(...spread) - Math.min(...spread) > 5,
    `every organ responded identically: ${spread.join(", ")}`,
  );
});

test("curves react quantitatively to neutralisation", () => {
  const probe = sensitivity(wildtype).find((s) => s.parameter === "kNeut");
  assert.ok(
    probe.totalPercentChange < -5,
    `doubling neutralisation changed burden by ${probe.totalPercentChange}%`,
  );
  // Stronger neutralisation must lower every organ's burden.
  for (const o of probe.perOrgan) {
    assert.ok(o.percentChange <= 0.01, `${o.organ} burden rose under neutralisation`);
  }
  assert.ok(probe.meanPeakDayShift > 0, "neutralisation should delay the peak");
});

test("compartments near the R0 threshold respond most", () => {
  // An emergent property worth asserting: a compartment that barely sustains
  // infection is the one a change in entry rate moves most. If this inverted,
  // the coupling would be cosmetic.
  const tr = simulate(wildtype);
  const probe = sensitivity(wildtype).find((s) => s.parameter === "affinityScale");
  const byOrgan = Object.fromEntries(probe.perOrgan.map((o) => [o.organ, o.percentChange]));
  const sorted = [...wildtype].sort((a, b) => tr.r0[a.organ] - tr.r0[b.organ]);
  const lowest = sorted[0].organ;
  const highest = sorted[sorted.length - 1].organ;
  assert.ok(
    byOrgan[lowest] > byOrgan[highest],
    `${lowest} (R0 ${tr.r0[lowest].toFixed(2)}) changed ${byOrgan[lowest].toFixed(1)}% but ` +
      `${highest} (R0 ${tr.r0[highest].toFixed(2)}) changed ${byOrgan[highest].toFixed(1)}%`,
  );
});

test("the same input always gives the same curves", () => {
  // Fixed-step RK4 and no sampling anywhere, so a stage run is reproducible.
  const a = simulate(wildtype);
  const b = simulate(wildtype);
  for (const o of wildtype) {
    assert.deepEqual(a.load[o.organ], b.load[o.organ]);
    assert.equal(a.peak[o.organ].day, b.peak[o.organ].day);
  }
});
