import { execFileSync } from "node:child_process";
import { cpus, platform, tmpdir, totalmem } from "node:os";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { sha256, unitCount, browserCount, summary } from "./verification.mjs";

const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const commit = git("rev-parse", "HEAD");
const tags = git("tag", "--points-at", commit).split("\n").filter(Boolean);
const sandbox = mkdtempSync(join(tmpdir(), "pathoshield-verify-"));
const checkout = join(sandbox, "checkout");
const archive = "PathoShield-demo.zip";
const results = join(sandbox, "browser.json");
const env = { ...process.env, NEXT_TELEMETRY_DISABLED: "1" };
if (!env.CHROME_CHANNEL && existsSync("/usr/bin/google-chrome"))
  env.CHROME_CHANNEL = "chrome";
function node(args, capture = false, extra = {}) {
  return execFileSync(process.execPath, args, {
    cwd: checkout,
    env: { ...env, ...extra },
    encoding: "utf8",
    stdio: ["ignore", capture ? "pipe" : "inherit", "inherit"],
  });
}

async function measureFormatCheck() {
  const { sample, inspectFasta } = await import(
    pathToFileURL(join(checkout, "lib/workspace.ts"))
  );
  const file = join(sandbox, "example.fa");
  writeFileSync(file, sample);
  const cold = [],
    warm = [];
  function verify(counts) {
    if (
      counts.records !== 2 ||
      counts.total !== 28 ||
      counts.shortest !== 12 ||
      counts.longest !== 16
    )
      throw Error("Synthetic format check mismatch");
  }
  for (let i = 0; i < 5; i++) {
    const start = performance.now();
    const output = node(["scripts/inspect.mjs", file], true);
    cold.push(performance.now() - start);
    verify(JSON.parse(output));
  }
  verify(inspectFasta(sample));
  for (let i = 0; i < 101; i++) {
    const start = performance.now();
    const counts = inspectFasta(sample);
    warm.push(performance.now() - start);
    verify(counts);
  }
  return {
    fixture: "Built-in synthetic two-record example",
    bytes: Buffer.byteLength(sample),
    coldCli: summary(cold),
    warmInMemory: summary(warm),
  };
}

try {
  console.log("Verifying local commit " + commit);
  if (git("status", "--porcelain"))
    console.warn("Uncommitted files are excluded. This run covers HEAD only.");
  git("clone", "--quiet", "--no-hardlinks", "--no-checkout", ".", checkout);
  git("-C", checkout, "checkout", "--quiet", "--detach", commit);
  if (git("-C", checkout, "rev-parse", "HEAD") !== commit)
    throw Error("Checkout does not match requested revision");
  // Run the same locked installation as a reviewer in a clean directory.
  if (!process.env.npm_execpath) throw Error("Run with npm run verify:demo");
  node([
    process.env.npm_execpath,
    "ci",
    "--no-audit",
    "--no-fund",
    "--prefer-offline",
  ]);
  node(["node_modules/typescript/bin/tsc", "--noEmit"]);
  const tap = node(["--test", "--test-reporter=tap", "tests/*.test.mjs"], true);
  const unitTests = unitCount(tap);
  console.log(
    "Passed " + unitTests + " unit tests. Building the portable app.",
  );
  node(["scripts/package-demo.mjs"]);
  const zip = join(checkout, "release", archive);
  const digest = sha256(zip);
  node(["scripts/check-demo.mjs"], false, {
    DEMO_RESULTS: results,
    EXPECTED_BUILD_COMMIT: commit,
  });
  const browserTests = browserCount(JSON.parse(readFileSync(results, "utf8")));
  if (sha256(zip) !== digest)
    throw Error("The tested archive changed during verification.");
  const benchmark = await measureFormatCheck();
  const evidence = join(checkout, "lib/evidence.ts");
  const weekly = join(checkout, "dataset/india-weekly.csv");
  const report = {
    project: "PathoShield AI",
    track: "MED-02",
    commit,
    tags,
    verifiedAt: new Date().toISOString(),
    runtime: {
      node: process.version,
      platform: platform(),
      cpu: cpus()[0]?.model,
      ramGiB: +(totalmem() / 2 ** 30).toFixed(1),
      browserChannel: env.CHROME_CHANNEL || "chromium",
    },
    files: {
      archive,
      archiveSha256: digest,
      lockSha256: sha256(join(checkout, "package-lock.json")),
      evidenceSha256: sha256(evidence),
      evidenceBytes: readFileSync(evidence).length,
      weeklyCsvSha256: sha256(weekly),
      weeklyCsvBytes: readFileSync(weekly).length,
    },
    softwareChecks: {
      typescript: true,
      unitTests,
      browserTests,
      externalBrowserRequestsBlocked: true,
      physicalAirplaneModeTested: false,
    },
    benchmark,
    competition: {
      scoringGateMet: false,
      auroc: null,
      recall: null,
      blindEvaluation: false,
      mechanisticKinetics: false,
    },
  };
  const base = join("release", "verification");
  mkdirSync(base, { recursive: true });
  const destination = mkdtempSync(join(base, commit.slice(0, 10) + "-"));
  copyFileSync(zip, join(destination, archive));
  if (sha256(join(destination, archive)) !== digest)
    throw Error("Copied ZIP checksum mismatch.");
  writeFileSync(
    join(destination, "verification.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  writeFileSync(
    join(destination, "SHA256SUMS"),
    digest + "  " + archive + "\n",
  );
  const details = [
    "## Software verification record",
    "",
    "Tested commit `" + commit + "` on " + report.verifiedAt + ".",
    "Local tags at verification time — " +
      (tags.join(", ") || "none") +
      ". This is a test record. Submission freeze requires a separate decision.",
    "",
    "The clean install, TypeScript check, " +
      unitTests +
      " unit tests and " +
      browserTests +
      " portable browser tests passed. Browser requests outside the local demo were blocked.",
    "",
    "The synthetic format check took " +
      benchmark.coldCli.medianMs.toFixed(2) +
      " ms median for five fresh CLI processes with file I/O. The median for 101 in-memory checks was " +
      (benchmark.warmInMemory.medianMs * 1000).toFixed(2) +
      " microseconds. These times apply only to the two-record example.",
    "",
    "WHO CSV (`dataset/india-weekly.csv`, " +
      report.files.weeklyCsvBytes +
      " bytes) SHA-256 — `" +
      report.files.weeklyCsvSha256 +
      "`.",
    "",
    "Verified ZIP SHA-256 — `" + digest + "`.",
    "",
    "**No predictive benchmark was run.** This record does not establish MED-02 eligibility.",
  ].join("\n");
  writeFileSync(join(destination, "VERIFICATION.md"), details + "\n");
  copyFileSync(
    join(checkout, "EVAL_REPORT.md"),
    join(destination, "EVAL_REPORT.md"),
  );
  console.log(details + "\n\nSaved in " + destination);
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}
