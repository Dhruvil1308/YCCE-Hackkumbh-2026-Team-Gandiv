import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

export function sha256(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

// A green process exit alone can also mean skipped tests or a successful retry.
export function verifyCounts(name, passed, total) {
  if (!Number.isSafeInteger(total) || total <= 0 || passed !== total)
    throw Error(
      `${name} suite incomplete (${passed}/${total}). Check for skips, retries or failures.`,
    );
  return total;
}
export function unitCount(tap) {
  function count(label) {
    return Number(
      tap.match(new RegExp("^# " + label + " ([0-9]+)$", "m"))?.[1],
    );
  }
  return verifyCounts("Unit", count("pass"), count("tests"));
}
export function browserCount({ stats }) {
  const { expected, skipped, unexpected, flaky } = stats;
  return verifyCounts(
    "Browser",
    expected,
    expected + skipped + unexpected + flaky,
  );
}
export function summary(samples) {
  if (!samples.length || samples.some((n) => !Number.isFinite(n) || n < 0))
    throw Error("Invalid timings");
  const sorted = samples.slice().sort((a, b) => a - b);
  const nearest = (quantile) => sorted[Math.ceil(quantile * sorted.length) - 1];
  return { runs: samples.length, medianMs: nearest(0.5), p95Ms: nearest(0.95) };
}
