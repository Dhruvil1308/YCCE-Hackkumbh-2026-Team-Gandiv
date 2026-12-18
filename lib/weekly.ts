// Shared by the Next.js API, portable launcher and browser. No DB driver here.
export const snapshotId = "india-weekly";
export const reportingYears = ["2020", "2021", "2022", "2023"];

export function reportingYear(params: URLSearchParams) {
  if (params.size === 0) return "";
  const year = params.get("year");
  return params.size === 1 && year && reportingYears.includes(year)
    ? year
    : null;
}

export type Week = { date: string; cases: number; deaths: number };
export type Metric = "cases" | "deaths";

export type WeeklyData = {
  driver: "Prisma" | "Node SQLite";
  id: string;
  countryCode: string;
  country: string;
  region: string;
  sha256: string;
  firstDate: string;
  lastDate: string;
  weekCount: number;
  weeks: Week[];
};

// Every figure the dashboard shows is derived here from the rows the database
// returned, so the same numbers reach the chart, the tables and any export.
export function totals(weeks: Week[]) {
  let cases = 0,
    deaths = 0;
  for (const week of weeks) {
    cases += week.cases;
    deaths += week.deaths;
  }
  return { cases, deaths };
}

export function peakWeek(weeks: Week[], metric: Metric) {
  return weeks.reduce((best, week) =>
    week[metric] > best[metric] ? week : best,
  );
}

export function byYear(weeks: Week[], metric: Metric) {
  const groups = new Map<string, Week[]>();
  for (const week of weeks) {
    const year = week.date.slice(0, 4);
    const rows = groups.get(year);
    if (rows) rows.push(week);
    else groups.set(year, [week]);
  }
  return [...groups].map(([year, rows]) => ({
    year,
    rows,
    weeks: rows.length,
    ...totals(rows),
    peak: peakWeek(rows, metric),
  }));
}

export type YearSummary = ReturnType<typeof byYear>[number];

const DAY = 86_400_000;
const at = (date: string) => Date.parse(date + "T00:00:00Z");

// Where a calendar date sits across the span the chart draws, 0 to 1.
export function position(date: string, first: string, last: string) {
  const span = at(last) - at(first);
  const offset = at(date) - at(first);
  if (!Number.isFinite(offset) || offset < -DAY || offset > span + DAY)
    return null;
  return span > 0 ? Math.min(1, Math.max(0, offset / span)) : 0;
}

// log1p keeps the weeks that reported nothing on the axis instead of at -Infinity.
export function fraction(value: number, max: number, log: boolean) {
  if (max <= 0) return 0;
  return log ? Math.log1p(Math.max(0, value)) / Math.log1p(max) : value / max;
}

export function tickValues(max: number, log: boolean) {
  return [0, 0.25, 0.5, 0.75, 1].map((step) => ({
    at: step,
    value: Math.round(log ? Math.expm1(step * Math.log1p(max)) : step * max),
  }));
}
