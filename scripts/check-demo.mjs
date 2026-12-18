import {
  mkdtempSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { unzipSync } from "fflate";
const folder = mkdtempSync(join(tmpdir(), "pathoshield-test-"));
try {
  const files = unzipSync(readFileSync("release/PathoShield-demo.zip"));
  for (const [path, bytes] of Object.entries(files)) {
    if (
      !/^[a-z0-9_./@-]+$/i.test(path) ||
      path.includes("..") ||
      path.startsWith("/")
    )
      throw Error("Unexpected archive entry");
    const dest = join(folder, path);
    mkdirSync(dirname(dest), { recursive: true });
    writeFileSync(dest, bytes);
  }
  const server = spawn(process.execPath, ["start.mjs", "0"], {
    cwd: folder,
    stdio: ["ignore", "pipe", "inherit"],
  });
  try {
    const [ready] = await Promise.race([
      once(server.stdout, "data"),
      once(server, "exit").then(() => {
        throw Error("Demo failed to start");
      }),
    ]);
    const url = ready.toString().match(/http:\/\/127\.0\.0\.1:\d+/)[0];
    const result = spawnSync(
      process.execPath,
      [
        "node_modules/@playwright/test/cli.js",
        "test",
        ...(process.env.DEMO_RESULTS
          ? ["--reporter=list,json", "--forbid-only"]
          : []),
      ],
      {
        stdio: "inherit",
        env: {
          ...process.env,
          BASE_URL: url,
          LOCAL_ONLY: "1",
          ...(process.env.DEMO_RESULTS
            ? { PLAYWRIGHT_JSON_OUTPUT_FILE: process.env.DEMO_RESULTS }
            : {}),
        },
      },
    );
    process.exitCode = result.status ?? 1;
  } finally {
    if (server.exitCode === null && server.kill()) await once(server, "exit");
  }
} finally {
  rmSync(folder, { recursive: true, force: true });
}
