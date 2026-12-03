import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localStore } from "../../src/store/local.js";
import { scopedStore } from "../../src/store/scoped.js";
import { Book } from "../../src/book.js";
import { createViewerServer } from "../../src/server.js";

const dir = await mkdtemp(join(tmpdir(), "screenbook-invite-"));
const store = localStore(dir);
await new Book(scopedStore(store, "crm")).init({ name: "CRM" });

const auth = {
  user: (request) => (request.headers["x-login"] ? { login: request.headers["x-login"], name: request.headers["x-login"] } : null),
  userFromToken: async () => null,
  handle: (request, response) => response.end(),
  redirect: (response, location) => {
    response.writeHead(302, { Location: location });
    response.end();
  },
};

async function serve(options = {}) {
  const server = createViewerServer({ store, auth, ...options });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  after(() => server.close());
  return `http://127.0.0.1:${server.address().port}`;
}

const base = await serve();
const home = (login, extra = {}) => fetch(`${base}/`, { headers: { "x-login": login, "Accept-Language": "pt-BR", ...extra } }).then((response) => response.text());
const answer = (login) => fetch(`${base}/api/beta-invite`, { method: "POST", headers: { "x-login": login } });

test("the old home invites each person to the beta until they answer, once on any browser", async () => {
  const first = await home("ana");
  assert.match(first, /<dialog class="invite" id="beta-invite"/);
  assert.match(first, /Experimente o novo Screenbook/);
  assert.match(first, /id="invite-later">Agora não</);
  assert.match(first, /id="invite-try">Experimentar beta</);
  assert.equal((await answer("ana")).status, 204);
  assert.doesNotMatch(await home("ana"), /beta-invite/);
  assert.doesNotMatch(await home("ANA"), /beta-invite/);
  assert.match(await home("bia"), /beta-invite/);
  assert.equal((await answer("ana")).status, 204);
});

test("the answer is kept in the store, so a restart does not ask again", async () => {
  await answer("caio");
  const again = await serve();
  const text = await fetch(`${again}/`, { headers: { "x-login": "caio" } }).then((response) => response.text());
  assert.doesNotMatch(text, /beta-invite/);
});

test("nobody is invited inside the beta, and a chat key cannot answer for a person", async () => {
  assert.doesNotMatch(await home("dani", { Cookie: "screenbook_viewer=beta" }), /beta-invite/);
  const chat = createViewerServer({ store, auth: { ...auth, user: () => ({ login: "edu", name: "edu", via: "chat" }) } });
  await new Promise((resolve) => chat.listen(0, "127.0.0.1", resolve));
  after(() => chat.close());
  await fetch(`http://127.0.0.1:${chat.address().port}/api/beta-invite`, { method: "POST" });
  assert.match(await home("edu"), /beta-invite/);
});

test("a read-only Screenbook shows no invite", async () => {
  const frozen = await serve({ notice: "Moving to the Drive" });
  const text = await fetch(`${frozen}/`, { headers: { "x-login": "fabi" } }).then((response) => response.text());
  assert.doesNotMatch(text, /beta-invite/);
});
