import { snapshotId } from "../lib/weekly.ts";
import { createHash } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/client.ts";

const columns =
  "Date_reported,Country_code,Country,WHO_region,New_cases,Cumulative_cases,New_deaths,Cumulative_deaths";

// This specific eight-column extract contains only simple, unquoted fields.
export function parseIndia(csv: string) {
  const [header, ...lines] = csv.trimEnd().split(/\r?\n/);
  if (header !== columns || !lines.length)
    throw Error("Unexpected or empty WHO extract");
  let expected = Date.UTC(2020, 0, 5);
  let caseTotal = 0,
    deathTotal = 0;
  const weeks = lines.map((line, index) => {
    const [date, code, country, region, ...counts] = line.split(",");
    const invalid = () =>
      new Error("Invalid WHO extract on line " + (index + 2));
    if (
      date !== new Date(expected).toISOString().slice(0, 10) ||
      code !== "IN" ||
      country !== "India" ||
      region !== "SEARO" ||
      counts.length !== 4 ||
      counts.some((v) => !/^\d+$/.test(v) || Number(v) > 2147483647)
    )
      throw invalid();
    const [cases, cumulativeCases, deaths, cumulativeDeaths] =
      counts.map(Number);
    caseTotal += cases;
    deathTotal += deaths;
    if (caseTotal !== cumulativeCases || deathTotal !== cumulativeDeaths)
      throw invalid();
    expected += 7 * 86400000;
    return { date, cases, cumulativeCases, deaths, cumulativeDeaths };
  });
  if (weeks.at(-1)?.date !== "2023-12-31")
    throw Error("Incomplete WHO reporting period");
  const metadata = {
    id: snapshotId,
    countryCode: "IN",
    country: "India",
    region: "SEARO",
    sha256: createHash("sha256").update(csv).digest("hex"),
    firstDate: weeks[0].date,
    lastDate: weeks[weeks.length - 1].date,
    weekCount: weeks.length,
  };
  return { metadata, weeks };
}

// Replace only the managed reference data. A failed import rolls back in full.
export async function importIndia(db: PrismaClient, csv: string) {
  const { metadata, weeks } = parseIndia(csv);
  const datasetId = metadata.id;
  await db.$transaction([
    db.dataset.upsert({
      where: { id: datasetId },
      create: metadata,
      update: metadata,
    }),
    db.weeklyReport.deleteMany({ where: { datasetId } }),
    db.weeklyReport.createMany({
      data: weeks.map((week) => ({ ...week, datasetId })),
    }),
  ]);
  return metadata;
}
