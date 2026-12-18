import { readFileSync, statSync } from "node:fs";
import { LIMIT, inspectFasta } from "../lib/workspace.ts";
const path = process.argv[2];
try {
  if (!path) throw Error("Usage: npm run inspect -- <file>");
  if (statSync(path).size > LIMIT) throw Error("The file exceeds 10 MiB.");
  console.log(
    JSON.stringify({
      formatOnly: true,
      ...inspectFasta(readFileSync(path, "utf8")),
    }),
  );
} catch (e) {
  console.error(e.code ? "Could not open the file." : e.message);
  process.exitCode = 1;
}
