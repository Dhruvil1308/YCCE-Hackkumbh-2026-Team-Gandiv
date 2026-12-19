import test from "node:test";
import assert from "node:assert/strict";

import { loadBundle } from "../lib/engine/bundle.ts";
import { conservedSites } from "../lib/engine/conserved.ts";
import { runAnalysis } from "../lib/engine/analysis.ts";
import { sarsExample } from "../lib/engine/examples.ts";
import { targetReport, variantOverlap } from "../lib/engine/targets.ts";

const sars = loadBundle();
const report = targetReport(sars, { top: 30 });

test("the report is the conserved-site ranking, reshaped and not re-scored", () => {
  const ranked = conservedSites(sars);
  assert.equal(report.ranked, ranked.length);
  assert.equal(report.topTenth, Math.round(ranked.length * 0.1));
  report.sites.forEach((s, i) => {
    assert.equal(s.rank, i + 1);
    assert.equal(s.site, ranked[i].site);
    assert.ok(Math.abs(s.score - ranked[i].score) < 1e-3);
  });
  for (let i = 1; i < report.sites.length; i++) assert.ok(report.sites[i - 1].score >= report.sites[i].score);
});

test("it is deterministic: the same models give the same report twice", () => {
  assert.deepEqual(targetReport(sars, { top: 30 }), report);
});

test("patches are contiguous runs of the best sites, ordered by mean score", () => {
  assert.ok(report.patches.length > 0);
  const best = new Set(report.topTenthSites.concat(conservedSites(sars).slice(0, 120).map((s) => s.site)));
  for (const p of report.patches) {
    assert.ok(p.to >= p.from && p.length === p.to - p.from + 1);
    assert.ok(p.sites.every((s) => best.has(s)));
  }
  for (let i = 1; i < report.patches.length; i++) assert.ok(report.patches[i - 1].mean >= report.patches[i].mean);
});

test("bar ranges bracket every reported site", () => {
  for (const s of report.sites) {
    for (const k of ["constraint", "escapability", "accessibility", "drift"]) {
      const [lo, hi] = report.ranges[k];
      assert.ok(s[k] >= lo - 1e-3 && s[k] <= hi + 1e-3, `${k} of ${s.site} outside its range`);
    }
  }
});

test("the ectodomain-only ranking never offers the signal peptide or the tail", () => {
  for (const s of report.sites) assert.ok(s.site >= 14 && s.site <= 1197);
  assert.ok(report.topTenthSites.every((s) => s >= 14 && s <= 1197));
});

test("variant overlap flags exactly the substitutions that sit on a best-tenth site", () => {
  const top = report.topTenthSites[0];
  const off = [...Array(1273).keys()].map((i) => i + 1).find((s) => !report.topTenthSites.includes(s));
  const o = variantOverlap(sars, [{ site: top, label: `X${top}Y` }, { site: off, label: `X${off}Y` }], report.topTenthSites);
  assert.equal(o.substitutions, 2);
  assert.equal(o.onTopSites, 1);
  assert.equal(o.onTopTenth[0].site, top);
  assert.ok(o.onTopTenth[0].rank >= 1 && o.onTopTenth[0].rank <= report.topTenth);
  assert.equal(variantOverlap(sars, [], report.topTenthSites).onTopSites, 0);
});

test("overlap on a real worked example agrees with the analysis it is built on", () => {
  const { fasta } = sarsExample(sars);
  const result = runAnalysis({ sars, flu: null }, fasta, undefined);
  assert.equal(result.pathogen, "sars2");
  const muts = result.records.flatMap((r) => r.mutations).map((m) => ({ site: m.site, label: m.label }));
  const o = variantOverlap(sars, muts, report.topTenthSites);
  assert.equal(o.substitutions, muts.length);
  const tenth = new Set(report.topTenthSites);
  assert.equal(o.onTopSites, muts.filter((m) => tenth.has(m.site)).length);
});
