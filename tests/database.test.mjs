import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { openDatabase } from "../prisma/db.ts";
import { parseIndia, importIndia } from "../prisma/import.ts";
import { csv, makeDatabase } from "./database-fixture.mjs";

test("WHO import rejects missing weeks, duplicates, malformed counts and inconsistent totals", () => {
  const lines = csv.trim().split("\n");
  for (const bad of [
    lines.slice(0, -1).join("\n"),
    csv.replace(lines[1], lines[2]),
    csv.replace("SEARO,0", "SEARO,"),
    csv.replace("SEARO,0", "SEARO,1"),
    csv.replace("SEARO,0", "SEARO,-2"),
  ]) {
    assert.throws(() => parseIndia(bad));
  }
});

test("Prisma reimports once per date, rolls back failed writes and serves read-only data", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pathoshield test "));
  const path = join(dir, "test.db");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  await makeDatabase(path);
  const url = "file:" + path;
  const db = openDatabase(false, url);
  try {
    const source = await importIndia(db, csv);
    assert.equal(source.weekCount, 209);
    assert.equal(await db.dataset.count(), 1);
    assert.equal(await db.weeklyReport.count(), 209);
    await db.$executeRawUnsafe(
      "CREATE TRIGGER block_write BEFORE INSERT ON WeeklyReport BEGIN SELECT RAISE(ABORT,'simulate failed insert'); END",
    );
    await assert.rejects(importIndia(db, csv));
  } finally {
    await db.$disconnect();
  }
  const reader = openDatabase(true, url);
  try {
    const rows = await reader.weeklyReport.findMany({
      orderBy: { date: "asc" },
    });
    assert.equal(rows.length, 209);
    const source = await reader.dataset.findUniqueOrThrow({
      where: { id: "india-weekly" },
    });
    const lines = rows.map((w) =>
      [
        w.date,
        source.countryCode,
        source.country,
        source.region,
        w.cases,
        w.cumulativeCases,
        w.deaths,
        w.cumulativeDeaths,
      ].join(","),
    );
    assert.deepEqual(lines, csv.trim().split("\n").slice(1));
    await assert.rejects(reader.weeklyReport.deleteMany());
  } finally {
    await reader.$disconnect();
  }
});
