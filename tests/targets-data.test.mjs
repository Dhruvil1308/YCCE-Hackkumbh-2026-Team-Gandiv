// Conserved-target checks against real and bulk data, all read from files:
//
//   tests/data/spike-holdout.csv   878 observed spike substitutions, with
//                                  frequency before and after the 2021-11-01
//                                  cutoff (the development holdout)
//   tests/data/variants-500.csv    500 seeded synthetic variants
//   dataset/test/test.csv + .fa    3,996 influenza H3N2 test strains
//
// Regenerate the first two with: py pipeline/make_target_test_data.py

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import { loadBundle, loadFluBundle } from "../lib/engine/bundle.ts";
import { AnalysisError, runAnalysis } from "../lib/engine/analysis.ts";
import { conservedSites } from "../lib/engine/conserved.ts";
import { targetReport, variantOverlap } from "../lib/engine/targets.ts";

const sars = loadBundle();
const flu = loadFluBundle();
const file = (p) => readFileSync(new URL(p, import.meta.url), "utf8");

function csv(path) {
  const [head, ...lines] = file(path).trim().split(/\r?\n/);
  const cols = head.split(",").map((c) => c.replace(/^"|"$/g, ""));
  return lines.map((l) => {
    // dataset/test/test.csv quotes every field; the generated files do not.
    const cells = l.match(/("([^"]|"")*"|[^,]*)(,|$)/g).map((c) => c.replace(/,$/, "").replace(/^"|"$/g, ""));
    return Object.fromEntries(cols.map((c, i) => [c, cells[i] ?? ""]));
  });
}

const logFact = (() => {
  const t = [0];
  return (n) => {
    for (let i = t.length; i <= n; i++) t.push(t[i - 1] + Math.log(i));
    return t[n];
  };
})();
const logChoose = (n, k) => logFact(n) - logFact(k) - logFact(n - k);
/** P(X <= k): drawing `draw` sites from N when `good` of them are in the best tenth. */
function hypergeometricLower(N, good, draw, k) {
  let p = 0;
  for (let x = 0; x <= k; x++) p += Math.exp(logChoose(good, x) + logChoose(N - good, draw - x) - logChoose(N, draw));
  return p;
}

const ranked = conservedSites(sars);
const N = ranked.length;
const tenth = Math.round(N * 0.1);
const rank = new Map(ranked.map((s, i) => [s.site, i + 1]));
const report = targetReport(sars, { top: 30 });

/* ----------------------------------------------------------------- holdout */

const holdout = csv("./data/spike-holdout.csv").map((r) => ({
  site: Number(r.site),
  aa: r.aa,
  pre: Number(r.pre_frequency),
  post: Number(r.post_frequency),
  spread: r.spread === "1",
}));

test("the holdout file covers the whole task: 878 substitutions, 38 that spread", () => {
  assert.equal(holdout.length, 878);
  assert.equal(holdout.filter((r) => r.spread).length, 38);
  // The label is the task definition: rare before the cutoff, common after.
  for (const r of holdout) assert.equal(r.spread, r.pre < 0.001 && r.post >= 0.05);
});

test("sites that kept changing after the cutoff are rarely the sites ranked most conserved", () => {
  // Activity = total post-cutoff substitution frequency at a site, summed over
  // amino acids. The ranking was built from pre-cutoff drift, language-model
  // constraint, accessibility and escape only, and never saw these numbers.
  const activity = new Map();
  for (const r of holdout) if (rank.has(r.site)) activity.set(r.site, (activity.get(r.site) ?? 0) + r.post);
  const active = [...activity].filter(([, v]) => v > 0).map(([s]) => s);
  const inTenth = active.filter((s) => rank.get(s) <= tenth).length;
  assert.ok(active.length > 300, `expected hundreds of active sites, got ${active.length}`);

  // Chance would put about 10% of active sites in the best tenth. Test it exactly.
  const p = hypergeometricLower(N, tenth, active.length, inTenth);
  assert.ok(p < 0.001, `best tenth holds ${inTenth}/${active.length} active sites (p = ${p.toExponential(2)})`);

  const mass = (pred) => [...activity].reduce((a, [s, v]) => a + (pred(rank.get(s)) ? v : 0), 0);
  const total = mass(() => true);
  assert.ok(mass((r) => r <= tenth) / total < 0.1, "best tenth carries less than its 10% share of post-cutoff change");
});

test("the 38 substitutions that really spread sit mostly on low-ranked sites", () => {
  const ranks = holdout.filter((r) => r.spread && rank.has(r.site)).map((r) => rank.get(r.site)).sort((a, b) => a - b);
  assert.equal(ranks.length, 38);
  assert.ok(ranks[Math.floor(ranks.length / 2)] > N / 2, "median rank of spreading substitutions is past the chance median");
  assert.ok(ranks.filter((r) => r <= tenth).length <= 3, "at most a handful land in the best tenth");
});

test("the best tenth is steadier after the cutoff than the rest, site for site", () => {
  const act = new Map();
  for (const r of holdout) if (rank.has(r.site)) act.set(r.site, (act.get(r.site) ?? 0) + r.post);
  const mean = (pred) => {
    const xs = ranked.filter((s) => pred(rank.get(s.site))).map((s) => act.get(s.site) ?? 0);
    return xs.reduce((a, b) => a + b, 0) / xs.length;
  };
  assert.ok(mean((r) => r <= tenth) < mean((r) => r > tenth));
});

test("every substitution in the holdout can be placed against the ranking without error", () => {
  const inside = holdout.filter((r) => rank.has(r.site));
  assert.ok(inside.length > 800);
  const o = variantOverlap(sars, inside.map((r) => ({ site: r.site, label: `${r.site}${r.aa}` })), report.topTenthSites);
  assert.equal(o.substitutions, inside.length);
  assert.equal(o.onTopSites, inside.filter((r) => rank.get(r.site) <= tenth).length);
});

/* ------------------------------------------------------------ 500 variants */

const variants = csv("./data/variants-500.csv").map((r) => ({
  id: r.variant_id,
  labels: r.substitutions.split(";"),
}));

function fastaOf(labels, id) {
  const seq = sars.reference.sequence.split("");
  for (const l of labels) seq[Number(l.slice(1, -1)) - 1] = l.at(-1);
  const s = seq.join("");
  return `>${id}\n${s.match(/.{1,60}/g).join("\n")}\n`;
}

test("500 synthetic variants: every planted substitution is found and the overlap matches a recount", () => {
  assert.equal(variants.length, 500);
  let planted = 0;
  let onTenth = 0;
  for (let i = 0; i < variants.length; i += 50) {
    const batch = variants.slice(i, i + 50);
    const result = runAnalysis({ sars, flu: null }, batch.map((v) => fastaOf(v.labels, v.id)).join(""), undefined);
    assert.equal(result.pathogen, "sars2");
    assert.equal(result.records.length, batch.length);
    result.records.forEach((rec, j) => {
      const want = batch[j].labels;
      const got = rec.mutations.map((m) => m.label).sort();
      assert.deepEqual(got, [...want].sort(), `${batch[j].id} substitutions`);
      const o = variantOverlap(sars, rec.mutations.map((m) => ({ site: m.site, label: m.label })), report.topTenthSites);
      const expected = want.filter((l) => rank.get(Number(l.slice(1, -1))) <= tenth).length;
      assert.equal(o.onTopSites, expected, `${batch[j].id} overlap`);
      planted += want.length;
      onTenth += expected;
    });
  }
  assert.ok(planted > 6000, `expected thousands of substitutions, planted ${planted}`);
  // Random substitutions land on the best tenth about 10% of the time.
  const share = onTenth / planted;
  assert.ok(share > 0.05 && share < 0.16, `random variants hit the best tenth ${(share * 100).toFixed(1)}% of the time`);
});

test("the same variants give the same overlaps on a second run", () => {
  const sample = variants.slice(0, 50);
  const run = () =>
    runAnalysis({ sars, flu: null }, sample.map((v) => fastaOf(v.labels, v.id)).join(""), undefined)
      .records.map((r) => variantOverlap(sars, r.mutations.map((m) => ({ site: m.site, label: m.label })), report.topTenthSites));
  assert.deepEqual(run(), run());
});

/* ----------------------------------------------- 3,996 influenza test strains */

test("all 3,996 influenza test strains are recognised as influenza, so the spike-only page refuses them", () => {
  const meta = csv("../dataset/test/test.csv");
  assert.equal(meta.length, 3996);
  const records = file("../dataset/test/test.fa").split(/\r?\n(?=>)/).filter(Boolean);
  assert.equal(records.length, 3996);

  let flu_n = 0;
  for (let i = 0; i < records.length; i += 200) {
    const batch = records.slice(i, i + 200).join("\n") + "\n";
    // With the influenza model loaded the router must call every strain influenza,
    // which is exactly the condition POST /api/targets uses to answer 422.
    const result = runAnalysis({ sars, flu }, batch, undefined);
    assert.equal(result.pathogen, "influenza");
    assert.equal(result.routing.unmatched.length, 0, "no strain is left unrouted");
    flu_n += result.routing.matched.length;
  }
  assert.equal(flu_n, 3996);
});

test("without the influenza model, influenza strains are refused as unsupported, never scored as spike", () => {
  const records = file("../dataset/test/test.fa").split(/\r?\n(?=>)/).filter(Boolean);
  for (const start of [0, 1000, 2000, 3000, 3900]) {
    const batch = records.slice(start, start + 60).join("\n") + "\n";
    assert.throws(() => runAnalysis({ sars, flu: null }, batch, undefined), AnalysisError);
  }
});
