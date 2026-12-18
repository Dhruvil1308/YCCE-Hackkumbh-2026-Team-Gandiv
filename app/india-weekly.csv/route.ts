import { readFile } from "node:fs/promises";
import { join } from "node:path";

export const dynamic = "force-static";

export async function GET() {
  const csv = await readFile(
    join(process.cwd(), "dataset", "india-weekly.csv"),
    "utf8",
  );
  return new Response(csv, {
    headers: { "Content-Type": "text/csv; charset=utf-8" },
  });
}
