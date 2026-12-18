// The portable bundle needs only Node. Bind to loopback and serve known files.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { extname } from "node:path";

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};
const manifest = JSON.parse(
  readFileSync(new URL("./manifest.json", import.meta.url), "utf8"),
);
const files = new Map();
for (const [path, hash] of Object.entries(manifest)) {
  if (
    !/^[a-z0-9_./-]+$/i.test(path) ||
    path.includes("..") ||
    path.startsWith("/")
  )
    throw Error("Invalid demo file name");
  const bytes = readFileSync(new URL("./site/" + path, import.meta.url));
  if (createHash("sha256").update(bytes).digest("hex") !== hash)
    throw Error("File checksum mismatch. Extract the demo again.");
  files.set("/" + path, bytes);
}
const port = Number(process.argv[2] || 3001);
const server = createServer((request, response) => {
  const path = request.url.split("?")[0];
  const key = path === "/" ? "/index.html" : path;
  const data = files.get(key);
  if (!data || !["GET", "HEAD"].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, {
    "Content-Type": contentTypes[extname(key)] || "application/octet-stream",
    "Content-Length": data.byteLength,
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    "Content-Security-Policy":
      "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'none'",
  });
  response.end(data);
});
server.on("error", (e) => {
  console.error(
    e.code === "EADDRINUSE"
      ? "Port busy. Try node start.mjs " + (port + 1)
      : e.message,
  );
  process.exitCode = 1;
});
server.listen(port, "127.0.0.1", () =>
  console.log(
    "PathoShield AI is ready at http://127.0.0.1:" +
      server.address().port +
      "   Press Ctrl+C to stop.",
  ),
);
