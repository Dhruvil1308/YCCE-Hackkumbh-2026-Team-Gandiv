import test from "node:test";
import assert from "node:assert/strict";
import { parseIndia } from "../prisma/import.ts";
import { csv } from "./database-fixture.mjs";
import { historyReport, historyPdf } from "../lib/history-report.ts";

const { metadata, weeks } = parseIndia(csv);
const bytes = new TextEncoder().encode(csv).buffer;
const build = {
  csvBytes: bytes.byteLength,
  csvSha256: metadata.sha256,
  tree: "unavailable",
  commit: null,
};
const all = { ...metadata, weeks, driver: "Prisma" };

test("history summaries match the extract for each period, measure and scale", async () => {
  for (const year of ["", "2020", "2021", "2022", "2023"]) {
    const selected = weeks.filter((w) => w.date.startsWith(year));
    const data = { ...all, weeks: selected };
    for (const metric of ["cases", "deaths"])
      for (const log of [false, true]) {
        const report = await historyReport(
          { year, metric, log, data, all },
          bytes,
          build,
        );
        assert.equal(report.rows.length, selected.length);
        assert.deepEqual(Object.keys(report.rows[0]), [
          "date",
          "cases",
          "deaths",
        ]);
        assert.equal(report.scale, log ? "Log scale" : "Linear scale");
        assert.equal(
          report.summary[metric],
          selected.reduce((n, w) => n + w[metric], 0),
        );
        const max = Math.max(...selected.map((w) => w[metric]));
        assert.deepEqual(report.summary.peak, {
          date: selected.find((w) => w[metric] === max).date,
          count: max,
        });
        assert.equal(report.comparison.length, 4);
        assert.equal(
          report.comparison.reduce((n, v) => n + v.weeks, 0),
          weeks.length,
        );
        const pdf = await historyPdf(report);
        assert.equal(pdf.getNumberOfPages(), 1);
        assert.ok(pdf.output().includes(report.source.sha256));
      }
  }
});
test("history exports reject stale displayed weeks, a changed comparison and mismatched CSV", async () => {
  const data = {
    ...all,
    weeks: weeks.filter((w) => w.date.startsWith("2021")),
  };
  const view = { year: "2021", metric: "deaths", log: true, data, all };
  const changed = structuredClone(all);
  changed.weeks[0].deaths++;
  await assert.rejects(historyReport({ ...view, all: changed }, bytes, build));
  await assert.rejects(historyReport({ ...view, year: "2022" }, bytes, build));
  await assert.rejects(historyReport(view, bytes.slice(1), build));
});
