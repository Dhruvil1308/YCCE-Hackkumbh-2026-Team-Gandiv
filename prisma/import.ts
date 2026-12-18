import { parseWeeklyCsv } from "../lib/india.ts";
import { createHash } from "node:crypto";
import type { PrismaClient } from "../generated/prisma/client.ts";

export function parseIndia(csv: string) {
  return parseWeeklyCsv(csv, createHash("sha256").update(csv).digest("hex"));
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
