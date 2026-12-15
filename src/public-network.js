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

export async function isPublicUrl(raw, resolve = lookup) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (INLINE_SCHEMES.has(url.protocol)) return true;
  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host || host === "localhost" || host.endsWith(".localhost")) return false;
  if (isIP(host)) return !isPrivateAddress(host);
  try {
    const addresses = await resolve(host, { all: true, verbatim: true });
    return addresses.length > 0 && addresses.every((entry) => !isPrivateAddress(entry.address));
  } catch {
    return false;
  }
}

export async function keepToPublicNetwork(page, resolve = lookup) {
  await page.route("**/*", async (route) => {
    if (await isPublicUrl(route.request().url(), resolve)) return route.continue();
    return route.abort("blockedbyclient");
  });
  await page.routeWebSocket(/.*/, (socket) => socket.close());
}
