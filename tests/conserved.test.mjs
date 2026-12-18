import test from "node:test";
import assert from "node:assert/strict";

import { loadBundle } from "../lib/engine/bundle.ts";
import {
  conservedSites,
  conservedPatches,
  regionOf,
} from "../lib/engine/conserved.ts";

const bundle = loadBundle();
const sites = conservedSites(bundle);
const rank = new Map(sites.map((s, i) => [s.site, i + 1]));
const N = sites.length;

function medianRank(from, to) {
  const rs = [];
  for (let i = from; i <= to; i++) if (rank.has(i)) rs.push(rank.get(i));
  rs.sort((a, b) => a - b);
  return rs.length ? rs[Math.floor(rs.length / 2)] : null;
}

test("the ranking covers the ectodomain and is ordered", () => {
  assert.ok(N > 1000, `only ${N} sites ranked`);
  // Signal peptide and cytoplasmic tail are not antibody targets.
  assert.ok(!rank.has(5), "signal peptide should be excluded");
  assert.ok(!rank.has(1250), "cytoplasmic tail should be excluded");
  for (let i = 1; i < sites.length; i++) {
    assert.ok(sites[i - 1].score >= sites[i].score, "not sorted by score");
  }
  assert.equal(regionOf(820), "fusion peptide");
  assert.equal(regionOf(400), "receptor-binding domain");
});

test("top sites are constrained, low-escape and not already drifting", () => {
  const top = sites.slice(0, 25);
  const all = sites;
  const mean = (xs, f) => xs.reduce((a, b) => a + f(b), 0) / xs.length;

  // Tighter language-model constraint than the protein as a whole.
  assert.ok(
    mean(top, (s) => s.constraint) < mean(all, (s) => s.constraint),
    "top sites are not more constrained than average",
  );
  // The virus's best available escape move at these sites is worse.
  assert.ok(
    mean(top, (s) => s.escapability) < mean(all, (s) => s.escapability),
    "top sites are not lower-escape than average",
  );
  // And they were not already drifting before the cutoff.
  assert.ok(
    mean(top, (s) => s.drift) <= mean(all, (s) => s.drift),
    "top sites were drifting more than average",
  );
});

test("the ranking recovers known broadly-neutralising epitopes", () => {
  // An independent check. Nothing in conservedSites() knows these regions
  // exist; they are named in the literature as pan-sarbecovirus targets. If
  // the ranking were arbitrary they would sit near the middle, around N/2.
  const fusionPeptide = medianRank(816, 834);
  const hr1Core = medianRank(912, 988);

  assert.ok(
    fusionPeptide < N * 0.25,
    `fusion peptide median rank ${fusionPeptide} of ${N}, expected well inside the top quarter`,
  );
  assert.ok(
    hr1Core < N * 0.25,
    `HR1 core median rank ${hr1Core} of ${N}`,
  );

  // The fusion peptide should surface as a contiguous patch, because an
  // immunogen needs a stretch of surface rather than one residue.
  const patches = conservedPatches(sites);
  const coversFusionPeptide = patches.some(
    (p) => p.from <= 827 && p.to >= 818,
  );
  assert.ok(
    coversFusionPeptide,
    "no contiguous patch over the fusion peptide: " +
      patches.slice(0, 6).map((p) => `${p.from}-${p.to}`).join(", "),
  );
});

test("highly variable antibody-escape sites are not offered as targets", () => {
  // E484 and L452 are the textbook escape positions. Recommending them as
  // durable vaccine targets would be the opposite of the intended answer.
  for (const site of [484, 452, 486]) {
    const r = rank.get(site);
    assert.ok(r > N * 0.5, `site ${site} ranked ${r} of ${N}, far too high`);
  }
});

test("patches are contiguous, scored and ordered", () => {
  const patches = conservedPatches(sites, { top: 120, gap: 2, minLength: 3 });
  assert.ok(patches.length > 0);
  for (const p of patches) {
    assert.ok(p.to >= p.from);
    assert.ok(p.sites.length >= 3);
    assert.equal(p.sites[0], p.from);
    assert.equal(p.sites[p.sites.length - 1], p.to);
    for (let i = 1; i < p.sites.length; i++) {
      assert.ok(p.sites[i] - p.sites[i - 1] <= 2, "gap exceeded inside a patch");
    }
  }
  for (let i = 1; i < patches.length; i++) {
    assert.ok(patches[i - 1].mean >= patches[i].mean, "patches not ordered");
  }
});
