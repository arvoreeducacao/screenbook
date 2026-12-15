import { test } from "node:test";
import assert from "node:assert/strict";
import { serveAccess, isLocalHost } from "../src/serve-access.js";

const check = async () => true;

test("a local server without sign-in starts open", () => {
  assert.deepEqual(serveAccess({ host: "127.0.0.1", login: false, env: {} }), { canRead: null });
  assert.ok(isLocalHost("::1"));
  assert.ok(!isLocalHost("0.0.0.0"));
});

test("a server on the network refuses to start without sign-in", () => {
  assert.throws(() => serveAccess({ host: "0.0.0.0", login: false, env: {} }), /no sign-in/);
});

test("an open server on the network needs to be asked for by name", () => {
  assert.deepEqual(serveAccess({ host: "0.0.0.0", login: false, env: { SCREENBOOK_ALLOW_ANONYMOUS: "1" } }), { canRead: null });
  assert.throws(() => serveAccess({ host: "0.0.0.0", login: false, env: { SCREENBOOK_ALLOW_ANONYMOUS: "true" } }), /no sign-in/);
});

test("an access repository without the app credentials refuses to start", () => {
  assert.throws(
    () => serveAccess({ host: "0.0.0.0", login: true, accessRepo: "acme/screens", repoCheck: null, storeCheck: check, env: {} }),
    /SCREENBOOK_GITHUB_APP_ID/,
  );
});

test("sign-in with nothing to check who may read refuses to start, even locally", () => {
  assert.throws(() => serveAccess({ host: "127.0.0.1", login: true, env: {} }), /any GitHub account/);
});

test("sign-in uses the access repository first, then the store", () => {
  const repoCheck = async () => false;
  assert.equal(serveAccess({ host: "0.0.0.0", login: true, accessRepo: "acme/screens", repoCheck, storeCheck: check, env: {} }).canRead, repoCheck);
  assert.equal(serveAccess({ host: "0.0.0.0", login: true, storeCheck: check, env: {} }).canRead, check);
});
