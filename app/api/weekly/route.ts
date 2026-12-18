import { database } from "../../../prisma/db.ts";
import {
  reportingYear,
  snapshotId,
  type WeeklyData,
} from "../../../lib/weekly.ts";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const year = reportingYear(new URL(request.url).searchParams);
  if (year === null)
    return Response.json({ error: "Invalid reporting year" }, { status: 400 });
  try {
    const result = await database().dataset.findUniqueOrThrow({
      where: { id: snapshotId },
      include: {
        weeks: {
          where: year
            ? { date: { gte: year + "-01-01", lte: year + "-12-31" } }
            : {},
          select: { date: true, cases: true, deaths: true },
          orderBy: { date: "asc" },
        },
      },
    });
    return Response.json({ driver: "Prisma", ...result } satisfies WeeklyData, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("Failed to read the local weekly dataset", error);
    return Response.json({ error: "Weekly data unavailable" }, { status: 503 });
  }
}
