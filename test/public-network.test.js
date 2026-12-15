import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { answerHeaders, isPrivateAddress, publicAddress, pinnedLookup, fetchPublic, keepToPublicNetwork } from "../src/public-network.js";

const resolver = (table, calls = []) => async (host) => {
  calls.push(host);
  if (!(host in table)) throw new Error("ENOTFOUND");
  return table[host].map((address) => ({ address }));
};

test("internal, loopback, metadata and mapped addresses are private", () => {
  for (const address of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "[::1]"]) {
    assert.ok(isPrivateAddress(address), address);
  }
  for (const address of ["8.8.8.8", "140.82.112.3", "2606:4700::1111", "::ffff:8.8.8.8"]) {
    assert.ok(!isPrivateAddress(address), address);
  }
  assert.ok(isPrivateAddress("not-an-ip"));
});

test("a host passes only when every address it resolves to is public", async () => {
  const resolve = resolver({ "cdn.example.com": ["93.184.216.34"], "inside.example.com": ["10.0.0.5"], "mixed.example.com": ["93.184.216.34", "10.0.0.5"] });
  assert.deepEqual(await publicAddress("cdn.example.com", resolve), { address: "93.184.216.34", family: 4 });
  assert.deepEqual(await publicAddress("8.8.8.8", resolve), { address: "8.8.8.8", family: 4 });
  for (const host of ["inside.example.com", "mixed.example.com", "unknown.example.com", "169.254.169.254", "[::1]", "localhost", "app.localhost", ""]) {
    await assert.rejects(publicAddress(host, resolve), undefined, host);
  }
});

test("the connection uses the very address that was checked, resolving once", async () => {
  const calls = [];
  const lookup = pinnedLookup(resolver({ "cdn.example.com": ["93.184.216.34"] }, calls));
  const one = await new Promise((done) => lookup("cdn.example.com", {}, (error, address, family) => done({ error, address, family })));
  assert.deepEqual(one, { error: null, address: "93.184.216.34", family: 4 });
  const all = await new Promise((done) => lookup("cdn.example.com", { all: true }, (error, list) => done({ error, list })));
  assert.deepEqual(all, { error: null, list: [{ address: "93.184.216.34", family: 4 }] });
  assert.deepEqual(calls, ["cdn.example.com", "cdn.example.com"]);
  const refused = await new Promise((done) => pinnedLookup(resolver({ "rebind.example.com": ["127.0.0.1"] }))("rebind.example.com", {}, (error) => done(error)));
  assert.equal(refused.code, "SCREENBOOK_BLOCKED");
});

test("a fetch never reaches a private address, by name or by number", async () => {
  let hits = 0;
  const inside = createServer((request, response) => {
    hits += 1;
    response.end("secret");
  });
  await new Promise((done) => inside.listen(0, "127.0.0.1", done));
  const { port } = inside.address();
  try {
    await assert.rejects(fetchPublic(`http://127.0.0.1:${port}/`));
    await assert.rejects(fetchPublic(`http://rebind.example.com:${port}/`, { resolve: resolver({ "rebind.example.com": ["127.0.0.1"] }) }));
    await assert.rejects(fetchPublic(`http://localhost:${port}/`));
    await assert.rejects(fetchPublic("file:///etc/passwd"));
    assert.equal(hits, 0);
  } finally {
    inside.close();
  }
});

test("the page answers public requests from the pinned fetch and aborts the rest and every websocket", async () => {
  const calls = [];
  let handler = null;
  let socketHandler = null;
  const page = {
    route: async (pattern, fn) => {
      handler = fn;
    },
    routeWebSocket: async (pattern, fn) => {
      socketHandler = fn;
    },
  };
  const fetcher = async (url) => {
    if (url.includes("10.0.0.1")) throw new Error("blocked");
    return { status: 200, headers: { "content-type": "image/png" }, body: Buffer.from("png") };
  };
  await keepToPublicNetwork(page, { fetcher });
  const route = (url) => ({
    request: () => ({ url: () => url, method: () => "GET", allHeaders: async () => ({}), postDataBuffer: () => null }),
    continue: async () => calls.push(["continue", url]),
    fulfill: async (response) => calls.push(["fulfill", url, response.status]),
    abort: async (reason) => calls.push(["abort", url, reason]),
  });
  await handler(route("https://cdn.example.com/a.png"));
  await handler(route("http://10.0.0.1/"));
  await handler(route("data:image/png;base64,AAAA"));
  await handler(route("file:///etc/passwd"));
  assert.deepEqual(calls, [
    ["fulfill", "https://cdn.example.com/a.png", 200],
    ["abort", "http://10.0.0.1/", "blockedbyclient"],
    ["continue", "data:image/png;base64,AAAA"],
    ["abort", "file:///etc/passwd", "blockedbyclient"],
  ]);
  let closed = false;
  socketHandler({ close: () => (closed = true) });
  assert.ok(closed);
});

test("a public answer keeps each cookie apart and drops the encoding headers", () => {
  assert.deepEqual(answerHeaders({ "set-cookie": ["a=1", "b=2"], "content-type": "image/png", "content-encoding": "gzip", "content-length": "3", vary: ["accept", "origin"] }), {
    "set-cookie": "a=1\nb=2",
    "content-type": "image/png",
    vary: "accept, origin",
  });
});
