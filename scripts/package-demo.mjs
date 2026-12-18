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
import { join, sep, resolve } from "node:path";
import { zipSync } from "fflate";

// Build in a fresh directory to avoid stale exports and preserve the normal Next server build.
mkdirSync("release", { recursive: true });
const root = mkdtempSync("release/build-");
try {
  for (const path of [
    "app",
    "lib",
    "dataset/india-weekly.csv",
    "tsconfig.json",
    "package.json",
    "public/atlas.png",
    "public/atlas-dark.png",
    "public/organ-icons.png",
    "public/anatomy.glb",
    // The prediction runs in the browser from these files, so the static ZIP
    // needs them: it has no server routes to fall back on.
    "public/model",
  ]) {
    cpSync(path, join(root, path), { recursive: true });
  }
  // The launcher implements /api/weekly for the static export. Seed a fresh
  // SQLite file so a developer's local database cannot leak into the ZIP.
  // Omit all Next routes, including the optional online history rewrite.
  rmSync(join(root, "app/api"), { recursive: true });
  const database = resolve(root, "pathoshield.db");
  execFileSync(
    process.execPath,
    [process.env.npm_execpath, "run", "db:setup"],
    {
      stdio: "inherit",
      env: { ...process.env, PATHOSHIELD_DB: database },
    },
  );
  writeFileSync(
    join(root, "next.config.mjs"),
    `import config from '../../next.config.mjs';
    export default {...config,output:'export',turbopack:{root:${JSON.stringify(process.cwd())}}};`,
  );
  execFileSync(
    process.execPath,
    ["node_modules/next/dist/bin/next", "build", root],
    {
      stdio: "inherit",
      env: {
        ...process.env,
        NEXT_TELEMETRY_DISABLED: "1",
        PATHOSHIELD_PORTABLE: "1",
      },
    },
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
    "atlas-dark.png",
    "india-weekly.csv",
    "organ-icons.png",
    "anatomy.glb",
  ]) {
    if (!manifest[required]) throw Error("Missing asset " + required);
  }
  files["pathoshield.db"] = readFileSync(database);
  files["weekly.ts"] = readFileSync("lib/weekly.ts");
  const databaseHash = createHash("sha256")
    .update(files["pathoshield.db"])
    .digest("hex");
  files["manifest.json"] = Buffer.from(
    JSON.stringify({ site: manifest, databaseHash }, null, 2),
  );
  files["start.mjs"] = readFileSync("scripts/serve-demo.mjs");
  files["licenses/BodyParts3D.md"] = readFileSync("docs/anatomy.md");
  files["START-HERE.txt"] = Buffer.from(`PathoShield AI / Team Gandiv
Extract the complete ZIP. Use Node.js 24 and a modern browser.
In the extracted folder, run node start.mjs --open to start and open the demo.
If the browser does not appear, open the local URL printed in your terminal.
The launcher tries port 3001 first and selects a free port if needed.
Use node start.mjs 3200 for a fixed port. Press Ctrl+C to stop the server.
Run node start.mjs --check to verify the site files without launching the server.
Keep pathoshield.db and weekly.ts next to start.mjs. The local database is read-only.
Open Demo check, choose a report period and download the PDF or JSON verification report.
3D model credit and modifications are in licenses/BodyParts3D.md.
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
