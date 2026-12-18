import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { loadBundle, loadFluBundle } from "../lib/engine/bundle.ts";

// The CLI is the fallback if the UI fails on stage and the command the report
// names for reproducing a result, so it is tested as a user would run it.

const spike = loadBundle().reference.sequence;
const ha = loadFluBundle().reference.sequence;
const dir = mkdtempSync(join(tmpdir(), "pathoshield-cli-"));

function write(name, text) {
  const p = join(dir, name);
  writeFileSync(p, text);
  return p;
}
const mutate = (ref, changes) => {
  const q = ref.split("");
  for (const [site, aa] of changes) q[site - 1] = aa;
  return q.join("");
};
const run = (...args) =>
  spawnSync(process.execPath, ["scripts/analyse.mjs", ...args], {
    encoding: "utf8",
    cwd: new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1"),
  });

test("a SARS-CoV-2 file is analysed end to end with no server", () => {
  const f = write("spike.fa", `>mutant\n${mutate(spike, [[484, "A"], [501, "Y"], [1100, "W"]])}\n`);
  const r = run(f, "--json");
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  assert.equal(d.pathogen, "sars2");
  const labels = d.records[0].mutations.map((m) => m.label);
  for (const want of ["E484A", "N501Y", "T1100W"]) assert.ok(labels.includes(want), labels.join());
  assert.equal(d.organs.length, 5);
  // The track's hard constraint: curves must move when the knobs move. Each
  // knob is checked on the quantity it actually controls. N501Y raises ACE2
  // binding, which puts every organ well above threshold (R0 3 to 7.6), where
  // target cells run out whatever the entry rate. Doubling affinity there
  // barely changes total burden but brings the peak forward by days, so a
  // burden-only check would call a working model broken.
  const aff = d.sensitivity.find((s) => s.doubled === "affinityScale");
  const neut = d.sensitivity.find((s) => s.doubled === "kNeut");
  assert.ok(aff.meanPeakDayShift < -0.5, `affinity peak shift ${aff.meanPeakDayShift}`);
  assert.ok(neut.totalBurdenChangePct < -5, `neutralisation burden ${neut.totalBurdenChangePct}`);
  assert.equal(d.runtime.network, "none used");
});

test("an influenza file is detected and scored", () => {
  const f = write("flu.fa", `>variant\n${mutate(ha, [[18, "E"], [307, "E"]])}\n`);
  const r = run(f, "--json");
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  assert.equal(d.pathogen, "influenza");
  assert.deepEqual(
    d.records[0].mutations.map((m) => m.label).sort(),
    ["K18E", "D307E"].sort(),
  );
  assert.deepEqual(d.notModelled, ["organ tropism", "within-host kinetics", "conserved targets"]);
  assert.equal(d.organs, undefined, "no SARS-CoV-2 organ curves for influenza");
});

test("the same file always gives the same answer", () => {
  const f = write("det.fa", `>variant\n${mutate(ha, [[145, "K"], [158, "G"], [225, "D"]])}\n`);
  const strip = (s) => {
    const d = JSON.parse(s);
    delete d.runtime;
    return JSON.stringify(d);
  };
  assert.equal(strip(run(f, "--json").stdout), strip(run(f, "--json").stdout));
});

test("the default output is a readable table", () => {
  const f = write("table.fa", `>variant\n${mutate(spike, [[484, "A"]])}\n`);
  const r = run(f);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /SARS-CoV-2 spike/);
  assert.match(r.stdout, /E484A/);
  assert.match(r.stdout, /ACE2 affinity change/);
});

test("bad input fails loudly with a non-zero exit code", () => {
  const unrelated = write("bad.fa", ">x\nMKKLLPPQQRRSSTTVVWWYYMKKLLPPQQRRSSTTVV\n");
  let r = run(unrelated);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /do not match a supported pathogen/);

  r = run(join(dir, "missing.fa"));
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Could not open the file/);

  r = run(write("ok.fa", `>v\n${spike}\n`), "--bogus");
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Unknown option/);

  r = run(write("ok2.fa", `>v\n${spike}\n`), "--affinity", "-3");
  assert.equal(r.status, 1);

  r = run();
  assert.equal(r.status, 1);
  assert.match(r.stderr, /Usage/);
});

test("a file mixing both pathogens is refused", () => {
  const f = write("mixed.fa", `>s\n${spike}\n>h\n${ha}\n`);
  const r = run(f);
  assert.equal(r.status, 1);
  assert.match(r.stderr, /mixes SARS-CoV-2 spike and influenza/);
});

test("a heavily diverged sequence is scored but the user is told", () => {
  // The failure this guards: 20% of residues changed used to be scored as a
  // close relative, giving hundreds of confident calls and no caution at all.
  // Changed at RANDOM positions, as a real relative differs. Changing every
  // fifth residue would destroy every 5-mer, leave no homology signal, and be
  // refused by the router instead.
  let seed = 11;
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const q = spike.split("");
  for (let i = 0; i < q.length; i++) if (rnd() < 0.2) q[i] = q[i] === "A" ? "G" : "A";
  const far = run(write("far.fa", `>far\n${q.join("")}\n`), "--json");
  assert.equal(far.status, 0, far.stderr);
  const d = JSON.parse(far.stdout);
  assert.equal(d.pathogen, "sars2");
  assert.ok(d.records[0].mutations.length > 100);
  assert.equal(d.warnings.length, 1);
  assert.match(d.warnings[0], /identical to the SARS-CoV-2 spike reference/);
  assert.match(d.warnings[0], /unreliable/);

  // A clean variant must not be nagged.
  const ok = run(write("near.fa", `>near\n${mutate(spike, [[484, "A"]])}\n`), "--json");
  assert.deepEqual(JSON.parse(ok.stdout).warnings, []);

  // The readable output carries the caution too.
  assert.match(run(write("far2.fa", `>far\n${q.join("")}\n`)).stdout, /^warning: far: only/m);
});

test("a protein fragment is scored and flagged as partial", () => {
  const rbd = mutate(spike, [[484, "A"], [501, "Y"]]).slice(330, 531);
  const r = run(write("rbd.fa", `>rbd\n${rbd}\n`), "--json");
  assert.equal(r.status, 0, r.stderr);
  const d = JSON.parse(r.stdout);
  assert.deepEqual(d.records[0].mutations.map((m) => m.label).sort(), ["E484A", "N501Y"]);
  assert.ok(d.warnings.some((w) => /only part of the protein/.test(w)), d.warnings.join("|"));
});
