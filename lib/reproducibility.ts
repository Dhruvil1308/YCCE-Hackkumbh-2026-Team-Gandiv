import { parseWeeklyCsv } from "./india.ts";
import type { RuntimeFacts } from "./runtime.ts";
import { reportingYears, type WeeklyData } from "./weekly.ts";

export type CsvRevision = {
  commit: string;
  date: string;
  bytes: number;
  sha256: string;
};

export type BuildInfo = {
  version: string;
  target: "next" | "portable";
  buildNode: string;
  commit: string | null;
  tree: "clean" | "modified" | "development" | "unavailable";
  csvHistory: { limited: boolean; revisions: CsvRevision[] } | null;
  csvBytes: number;
  csvSha256: string;
};

export function csvRevision(build: BuildInfo, sha256: string) {
  if (build.csvSha256 !== sha256) return null;
  return (
    build.csvHistory?.revisions.find((row) => row.sha256 === sha256) ?? null
  );
}

export function csvLink(commit: string) {
  return (
    "https://github.com/Dhruvil1308/YCCE-Hackkumbh-2026-Team-Gandiv/blob/" +
    commit +
    "/dataset/india-weekly.csv"
  );
}

export type VerifiedDataset = {
  driver: WeeklyData["driver"];
  totalWeeks: number;
  firstDate: string;
  lastDate: string;
  weeks: number;
  cases: number;
  deaths: number;
};

export type CheckResult = {
  name: string;
  passed: boolean;
  elapsedMs: number;
  detail: string;
};

export type VerificationRun = {
  year: string;
  build: BuildInfo;
  runtime: RuntimeFacts;
  completedAt: string;
  elapsedMs: number;
  checks: CheckResult[];
  dataset: VerifiedDataset | null;
};

// Only expose totals if the file, full API response and displayed period all agree.
export async function verifyWeeks(
  build: BuildInfo,
  year: string,
  bytes: ArrayBuffer,
  all: WeeklyData,
  filtered?: WeeklyData,
): Promise<VerifiedDataset> {
  if (year !== "" && !reportingYears.includes(year))
    throw Error("Unknown reporting year");
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hash = Array.from(new Uint8Array(digest), (b) =>
    b.toString(16).padStart(2, "0"),
  ).join("");
  if (bytes.byteLength !== build.csvBytes || hash !== build.csvSha256)
    throw Error("Source file differs from build");

  const { metadata, weeks } = parseWeeklyCsv(
    new TextDecoder().decode(bytes),
    hash,
  );
  function matches(data: WeeklyData, rows: typeof weeks) {
    return (
      (data.driver === "Prisma" || data.driver === "Node SQLite") &&
      data.driver === all.driver &&
      (Object.keys(metadata) as (keyof typeof metadata)[]).every(
        (key) => data[key] === metadata[key],
      ) &&
      data.weeks.length === rows.length &&
      rows.every(({ date, cases, deaths }, i) => {
        const week = data.weeks[i];
        return (
          date === week.date && cases === week.cases && deaths === week.deaths
        );
      })
    );
  }
  if (!matches(all, weeks)) throw Error("Database mismatch");
  const rows = weeks.filter((w) => w.date.startsWith(year));
  if (year && (!filtered || !matches(filtered, rows)))
    throw Error("Filtered query mismatch");
  return {
    driver: all.driver,
    totalWeeks: weeks.length,
    firstDate: rows[0].date,
    lastDate: rows[rows.length - 1].date,
    weeks: rows.length,
    cases: rows.reduce((sum, row) => sum + row.cases, 0),
    deaths: rows.reduce((sum, row) => sum + row.deaths, 0),
  };
}
