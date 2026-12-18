import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { sourceRevision } from "../scripts/build-info.mjs";
import { csvRevision } from "../lib/reproducibility.ts";

test("CSV history distinguishes data changes from app commits and uncommitted edits", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ps-source-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync(
      "git",
      [
        "-C",
        dir,
        "-c",
        "user.name=Test",
        "-c",
        "user.email=test@example.invalid",
        "-c",
        "commit.gpgsign=false",
        ...args,
      ],
      { encoding: "utf8" },
    ).trim();
  const digest = (s) => createHash("sha256").update(s).digest("hex");
  const file = join(dir, "dataset/india-weekly.csv");
  git("init", "--quiet");
  mkdirSync(join(dir, "dataset"));
  for (const value of ["old", "current"]) {
    writeFileSync(file, value);
    git("add", "dataset");
    git("commit", "-qm", "test data");
  }
  const csvCommit = git("rev-parse", "HEAD");
  git("commit", "--allow-empty", "-qm", "app change");
  const build = { ...sourceRevision(dir, false), csvSha256: digest("current") };
  assert.equal(build.tree, "clean");
  assert.equal(build.commit, git("rev-parse", "HEAD"));
  assert.equal(build.csvHistory.revisions.length, 2);
  assert.equal(build.csvHistory.revisions[1].sha256, digest("old"));
  assert.equal(csvRevision(build, build.csvSha256).commit, csvCommit);
  assert.equal(csvRevision(build, digest("old")), null);
  assert.equal(sourceRevision(dir, true).tree, "development");
  writeFileSync(file, "local");
  assert.equal(sourceRevision(dir, false).tree, "modified");
  assert.equal(
    csvRevision({ ...build, csvSha256: digest("local") }, digest("local")),
    null,
  );
  assert.equal(sourceRevision(join(dir, "dataset"), false).commit, null);
});

test("an unpacked source folder without Git has no invented history", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "ps-no-git-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const info = sourceRevision(dir, false);
  assert.deepEqual(info, {
    commit: null,
    tree: "unavailable",
    csvHistory: null,
  });
  assert.equal(csvRevision(info, "anything"), null);
});
