import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIndia } from "../prisma/import.ts";
import { csv } from "./database-fixture.mjs";
import { verifyWeeks } from "../lib/reproducibility.ts";

const { metadata, weeks } = parseIndia(csv);
const bytes = new TextEncoder().encode(csv).buffer;
const build = { csvSha256: metadata.sha256, csvBytes: bytes.byteLength };
const full = { ...metadata, weeks, driver: "Prisma" };
const filtered = {
  ...full,
  weeks: weeks.filter((w) => w.date.startsWith("2021")),
};

test("report summaries reproduce the selected WHO weekly counts", async () => {
  const all = await verifyWeeks(build, "", bytes, full);
  assert.equal(all.cases, 45013172);
  assert.equal(all.deaths, 533361);
  assert.deepEqual(await verifyWeeks(build, "2021", bytes, full, filtered), {
    driver: "Prisma",
    totalWeeks: 209,
    firstDate: "2021-01-03",
    lastDate: "2021-12-26",
    weeks: 52,
    cases: 24598952,
    deaths: 332060,
  });
});

test("invalid filters, stale queries, digest mismatches and altered metadata cannot produce totals", async () => {
  for (const [year, input, data, subset] of [
    ["2024", bytes, full, filtered],
    ["2021", bytes, full, undefined],
    ["2022", bytes, full, filtered],
    ["2021", bytes, full, { ...filtered, driver: "Node SQLite" }],
    ["", bytes, { ...full, lastDate: "2024-01-01" }],
    ["", bytes, { ...full, sha256: "0".repeat(64) }],
    ["", bytes, { ...full, weeks: weeks.slice(1) }],
    ["", new TextEncoder().encode(csv.replace("2021", "2022")).buffer, full],
  ]) {
    await assert.rejects(verifyWeeks(build, year, input, data, subset));
  }
});
