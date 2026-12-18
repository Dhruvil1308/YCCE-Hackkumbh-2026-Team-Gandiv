// Measure what EVAL_REPORT.md section 5 reports, and write it to a file so the
// report cites a measurement instead of a recollection.
//
//   npm run build && npm run measure
//
// Writes docs/runtime-measurements.json. Takes about a minute. Needs a
// production build, because that is what runs on stage.
//
// What is measured:
//   - hardware: CPU, cores, RAM, GPU
//   - the command-line path (npm run analyse): wall time for a whole process
//     start to finish, the in-process analysis time, and peak memory
//   - the same path with every non-loopback network connection denied, counting
//     any attempt (evidence short of airplane mode, which must be done by hand)
//   - the live server: time from launch to first response, per-request latency
//     for each pathogen, and peak working set of the server process

import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir, cpus, totalmem, platform, release } from "node:os";
import { join } from "node:path";
import { loadBundle, loadFluBundle } from "../lib/engine/bundle.ts";

const RUNS = 15;
const REQUESTS = 40;
const PORT = 3149;
const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");

const spike = loadBundle().reference.sequence;
const ha = loadFluBundle().reference.sequence;
const mutate = (ref, changes) => {
  const q = ref.split("");
  for (const [site, aa] of changes) q[site - 1] = aa;
  return q.join("");
};
// Fixed substitutions, so the measured input is identical on every machine.
const inputs = {
  sars2: `>measure_spike\n${mutate(spike, [[444, "V"], [447, "L"], [484, "A"], [494, "F"], [501, "Y"], [1100, "W"]])}\n`,
  influenza: `>measure_ha\n${mutate(ha, [[18, "E"], [112, "S"], [145, "K"], [235, "F"], [307, "E"], [478, "T"]])}\n`,
};
const dir = mkdtempSync(join(tmpdir(), "pathoshield-measure-"));
const files = {};
for (const [k, v] of Object.entries(inputs)) {
  files[k] = join(dir, k + ".fa");
  writeFileSync(files[k], v);
}

const sorted = (xs) => [...xs].sort((a, b) => a - b);
const pick = (xs, q) => sorted(xs)[Math.min(xs.length - 1, Math.ceil(q * xs.length) - 1)];
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const summary = (xs) => ({
  n: xs.length, min: round(Math.min(...xs)), median: round(pick(xs, 0.5)),
  p95: round(pick(xs, 0.95)), max: round(Math.max(...xs)),
});

function ps(command) {
  const r = spawnSync("powershell", ["-NoProfile", "-Command", command], { encoding: "utf8" });
  return (r.stdout || "").trim();
}

// ---- how busy was the machine? ----------------------------------------------------
// Timings from a loaded machine are pessimistic, so the load at the start is
// recorded with the result instead of being left for the reader to guess.
const load = [];
for (let i = 0; i < 3; i++) {
  load.push(Number(ps("(Get-CimInstance Win32_Processor | Measure-Object -Property LoadPercentage -Average).Average")));
  await new Promise((r) => setTimeout(r, 1000));
}

// ---- hardware -----------------------------------------------------------------
const cpu = cpus();
let gpu = null;
const smi = spawnSync("nvidia-smi", ["--query-gpu=name,memory.total", "--format=csv,noheader"], { encoding: "utf8" });
if (smi.status === 0) gpu = smi.stdout.trim().split("\n")[0];
const hardware = {
  os: `${platform()} ${release()}`,
  cpu: cpu[0].model.trim(),
  logicalCores: cpu.length,
  ramGiB: round(totalmem() / 2 ** 30, 1),
  gpu,
  gpuUsedForScoring: false,
  backgroundCpuPercentBefore: round(load.reduce((a, b) => a + b, 0) / load.length, 0),
  node: process.version,
};

// ---- command-line path ------------------------------------------------------------
function cliRun(file, extraNode = [], env = {}) {
  const t = performance.now();
  const r = spawnSync(process.execPath, [...extraNode, "scripts/analyse.mjs", file, "--json"], {
    encoding: "utf8", cwd: root, env: { ...process.env, ...env },
  });
  const wall = performance.now() - t;
  if (r.status !== 0) throw new Error(`analyse failed: ${r.stderr}`);
  const d = JSON.parse(r.stdout);
  return { wall, inProcess: d.runtime.elapsedMs, rss: d.runtime.maxRssKiB, d };
}

const cli = {};
for (const path of ["sars2", "influenza"]) {
  cliRun(files[path]); // warm the disk cache, not counted
  const runs = Array.from({ length: RUNS }, () => cliRun(files[path]));
  cli[path] = {
    wallClockMs: summary(runs.map((r) => r.wall)),
    inProcessMs: summary(runs.map((r) => r.inProcess)),
    peakMemoryMiB: round(Math.max(...runs.map((r) => r.rss)) / 1024),
    mutationsScored: runs[0].d.records[0].mutations.length,
    ...(path === "sars2"
      ? {
          // The response of the curves to the two parameters the track names,
          // for this exact fixed input, so the report can cite it.
          kinetics: {
            affinityFold: runs[0].d.affinity.fold,
            r0: Object.fromEntries(runs[0].d.organs.map((o) => [o.organ, o.r0])),
            sensitivity: runs[0].d.sensitivity,
          },
        }
      : {}),
  };
}

// ---- no-network run --------------------------------------------------------------------
const offline = {};
for (const path of ["sars2", "influenza"]) {
  const log = join(dir, `net_${path}.json`);
  const r = cliRun(files[path], ["--require", "./scripts/deny-network.cjs"], { DENY_NETWORK_LOG: log });
  const attempts = JSON.parse(readFileSync(log, "utf8")).attempts;
  offline[path] = { completed: true, outboundAttempts: attempts.length, attempts, pathogen: r.d.pathogen };
}

// ---- live server -------------------------------------------------------------------------------
async function server() {
  const t0 = performance.now();
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(PORT), "-H", "127.0.0.1"],
    { cwd: root, stdio: "ignore" });
  const base = `http://127.0.0.1:${PORT}`;
  let coldStartMs = null;
  for (let i = 0; i < 200; i++) {
    try {
      const r = await fetch(base + "/predict");
      if (r.ok) { coldStartMs = performance.now() - t0; break; }
    } catch { /* not listening yet */ }
    await new Promise((res) => setTimeout(res, 50));
  }
  if (coldStartMs === null) { child.kill(); throw new Error("server did not start"); }

  const post = async (fasta) => {
    const t = performance.now();
    const r = await fetch(base + "/api/analyse", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ fasta }),
    });
    await r.json();
    return { ms: performance.now() - t, ok: r.ok };
  };
  const out = { coldStartMs: round(coldStartMs, 0) };
  // The very first analysis loads the model bundles, so it is reported apart
  // from the steady state rather than hidden in an average.
  for (const path of ["sars2", "influenza"]) {
    const first = await post(inputs[path]);
    const rest = [];
    for (let i = 0; i < REQUESTS; i++) rest.push((await post(inputs[path])).ms);
    out[path] = { firstRequestMs: round(first.ms), steadyState: summary(rest) };
  }
  // The server forks a worker; report the largest peak across the process tree.
  const peaks = ps(`Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -match 'next' -and $_.CommandLine -match '${PORT}' } | ForEach-Object { (Get-Process -Id $_.ProcessId).PeakWorkingSet64 }`)
    .split(/\s+/).map(Number).filter(Boolean);
  out.peakWorkingSetMiB = peaks.length ? round(Math.max(...peaks) / 2 ** 20) : null;
  child.kill();
  return out;
}

const live = await server();

const result = {
  measuredAt: new Date().toISOString(),
  hardware,
  runs: RUNS,
  requests: REQUESTS,
  inputs: { sars2: "6 fixed substitutions in spike", influenza: "6 fixed substitutions in HA" },
  commandLine: cli,
  noNetwork: offline,
  liveServer: live,
  notes: [
    "wallClockMs includes starting Node and loading the model bundle for each run.",
    "airplane mode was not tested; noNetwork denies outbound sockets and DNS inside Node only.",
    "no GPU is used for scoring: ESM2 output is precomputed and cached.",
  ],
};
writeFileSync(join(root, "docs", "runtime-measurements.json"), JSON.stringify(result, null, 2) + "\n");
console.log(JSON.stringify(result, null, 2));
