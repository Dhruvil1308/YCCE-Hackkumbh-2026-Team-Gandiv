import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  readFileSync,
  mkdirSync,
  writeFileSync,
  copyFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { createServer } from "node:net";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { csv, makeDatabase } from "./database-fixture.mjs";
async function demo(t) {
  const cwd = mkdtempSync(join(tmpdir(), "demo tests "));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  mkdirSync(join(cwd, "site"));
  copyFileSync("scripts/serve-demo.mjs", join(cwd, "start.mjs"));
  copyFileSync("lib/weekly.ts", join(cwd, "weekly.ts"));
  const path = join(cwd, "pathoshield.db");
  await makeDatabase(path);
  const databaseHash = createHash("sha256")
    .update(readFileSync(path))
    .digest("hex");
  const manifest = {};
  for (const name of [
    "index.html",
    "icon.svg",
    "atlas.png",
    "atlas-dark.png",
    "india-weekly.csv",
    "organ-icons.png",
    "anatomy.glb",
  ]) {
    const content = name === "india-weekly.csv" ? csv : name;
    writeFileSync(join(cwd, "site", name), content);
    manifest[name] = createHash("sha256").update(content).digest("hex");
  }
  writeFileSync(
    join(cwd, "manifest.json"),
    JSON.stringify({ site: manifest, databaseHash }),
  );
  return cwd;
}
test("launcher checks assets and reports corrupt files without opening a port", async (t) => {
  const cwd = await demo(t);
  const run = (arg) =>
    spawnSync(process.execPath, ["start.mjs", arg], {
      cwd,
      encoding: "utf8",
      timeout: 4000,
    });
  assert.match(run("--check").stdout, /7 site files verified/);
  assert.match(run("65536").stderr, /Usage/);
  writeFileSync(join(cwd, "site", "anatomy.glb"), "changed");
  assert.match(run("--check").stderr, /checksum mismatch for anatomy.glb/);
  writeFileSync(join(cwd, "site", "anatomy.glb"), "anatomy.glb");
  writeFileSync(join(cwd, "pathoshield.db"), "changed");
  assert.match(run("--check").stderr, /checksum mismatch for pathoshield.db/);
  writeFileSync(join(cwd, "site", "atlas.png"), "changed");
  const result = run("--check");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /checksum mismatch for atlas.png/);
});
test(
  "busy default port falls back to a free loopback port",
  { timeout: 10000 },
  async (t) => {
    const cwd = await demo(t);
    const blocker = createServer();
    try {
      blocker.listen(3001, "127.0.0.1");
      await once(blocker, "listening");
      t.after(() => blocker.close());
    } catch (e) {
      if (e.code !== "EADDRINUSE") throw e;
    }
    const child = spawn(process.execPath, ["start.mjs"], { cwd });
    try {
      const [line] = await Promise.race([
        once(child.stdout, "data"),
        once(child, "exit").then(() => {
          throw Error("Launcher failed");
        }),
      ]);
      const url = line.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
      assert.notEqual(new URL(url).port, "3001");
      assert.equal(await (await fetch(url)).text(), "index.html");
      assert.equal((await fetch(url + "/manifest.json")).status, 404);
      const glb = await fetch(url + "/anatomy.glb");
      assert.equal(glb.headers.get("content-type"), "model/gltf-binary");
      assert.equal(await glb.text(), "anatomy.glb");
    } finally {
      // Windows locks the fixture directory while it is the launcher's cwd.
      if (child.exitCode === null && child.kill()) await once(child, "exit");
    }
  },
);
