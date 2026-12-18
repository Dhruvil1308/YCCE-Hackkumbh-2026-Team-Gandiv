// One command, no server, no browser, no network:
//
//   npm run analyse -- path/to/input.fasta
//
// Runs the same engine modules the live page uses (router, scorers, tropism,
// kinetics, conserved targets) on a FASTA file and prints the result. This is
// the fallback if the UI fails on stage, and the command EVAL_REPORT.md names
// for reproducing a stage result from a frozen commit.
//
// Options:
//   --json              print machine-readable output instead of a table
//   --affinity <x>      receptor-affinity multiplier for the kinetics (default 1)
//   --neut <x>          neutralisation multiplier for the kinetics (default 1)
//
// Nothing here is random, so the same file always gives the same output.

import { readFileSync, statSync } from "node:fs";
import { loadBundle, loadFluBundle } from "../lib/engine/bundle.ts";
import { analyseRecords } from "../lib/engine/escape.ts";
import { analyseFlu } from "../lib/engine/flu.ts";
import { organEntry, affinityFoldChange } from "../lib/engine/tropism.ts";
import { simulate, sensitivity, DEFAULTS } from "../lib/engine/ode.ts";
import { conservedSites, conservedPatches } from "../lib/engine/conserved.ts";
import { chooseRouting, inputWarnings, routeRecords } from "../lib/engine/router.ts";

const MAX_BYTES = 32 * 1024 * 1024;

function parseArgs(argv) {
  const out = { file: null, json: false, affinity: 1, neut: 1 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--json") out.json = true;
    else if (a === "--affinity") out.affinity = Number(argv[++i]);
    else if (a === "--neut") out.neut = Number(argv[++i]);
    else if (a.startsWith("--")) throw new Error(`Unknown option ${a}.`);
    else out.file = a;
  }
  if (!out.file) throw new Error("Usage: npm run analyse -- <file.fasta> [--json] [--affinity x] [--neut x]");
  for (const k of ["affinity", "neut"]) {
    if (!Number.isFinite(out[k]) || out[k] < 0) throw new Error(`--${k} must be a non-negative number.`);
  }
  return out;
}

const pct = (x, d = 1) => (x * 100).toFixed(d) + "%";
const pad = (s, n) => String(s).padEnd(n);

function main() {
  const t0 = performance.now();
  const args = parseArgs(process.argv.slice(2));
  const size = statSync(args.file).size;
  if (size > MAX_BYTES) throw new Error("The file exceeds 32 MiB.");
  const text = readFileSync(args.file, "utf8");

  const sars = loadBundle();
  let flu = null;
  try {
    flu = loadFluBundle();
  } catch {
    flu = null;
  }
  const refs = [
    { id: "sars2", label: "SARS-CoV-2 spike", sequence: sars.reference.sequence },
    ...(flu ? [{ id: "influenza", label: flu.label, sequence: flu.reference.sequence }] : []),
  ];
  const routing = chooseRouting(routeRecords(text, refs));
  const params = { affinityScale: args.affinity, kNeut: args.neut };

  let result;
  if (routing.pathogen === "influenza") {
    const recs = analyseFlu(flu, routing.records);
    result = {
      pathogen: "influenza",
      label: flu.label,
      boundary: flu.boundary,
      flagRate: flu.operating_point.flag_rate,
      records: recs.map((r) => ({
        id: r.record.id,
        identity: r.identity,
        flagged: r.threats,
        notFlagged: r.notFlagged,
        alreadyCirculating: r.notApplicable,
        indels: r.indels.length,
        mutations: r.mutations.map((m) => ({
          label: m.label,
          region: m.region,
          flagged: m.threat,
          applicable: m.applicable,
          percentile: m.percentile,
          score: m.score,
          trainFrequency: m.trainFrequency,
          recentFrequency: m.recentFrequency,
          why: m.why,
        })),
      })),
      notModelled: ["organ tropism", "within-host kinetics", "conserved targets"],
      headline: flu.headline,
    };
  } else {
    const recs = analyseRecords(sars, routing.records);
    const all = recs.flatMap((r) => r.mutations);
    const organs = organEntry(sars, all);
    const trajectory = simulate(organs, params);
    const probes = sensitivity(organs, params);
    const sites = conservedSites(sars);
    result = {
      pathogen: "sars2",
      label: "SARS-CoV-2 spike",
      cutoff: sars.model.cutoff,
      threshold: sars.model.threat_threshold,
      records: recs.map((r) => ({
        id: r.record.id,
        identity: r.identity,
        threats: r.threats,
        decoys: r.decoys,
        indels: r.indels.length,
        mutations: r.mutations.map((m) => ({
          label: m.label,
          threat: m.threat,
          viable: m.viable,
          percentile: m.percentile,
          score: m.score,
          why: m.why,
          viabilityNote: m.viabilityNote,
        })),
      })),
      affinity: affinityFoldChange(all),
      organs: organs.map((o) => ({
        organ: o.organ,
        share: o.share,
        entry: o.entry,
        proxy: o.proxy,
        r0: trajectory.r0[o.organ],
        peakDay: trajectory.peak[o.organ].day,
        peakLog10: trajectory.peak[o.organ].value,
        burden: trajectory.burden[o.organ],
      })),
      sensitivity: probes.map((p) => ({
        doubled: p.parameter,
        totalBurdenChangePct: p.totalPercentChange,
        meanPeakDayShift: p.meanPeakDayShift,
        peakComparableOrgans: p.peakComparableOrgans,
        newlySupercritical: p.newlySupercritical,
      })),
      conservedTop: sites.slice(0, 10).map((s) => ({
        site: s.site, residue: s.residue, region: s.region, score: s.score,
      })),
      conservedPatches: conservedPatches(sites).slice(0, 5).map((p) => ({
        from: p.from, to: p.to, region: p.region, mean: p.mean,
      })),
      headline: sars.headline,
      params,
    };
  }
  const ref = routing.pathogen === "influenza"
    ? { label: flu.label, length: flu.reference.length }
    : { label: "SARS-CoV-2 spike", length: sars.reference.length };
  // The scorers already ran, so rebuild the per-record figures the warnings need.
  result.warnings = routing.records.flatMap((rec, i) => {
    const r = result.records[i];
    return inputWarnings(rec, r.identity, r.indels, ref);
  });
  result.routing = {
    matched: routing.records.map((r) => ({ id: r.id, match: r.match })),
    unmatched: routing.unmatched.map((r) => ({ id: r.id, match: r.match })),
  };
  result.runtime = {
    elapsedMs: Math.round((performance.now() - t0) * 10) / 10,
    // Peak resident set size of this process, in KiB.
    maxRssKiB: process.resourceUsage().maxRSS,
    node: process.version,
    network: "none used",
  };

  if (args.json) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }
  print(result);
}

function print(r) {
  const line = "-".repeat(78);
  console.log(`${r.label}  |  analysed in ${r.runtime.elapsedMs} ms  |  peak memory ${(r.runtime.maxRssKiB / 1024).toFixed(0)} MiB`);
  for (const m of r.routing.matched) console.log(`detected: ${r.label}, ${pct(m.match)} of 5-mers match  (${m.id})`);
  for (const u of r.routing.unmatched) console.log(`skipped (no supported pathogen): ${u.id}`);
  for (const w of r.warnings) console.log(`warning: ${w}`);

  if (r.pathogen === "influenza") {
    for (const rec of r.records) {
      console.log(line);
      console.log(`record ${rec.id}: ${pct(rec.identity)} identity | ${rec.flagged} flagged, ${rec.notFlagged} not flagged, ${rec.alreadyCirculating} already circulating`);
      console.log(`${pad("mutation", 9)}${pad("percentile", 11)}${pad("train freq", 12)}${pad("flag", 6)}region`);
      for (const m of rec.mutations) {
        const p = m.percentile === null ? "n/a" : m.percentile.toFixed(1);
        console.log(`${pad(m.label, 9)}${pad(p, 11)}${pad(pct(m.trainFrequency, 3), 12)}${pad(m.flagged ? "YES" : "", 6)}${m.region ?? ""}`);
      }
    }
    const h = r.headline;
    console.log(line);
    console.log(`Measured on strains collected after ${r.boundary}: AUROC ${h.auroc.toFixed(3)} over all rare substitutions, ${h.hard_auroc.toFixed(3)} over only those already seen in training`);
    console.log(`(random ${h.random_auroc.toFixed(3)} / ${h.hard_random_auroc.toFixed(3)}; a recent-frequency rule scores ${h.hard_recent_rule_auroc.toFixed(3)} on the hard test).`);
    console.log(`Not modelled for influenza: ${r.notModelled.join(", ")}.`);
    return;
  }

  for (const rec of r.records) {
    console.log(line);
    console.log(`record ${rec.id}: ${pct(rec.identity)} identity | ${rec.threats} threats, ${rec.decoys} decoys, ${rec.indels} indels`);
    console.log(`${pad("mutation", 9)}${pad("score", 8)}${pad("percentile", 11)}${pad("call", 8)}viability`);
    for (const m of rec.mutations) {
      console.log(`${pad(m.label, 9)}${pad(m.score.toFixed(2), 8)}${pad(m.percentile.toFixed(1), 11)}${pad(m.threat ? "THREAT" : "decoy", 8)}${m.viable ? "ok" : m.viabilityNote}`);
    }
  }
  console.log(line);
  console.log(`ACE2 affinity change from measured DMS: x${r.affinity.fold.toFixed(3)} (${r.affinity.measured} measured, ${r.affinity.unmeasured} not in the DMS)`);
  console.log(`${pad("organ", 8)}${pad("share", 9)}${pad("R0", 7)}${pad("peak day", 10)}peak log10 load`);
  for (const o of r.organs) {
    console.log(`${pad(o.organ + (o.proxy ? "*" : ""), 8)}${pad(pct(o.share), 9)}${pad(o.r0.toFixed(2), 7)}${pad(o.peakDay.toFixed(1), 10)}${o.peakLog10.toFixed(2)}`);
  }
  console.log("* upper-aerodigestive proxy: the Human Protein Atlas publishes no nasal tissue");
  for (const s of r.sensitivity) {
    const shift = s.meanPeakDayShift === null
      ? "peak shift n/a (no organ has a peak in both runs)"
      : `mean peak shift ${s.meanPeakDayShift >= 0 ? "+" : ""}${s.meanPeakDayShift.toFixed(2)} d over ${s.peakComparableOrgans} organ${s.peakComparableOrgans === 1 ? "" : "s"}`;
    const crossing = s.newlySupercritical.length ? `; ${s.newlySupercritical.join(", ")} become${s.newlySupercritical.length === 1 ? "s" : ""} an outbreak` : "";
    console.log(`doubling ${pad(s.doubled, 14)} -> total burden ${s.totalBurdenChangePct >= 0 ? "+" : ""}${s.totalBurdenChangePct.toFixed(1)}%, ${shift}${crossing}`);
  }
  console.log(line);
  console.log("conserved low-escape targets: " + r.conservedTop.slice(0, 8).map((s) => `${s.residue}${s.site}`).join(", "));
  console.log("patches: " + r.conservedPatches.map((p) => `${p.from}-${p.to}`).join(", "));
  const h = r.headline;
  console.log(line);
  console.log(`Measured on a pre-Omicron temporal holdout (cutoff ${r.cutoff}): AUROC ${h.auroc.toFixed(3)} vs random ${h.random_auroc.toFixed(3)}.`);
}

try {
  main();
} catch (e) {
  console.error(e.code === "ENOENT" ? "Could not open the file." : e.message);
  process.exitCode = 1;
}
