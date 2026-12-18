import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const root = new URL(".", import.meta.url);
const csv = readFileSync(new URL("dataset/india-weekly.csv", root));
const pkg = JSON.parse(readFileSync(new URL("package.json", root), "utf8"));

function revision() {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  try {
    // A source ZIP may have been unpacked inside an unrelated checkout.
    if (!git("rev-parse", "--show-prefix")) {
      return {
        commit: git("rev-parse", "HEAD"),
        tree: git("status", "--porcelain") ? "modified" : "clean",
      };
    }
  } catch {
    // Git is optional on a laptop running an extracted build.
  }
  return { commit: null, tree: "unavailable" };
}

export default {
  // Embed the same source information in the Next app and the portable export.
  env: {
    PATHOSHIELD_BUILD: JSON.stringify({
      ...revision(),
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
