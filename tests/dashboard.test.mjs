import { test } from "node:test";
import assert from "node:assert/strict";
import { parseIndia } from "../prisma/import.ts";
import { csv } from "./database-fixture.mjs";
import {
  byYear,
  fraction,
  peakWeek,
  position,
  tickValues,
  totals,
} from "../lib/weekly.ts";
import { classifications, readableDate, timeline } from "../lib/evidence.ts";

const { weeks } = parseIndia(csv);

test("dashboard figures are derived from the stored weeks, not written down", () => {
  assert.deepEqual(totals(weeks), { cases: 45013172, deaths: 533361 });
  assert.equal(weeks.length, 209);

  const peak = peakWeek(weeks, "cases");
  assert.equal(peak.cases, Math.max(...weeks.map((w) => w.cases)));
  assert.ok(weeks.includes(peak));
  assert.equal(
    peakWeek(weeks, "deaths").deaths,
    Math.max(...weeks.map((w) => w.deaths)),
  );

  const years = byYear(weeks, "cases");
  assert.deepEqual(
    years.map((y) => y.year),
    ["2020", "2021", "2022", "2023"],
  );
  assert.equal(
    years.reduce((n, y) => n + y.weeks, 0),
    weeks.length,
  );
  assert.deepEqual(
    years.reduce((sum, y) => ({ cases: sum.cases + y.cases }), { cases: 0 }),
    { cases: 45013172 },
  );
  for (const year of years) {
    assert.ok(year.rows.every((row) => row.date.startsWith(year.year)));
    assert.equal(year.peak.cases, Math.max(...year.rows.map((r) => r.cases)));
    assert.deepEqual(totals(year.rows), {
      cases: year.cases,
      deaths: year.deaths,
    });
  }
});

test("both axis scales stay inside the plot and keep zero weeks on it", () => {
  const max = Math.max(...weeks.map((w) => w.cases));
  for (const log of [false, true]) {
    for (const week of weeks) {
      const value = fraction(week.cases, max, log);
      assert.ok(value >= 0 && value <= 1, week.date + " " + value);
    }
    assert.equal(fraction(0, max, log), 0);
    assert.equal(fraction(max, max, log), 1);
    const ticks = tickValues(max, log);
    assert.equal(ticks.length, 5);
    assert.equal(ticks[0].value, 0);
    assert.equal(ticks[4].value, max);
    // Labels must climb, or the axis would read backwards.
    for (let i = 1; i < ticks.length; i++)
      assert.ok(ticks[i].value > ticks[i - 1].value);
  }
  assert.equal(fraction(5, 0, false), 0);
});

test("variant markers land inside the period they belong to", () => {
  const first = weeks[0].date,
    last = weeks.at(-1).date;
  assert.equal(position(first, first, last), 0);
  assert.equal(position(last, first, last), 1);
  assert.equal(position("2019-06-01", first, last), null);
  assert.equal(position("2025-01-01", first, last), null);

  const delta = classifications.find((v) => v.name === "Delta");
  const at = position(delta.date, first, last);
  assert.ok(at > 0.3 && at < 0.4, String(at));
  // A single year shows only the classifications made during it.
  const of2022 = weeks.filter((w) => w.date.startsWith("2022"));
  assert.equal(
    classifications.filter(
      (v) => position(v.date, of2022[0].date, of2022.at(-1).date) !== null,
    ).length,
    0,
  );
  assert.equal(readableDate("2021-05-11"), "11 May 2021");
  assert.deepEqual(
    timeline.map((entry) => entry[2]),
    ["18 Dec 2020", "18 Dec 2020", "11 Jan 2021", "11 May 2021", "26 Nov 2021"],
  );
});
