import { sourceRevision } from "./scripts/build-info.mjs";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const root = new URL(".", import.meta.url);
const csv = readFileSync(new URL("dataset/india-weekly.csv", root));
const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));

export default {
  // Embed the same source information in the Next app and the portable export.
  env: {
    PATHOSHIELD_BUILD: JSON.stringify({
      ...sourceRevision(root, process.env.NODE_ENV === "development"),
      version: pkg.version,
      target: process.env.PATHOSHIELD_PORTABLE === "1" ? "portable" : "next",
      buildNode: process.version,
      csvBytes: csv.length,
      csvSha256: createHash("sha256").update(csv).digest("hex"),
    }),
  },
  serverExternalPackages: ["better-sqlite3", "@prisma/adapter-better-sqlite3"],
  agentRules: false,
  experimental: { agentUpgrade: false },
  devIndicators: false,
  poweredByHeader: false,
};
