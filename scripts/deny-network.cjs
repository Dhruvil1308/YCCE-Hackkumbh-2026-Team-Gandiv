// Preload that forbids every non-loopback network connection and records any
// attempt. Used to show the scoring path needs no network:
//
//   node --require ./scripts/deny-network.cjs scripts/analyse.mjs file.fasta
//
// This is evidence short of airplane mode, which has to be done on the device.
// It catches Node-level sockets and DNS, which is how every outbound request in
// this app would be made; it does not see a browser's own traffic.
const net = require("node:net");
const dns = require("node:dns");
const fs = require("node:fs");

const attempts = [];
const loopback = (h) =>
  !h || h === "localhost" || h === "::1" || /^127\./.test(String(h)) || h === "0.0.0.0";

const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...args) {
  const a = args[0];
  const host = a && typeof a === "object" ? a.host : typeof args[1] === "string" ? args[1] : undefined;
  const isPipe = a && typeof a === "object" && a.path;
  if (!isPipe && !loopback(host)) {
    attempts.push({ kind: "connect", host: String(host) });
    throw new Error(`network denied: connect to ${host}`);
  }
  return origConnect.apply(this, args);
};
const origLookup = dns.lookup;
dns.lookup = function (host, ...rest) {
  if (!loopback(host)) {
    attempts.push({ kind: "dns", host: String(host) });
    const cb = rest[rest.length - 1];
    if (typeof cb === "function") return process.nextTick(cb, new Error(`network denied: dns ${host}`));
  }
  return origLookup.call(this, host, ...rest);
};
process.on("exit", () => {
  const out = process.env.DENY_NETWORK_LOG;
  if (out) fs.writeFileSync(out, JSON.stringify({ attempts }, null, 1));
});
