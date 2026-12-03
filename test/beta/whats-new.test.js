import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localStore } from "../../src/store/local.js";
import { scopedStore } from "../../src/store/scoped.js";
import { Book } from "../../src/book.js";
import { createViewerServer } from "../../src/server.js";

const dir = await mkdtemp(join(tmpdir(), "screenbook-whats-new-"));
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
const CLASSIC = { Cookie: "screenbook_viewer=classic" };
const get = (path, login, extra = {}) => fetch(`${base}${path}`, { headers: { "x-login": login, "Accept-Language": "pt-BR", ...extra } }).then((response) => response.text());
const seen = (login) => fetch(`${base}/api/whats-new`, { method: "POST", headers: { "x-login": login } });

test("the new version shows what changed once per person, on the home or on a product, with only a close button", async () => {
  const first = await get("/", "ana");
  assert.match(first, /<dialog class="invite" id="whats-new"/);
  assert.match(first, /Este é o novo Screenbook/);
  assert.match(first, /Voltar à versão antiga/);
  assert.match(first, /id="whats-new-close">Fechar</);
  assert.doesNotMatch(first, /Agora não|Experimentar beta/);
  assert.match(first, /href="\/_beta\/whats-new\.css\?v=\w+"/);
  assert.match(first, /src="\/_beta\/whats-new\.js\?v=\w+"/);
  assert.match(await get("/crm/", "ana"), /id="whats-new"/);
  assert.equal((await seen("ana")).status, 204);
  assert.doesNotMatch(await get("/", "ana"), /whats-new/);
  assert.doesNotMatch(await get("/crm/", "ANA"), /whats-new/);
  assert.match(await get("/crm/", "bia"), /id="whats-new"/);
  assert.equal((await seen("ana")).status, 204);
});

test("seeing it is kept in the store, so a restart does not show it again", async () => {
  await seen("caio");
  const again = await serve();
  const text = await fetch(`${again}/`, { headers: { "x-login": "caio" } }).then((response) => response.text());
  assert.doesNotMatch(text, /whats-new/);
});

test("the old version shows nothing, and a chat key cannot mark it seen for a person", async () => {
  assert.doesNotMatch(await get("/", "dani", CLASSIC), /whats-new|invite/);
  assert.doesNotMatch(await get("/crm/", "dani", CLASSIC), /whats-new/);
  const chat = createViewerServer({ store, auth: { ...auth, user: () => ({ login: "edu", name: "edu", via: "chat" }) } });
  await new Promise((resolve) => chat.listen(0, "127.0.0.1", resolve));
  after(() => chat.close());
  await fetch(`http://127.0.0.1:${chat.address().port}/api/whats-new`, { method: "POST" });
  assert.match(await get("/", "edu"), /id="whats-new"/);
});

test("a read-only Screenbook shows nothing", async () => {
  const frozen = await serve({ notice: "Moving to the Drive" });
  for (const path of ["/", "/crm/"]) {
    const text = await fetch(`${frozen}${path}`, { headers: { "x-login": "fabi" } }).then((response) => response.text());
    assert.doesNotMatch(text, /whats-new/, path);
  }
});
