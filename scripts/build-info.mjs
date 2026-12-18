import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";

const file = "dataset/india-weekly.csv";
const limit = 8;

// Only include public file revisions, without author names, emails or messages.
// The portable build carries this metadata without needing Git on the laptop.
function csvHistory(git) {
  const entries = git(
    "log",
    "--first-parent",
    "--no-renames",
    "--diff-filter=AM",
    "--format=%H %cs",
    "-n",
    String(limit + 1),
    "--",
    file,
  )
    .split("\n")
    .filter(Boolean);
  const limited =
    entries.length > limit ||
    git("rev-parse", "--is-shallow-repository") === "true";
  const revisions = entries.slice(0, limit).map((line) => {
    const [commit, date] = line.split(" ");
    const bytes = git.bytes("show", commit + ":" + file);
    return {
      commit,
      date,
      bytes: bytes.length,
      sha256: createHash("sha256").update(bytes).digest("hex"),
    };
  });
  return { limited, revisions };
}

export function sourceRevision(root, development) {
  const git = (...args) =>
    git
      .bytes(...args)
      .toString("utf8")
      .trim();
  git.bytes = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_NO_LAZY_FETCH: "1" },
    });
  const info = { commit: null, tree: "unavailable", csvHistory: null };
  try {
    // A source ZIP may have been unpacked inside an unrelated checkout.
    if (git("rev-parse", "--show-prefix")) return info;
    info.commit = git("rev-parse", "HEAD");
    // A hot reload can pick up edits after this configuration was read.
    info.tree = development
      ? "development"
      : git("status", "--porcelain")
        ? "modified"
        : "clean";
    info.csvHistory = csvHistory(git);
  } catch {
    // Keep any known app revision if the Git history is missing or incomplete.
  }
  return info;
}
