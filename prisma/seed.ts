import { readFile } from "node:fs/promises";
import { openDatabase } from "./db.ts";
import { importIndia } from "./import.ts";

const db = openDatabase(false);
try {
  const csv = await readFile(
    new URL("../dataset/india-weekly.csv", import.meta.url),
    "utf8",
  );
  const source = await importIndia(db, csv);
  console.log(
    `Imported ${source.weekCount} WHO reports for ${source.country} · SHA-256 ${source.sha256}`,
  );
} finally {
  await db.$disconnect();
}
