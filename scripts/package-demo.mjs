import {
  readFileSync,
  writeFileSync,
  readdirSync,
  mkdirSync,
  cpSync,
  mkdtempSync,
  rmSync,
  existsSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { join, sep } from "node:path";
import { zipSync } from "fflate";

// Build in a fresh directory to avoid stale exports and preserve the normal Next server build.
mkdirSync("release", { recursive: true });
const root = mkdtempSync("release/build-");
try {
  for (const path of [
    "app",
    "lib",
    "tsconfig.json",
    "package.json",
    "public/atlas.png",
    "public/organ-icons.png",
  ]) {
    cpSync(path, join(root, path), { recursive: true });
  }
  writeFileSync(
    join(root, "next.config.mjs"),
    `import config from '../../next.config.mjs';
    export default {...config,output:'export',turbopack:{root:${JSON.stringify(process.cwd())}}};`,
  );
  execFileSync(
    process.execPath,
    ["node_modules/next/dist/bin/next", "build", root],
    { stdio: "inherit", env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" } },
  );
  const out = join(root, "out");
  const files = {},
    manifest = {};
  for (const entry of readdirSync(out, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const source = join(entry.parentPath, entry.name);
    const path = source
      .slice(out.length + 1)
      .split(sep)
      .join("/");
    const bytes = readFileSync(source);
    files["site/" + path] = bytes;
    manifest[path] = createHash("sha256").update(bytes).digest("hex");
  }
  for (const required of [
    "index.html",
    "icon.svg",
    "atlas.png",
    "organ-icons.png",
  ]) {
    if (!manifest[required]) throw Error("Missing asset " + required);
  }
  files["manifest.json"] = Buffer.from(JSON.stringify(manifest, null, 2));
  files["start.mjs"] = readFileSync("scripts/serve-demo.mjs");
  files["START-HERE.txt"] = Buffer.from(`PathoShield AI / Team Gandiv
Extract the complete ZIP, then run node start.mjs in this directory with Node.js 24.
Open http://127.0.0.1:3001 in your browser. Press Ctrl+C to stop the server.
For another port, use node start.mjs 3200 and open http://127.0.0.1:3200.
No npm install or internet required. External citations need a connection.
Educational prototype only. Signals are fictional. FASTA checks cover file structure only.
`);
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  for (const name of [...Object.keys(pkg.dependencies), "fflate"]) {
    for (const license of [
      "LICENSE",
      "license.md",
      "LICENSE.md",
      "LICENSE.txt",
      "license.txt",
    ]) {
      const path = join("node_modules", name, license);
      if (existsSync(path)) {
        files["licenses/" + name + ".txt"] = readFileSync(path);
        break;
      }
    }
  }
  const zip = zipSync(files, { level: 6 });
  writeFileSync("release/PathoShield-demo.zip", zip);
  console.log(
    "Packaged " +
      Object.keys(manifest).length +
      " site files in release/PathoShield-demo.zip",
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
