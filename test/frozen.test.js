import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localStore } from "../src/store/local.js";
import { Book } from "../src/book.js";
import { createViewerServer } from "../src/server.js";
import { frozenStore } from "../src/store/frozen.js";

const notice = "Screens moved to the new Drive & are read only here.";
const dir = await mkdtemp(join(tmpdir(), "screenbook-frozen-"));
const store = localStore(dir);
const book = new Book(store);
await book.init({ name: "CRM" });
await book.writeScreen({ proposal: "p", name: "List", section: "Deals", html: "<body><p data-el='row'>a</p></body>" });

const frozen = frozenStore(store, notice);
const ai = { userFromToken: () => null, handle: () => { throw new Error("the AI must be off"); } };
const server = createViewerServer({ store: frozen, notice, ai });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

const json = (body) => ({ method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });

test("reading still works while frozen", async () => {
  const overview = await (await fetch(`${base}/api/overview`)).json();
  assert.equal(overview.screens[0].id, "list");
  const html = await fetch(`${base}/api/screens/list/v1.html`);
  assert.equal(html.status, 200);
});

test("every write is refused with the notice", async () => {
  const comment = await fetch(`${base}/api/comments`, json({ screen: "list", version: 1, text: "hi", author: "Ada" }));
  assert.equal(comment.status, 503);
  assert.equal((await comment.json()).error, notice);
  const approve = await fetch(`${base}/api/proposals/p/approve`, json({ by: "Ada" }));
  assert.equal(approve.status, 503);
  const rpc = await fetch(`${base}/api/rpc`, json({ method: "writeScreen", args: [{ proposal: "p", name: "Two", section: "Deals", html: "<p>b</p>" }] }));
  assert.equal(rpc.status, 503);
  assert.equal((await new Book(store).screens()).length, 1);
});

test("pictures, presence and keys can still be saved", async () => {
  await frozen.write("screens/list/v1.png", Buffer.from("png"));
  await frozen.write("screens/list/v1.thumb.abc.webp", Buffer.from("webp"));
  await frozen.write("presence/claude.json", "{}");
  await frozen.write("_keys/abc.json", "{}");
  await assert.rejects(frozen.write("_accounts/abc/credentials.json", "{}"), { status: 503 });
  await assert.rejects(frozen.write("screens/list/meta.json", "{}"), { status: 503 });
  await assert.rejects(frozen.append("comments/list.jsonl", "{}\n"), { status: 503 });
});

test("the AI is off while frozen", async () => {
  const me = await (await fetch(`${base}/api/me`)).json();
  assert.equal(me.ai, false);
});

test("the viewer shows the notice, escaped", async () => {
  const page = await (await fetch(`${base}/`)).text();
  assert.match(page, /<div class="frozen-notice" role="status">Screens moved to the new Drive &amp; are read only here\.<\/div>/);
});
