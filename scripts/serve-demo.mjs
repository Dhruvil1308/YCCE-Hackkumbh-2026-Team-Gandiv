// The portable bundle needs only Node. Bind to loopback and serve known files.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { extname } from "node:path";

const contentTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".csv": "text/csv; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json",
  ".woff2": "font/woff2",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};
const args = process.argv.slice(2);
const options = new Set(["--open", "--check"]);
const ports = args.filter((arg) => !options.has(arg));
if (
  ports.length > 1 ||
  (ports.length && (!/^\d+$/.test(ports[0]) || Number(ports[0]) > 65535))
) {
  console.error("Usage: node start.mjs [port] [--open] [--check]");
  process.exit(1);
}
const files = new Map();
try {
  const manifest = JSON.parse(
    readFileSync(new URL("./manifest.json", import.meta.url), "utf8"),
  );
  for (const required of [
    "index.html",
    "icon.svg",
    "atlas.png",
    "atlas-dark.png",
    "india-weekly.csv",
    "organ-icons.png",
  ]) {
    if (!manifest?.[required]) throw Error("Missing entry for " + required);
  }
  for (const [path, hash] of Object.entries(manifest)) {
    if (
      !/^[a-z0-9_./-]+$/i.test(path) ||
      path.includes("..") ||
      path.startsWith("/")
    )
      throw Error("Invalid demo file name");
    const bytes = readFileSync(new URL("./site/" + path, import.meta.url));
    if (createHash("sha256").update(bytes).digest("hex") !== hash)
      throw Error("File checksum mismatch for " + path);
    files.set("/" + path, bytes);
  }
} catch (error) {
  console.error(
    "Demo check failed. " +
      error.message +
      ". Extract the complete ZIP into a fresh folder.",
  );
  process.exit(1);
}
if (args.includes("--check")) {
  console.log(
    `Node ${process.version} · ${files.size} site files verified. No server started.`,
  );
  process.exit(0);
}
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

function listen(port, auto) {
  const onError = (error) => {
    if (error.code === "EADDRINUSE" && auto) {
      console.error("Port 3001 is occupied. Selecting a free local port.");
      listen(0, false);
      return;
    }
    console.error(
      error.code === "EADDRINUSE"
        ? "Requested port is busy. Run node start.mjs without a port."
        : error.message,
    );
    process.exitCode = 1;
  };
  server.once("error", onError);
  server.listen(port, "127.0.0.1");
}
server.once("listening", () => {
  const url = "http://127.0.0.1:" + server.address().port;
  console.log(`PathoShield AI is ready at ${url}   Press Ctrl+C to stop.`);
  if (args.includes("--open")) {
    const [program, ...before] =
      process.platform === "win32"
        ? ["rundll32", "url.dll,FileProtocolHandler"]
        : process.platform === "darwin"
          ? ["open"]
          : ["xdg-open"];
    const browser = spawn(program, [...before, url], {
      stdio: "ignore",
      detached: true,
    });
    const manual = () => console.error("Open " + url + " in your browser.");
    browser.once("error", manual);
    browser.once("exit", (code) => {
      if (code) manual();
    });
    browser.unref();
  }
});
listen(Number(ports[0] ?? 3001), !ports.length);
