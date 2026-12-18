import { join, isAbsolute } from "node:path";

// Packaging and tests set a separate absolute destination for a clean database.
export const databaseFile =
  process.env.PATHOSHIELD_DB || join(process.cwd(), "prisma", "pathoshield.db");
if (!isAbsolute(databaseFile))
  throw Error("PATHOSHIELD_DB must be an absolute file path");
export const databaseUrl = "file:" + databaseFile;
