import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";

const PRIVATE_V4 = new BlockList();
const PRIVATE_V6 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
]) {
  PRIVATE_V4.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128],
  ["::1", 128],
  ["::ffff:0:0", 96],
  ["64:ff9b::", 96],
  ["100::", 64],
  ["2001:db8::", 32],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8],
]) {
  PRIVATE_V6.addSubnet(network, prefix, "ipv6");
}

const INLINE_SCHEMES = new Set(["data:", "blob:", "about:"]);

export function isPrivateAddress(address) {
  const bare = String(address).replace(/^\[|\]$/g, "");
  const family = isIP(bare);
  if (family === 4) return PRIVATE_V4.check(bare, "ipv4");
  if (family === 6) {
    const mapped = bare.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
    return mapped ? PRIVATE_V4.check(mapped, "ipv4") : PRIVATE_V6.check(bare, "ipv6");
  }
  return true;
}

const MAX_BODY_BYTES = 25 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 15000;
const DROPPED_REQUEST_HEADERS = new Set(["accept-encoding", "connection", "content-length", "host", "keep-alive", "proxy-connection", "transfer-encoding", "upgrade"]);
const DROPPED_RESPONSE_HEADERS = new Set(["connection", "content-encoding", "content-length", "keep-alive", "transfer-encoding"]);

function blocked(host) {
  return Object.assign(new Error(`${host} is not a public address`), { code: "SCREENBOOK_BLOCKED" });
}

export async function publicAddress(hostname, resolve = lookup) {
  const host = String(hostname ?? "").replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) throw blocked(host);
  const literal = isIP(host);
  if (literal) {
    if (isPrivateAddress(host)) throw blocked(host);
    return { address: host, family: literal };
  }
  const addresses = await resolve(host, { all: true, verbatim: true });
  if (!addresses.length || addresses.some((entry) => isPrivateAddress(entry.address))) throw blocked(host);
  const [first] = addresses;
  return { address: first.address, family: first.family ?? isIP(first.address) };
}

export function pinnedLookup(resolve = lookup) {
  return (hostname, options, callback) => {
    publicAddress(hostname, resolve).then(
      (found) => (options?.all ? callback(null, [found]) : callback(null, found.address, found.family)),
      (error) => callback(error),
    );
  };
}

export function answerHeaders(headers) {
  return Object.fromEntries(
    Object.entries(headers)
      .filter(([name]) => !DROPPED_RESPONSE_HEADERS.has(name.toLowerCase()))
      .map(([name, value]) => [name, Array.isArray(value) ? value.join(name.toLowerCase() === "set-cookie" ? "\n" : ", ") : String(value)]),
  );
}

export async function fetchPublic(raw, { method = "GET", headers = {}, body = null, resolve = lookup } = {}) {
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") throw blocked(url.protocol);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host)) await publicAddress(host, resolve);
  const { request } = await import(url.protocol === "https:" ? "node:https" : "node:http");
  const sent = Object.fromEntries(Object.entries(headers).filter(([name]) => !DROPPED_REQUEST_HEADERS.has(name.toLowerCase())));
  return new Promise((resolveFetch, reject) => {
    const outgoing = request(url, { method, headers: sent, lookup: pinnedLookup(resolve), timeout: FETCH_TIMEOUT_MS }, (incoming) => {
      const chunks = [];
      let size = 0;
      incoming.on("data", (chunk) => {
        size += chunk.length;
        if (size > MAX_BODY_BYTES) return outgoing.destroy(new Error("response too large"));
        chunks.push(chunk);
      });
      incoming.on("end", () => {
        resolveFetch({ status: incoming.statusCode, headers: answerHeaders(incoming.headers), body: Buffer.concat(chunks) });
      });
      incoming.on("error", reject);
    });
    outgoing.on("timeout", () => outgoing.destroy(new Error("request timed out")));
    outgoing.on("error", reject);
    outgoing.end(body ?? undefined);
  });
}

export async function keepToPublicNetwork(page, { resolve = lookup, fetcher = fetchPublic } = {}) {
  await page.route("**/*", async (route) => {
    const request = route.request();
    let protocol;
    try {
      protocol = new URL(request.url()).protocol;
    } catch {
      return route.abort("blockedbyclient");
    }
    if (INLINE_SCHEMES.has(protocol)) return route.continue();
    if (protocol !== "http:" && protocol !== "https:") return route.abort("blockedbyclient");
    try {
      const response = await fetcher(request.url(), {
        method: request.method(),
        headers: await request.allHeaders(),
        body: request.postDataBuffer(),
        resolve,
      });
      return route.fulfill(response);
    } catch {
      return route.abort("blockedbyclient");
    }
  });
  await page.routeWebSocket(/.*/, (socket) => socket.close());
}
