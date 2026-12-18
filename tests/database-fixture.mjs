import { readFileSync, readdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { openDatabase } from "../prisma/db.ts";
import { importIndia } from "../prisma/import.ts";
export const csv = readFileSync("dataset/india-weekly.csv", "utf8");

// Every test owns a new file and applies the actual versioned SQL.
export async function makeDatabase(path) {
  const db = new DatabaseSync(path);
  try {
    for (const entry of readdirSync("prisma/migrations").sort()) {
      if (/^\d+_/.test(entry))
        db.exec(
          readFileSync("prisma/migrations/" + entry + "/migration.sql", "utf8"),
        );
    }
  } finally {
    db.close();
  }
  const client = openDatabase(false, "file:" + path);
  try {
    await importIndia(client, csv);
  } finally {
    await client.$disconnect();
  }
}
