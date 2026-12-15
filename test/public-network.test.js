import { test } from "node:test";
import assert from "node:assert/strict";
import { isPrivateAddress, isPublicUrl, keepToPublicNetwork } from "../src/public-network.js";

const resolver = (table) => async (host) => {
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

test("a url passes only when every address it resolves to is public", async () => {
  const resolve = resolver({ "cdn.example.com": ["93.184.216.34"], "inside.example.com": ["10.0.0.5"], "mixed.example.com": ["93.184.216.34", "10.0.0.5"] });
  assert.ok(await isPublicUrl("https://cdn.example.com/a.png", resolve));
  assert.ok(await isPublicUrl("data:image/png;base64,AAAA", resolve));
  assert.ok(await isPublicUrl("about:blank", resolve));
  assert.ok(!(await isPublicUrl("http://inside.example.com/", resolve)));
  assert.ok(!(await isPublicUrl("http://mixed.example.com/", resolve)));
  assert.ok(!(await isPublicUrl("http://unknown.example.com/", resolve)));
  assert.ok(!(await isPublicUrl("http://169.254.169.254/latest/meta-data/", resolve)));
  assert.ok(!(await isPublicUrl("http://[::1]:4600/api/me", resolve)));
  assert.ok(!(await isPublicUrl("http://localhost:4600/", resolve)));
  assert.ok(!(await isPublicUrl("http://app.localhost/", resolve)));
  assert.ok(!(await isPublicUrl("file:///etc/passwd", resolve)));
  assert.ok(!(await isPublicUrl("ftp://cdn.example.com/", resolve)));
});

test("the page lets public requests through and aborts the rest and every websocket", async () => {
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
  await keepToPublicNetwork(page, resolver({ "cdn.example.com": ["93.184.216.34"] }));
  const route = (url) => ({ request: () => ({ url: () => url }), continue: async () => calls.push(["continue", url]), abort: async (reason) => calls.push(["abort", url, reason]) });
  await handler(route("https://cdn.example.com/a.png"));
  await handler(route("http://10.0.0.1/"));
  assert.deepEqual(calls, [["continue", "https://cdn.example.com/a.png"], ["abort", "http://10.0.0.1/", "blockedbyclient"]]);
  let closed = false;
  socketHandler({ close: () => (closed = true) });
  assert.ok(closed);
});
