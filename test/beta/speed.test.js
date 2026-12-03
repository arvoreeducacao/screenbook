import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir } from "node:fs/promises";
import { get } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { brotliDecompressSync, gunzipSync } from "node:zlib";
import { localStore } from "../../src/store/local.js";
import { Book } from "../../src/book.js";
import { pinAssets, pinImports } from "../../src/beta.js";
import { createViewerServer } from "../../src/server.js";

const dir = await mkdtemp(join(tmpdir(), "screenbook-speed-"));
const store = localStore(dir);
const book = new Book(store);
await book.init({ name: "CRM" });
await book.writeScreen({ proposal: "p", name: "List", section: "Deals", html: "<body><p data-el='row'>a</p></body>" });

const server = createViewerServer({ alwaysBeta: true, store });
await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(() => server.close());

function raw(path, headers = {}) {
  return new Promise((resolve, reject) => {
    get(`${base}${path}`, { headers }, (response) => {
      const chunks = [];
      response.on("data", (chunk) => chunks.push(chunk));
      response.on("end", () => resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(chunks) }));
    }).on("error", reject);
  });
}

async function pinnedVersion() {
  const html = await (await fetch(`${base}/`)).text();
  return html.match(/src="\/_beta\/app\.js\?v=(\w+)"/)[1];
}

test("an overview that did not change answers 304 with no body, and a change sends it again", async () => {
  const first = await fetch(`${base}/api/overview`);
  const tag = first.headers.get("etag");
  assert.ok(tag);
  await first.json();
  const same = await raw("/api/overview", { "If-None-Match": tag });
  assert.equal(same.status, 304);
  assert.equal(same.body.length, 0);
  await book.writeScreen({ proposal: "p", name: "Card", section: "Deals", html: "<body><p>b</p></body>" });
  const changed = await raw("/api/overview", { "If-None-Match": tag });
  assert.equal(changed.status, 200);
  assert.notEqual(changed.headers.etag, tag);
});

test("the viewer page pins every viewer file to one version, and a pinned file is cached for good", async () => {
  const html = await (await fetch(`${base}/`)).text();
  const version = await pinnedVersion();
  for (const file of ["style.css", "v2.css", "board.css", "app.js"]) assert.ok(html.includes(`/_beta/${file}?v=${version}`), file);
  const pinned = await raw(`/_beta/app.js?v=${version}`);
  assert.equal(pinned.status, 200);
  assert.match(pinned.headers["cache-control"], /immutable/);
  assert.match(pinned.body.toString("utf8"), new RegExp(`from "\\./inspect\\.js\\?v=${version}"`));
  const loose = await raw("/_beta/app.js");
  assert.equal(loose.headers["cache-control"], "no-cache");
  assert.doesNotMatch(loose.body.toString("utf8"), /\?v=/);
  const again = await raw("/_beta/app.js", { "If-None-Match": loose.headers.etag });
  assert.equal(again.status, 304);
});

test("no pinned module imports a sibling without the version, so no module loads twice", async () => {
  const version = await pinnedVersion();
  const viewer = new URL("../../viewer-beta/", import.meta.url);
  const modules = (await readdir(viewer)).filter((file) => file.endsWith(".js"));
  const served = [];
  for (const file of modules) {
    const response = await raw(`/_beta/${file}?v=${version}`);
    if (response.status !== 200) continue;
    served.push(file);
    const source = response.body.toString("utf8");
    const loose = source.match(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["']\.\/[\w.-]+\.js["']/g);
    assert.equal(loose, null, `${file} still imports ${loose}`);
  }
  assert.ok(served.includes("app.js") && served.includes("board.js") && served.includes("proto.js"));
});

test("text answers are compressed for browsers that accept it", async () => {
  const file = await readFile(new URL("../../viewer-beta/app.js", import.meta.url));
  const brotli = await raw("/_beta/app.js", { "Accept-Encoding": "gzip, deflate, br" });
  assert.equal(brotli.headers["content-encoding"], "br");
  assert.equal(brotli.headers.vary, "Accept-Encoding");
  assert.ok(brotliDecompressSync(brotli.body).equals(file));
  assert.ok(brotli.body.length < file.length / 3);
  for (let n = 0; n < 12; n += 1) await book.writeScreen({ proposal: "p", name: `Step ${n}`, section: "Deals", html: "<body><p>c</p></body>" });
  const gzip = await raw("/api/overview", { "Accept-Encoding": "gzip" });
  assert.equal(gzip.headers["content-encoding"], "gzip");
  assert.equal(JSON.parse(gunzipSync(gzip.body)).project.name, "CRM");
  const plain = await raw("/_beta/app.js");
  assert.equal(plain.headers["content-encoding"], undefined);
  assert.ok(plain.body.equals(file));
});

test("pinning touches only viewer files, in static, side-effect and dynamic imports", () => {
  const source = [
    'import { a } from "./board.js";',
    'import "./chrome.js";',
    'const late = await import("./proto.js");',
    'export { b } from "./menu.js";',
    'import { c } from "./not-served.js";',
    'const text = "./board.js";',
  ].join("\n");
  const out = pinImports(source, "v1");
  assert.match(out, /from "\.\/board\.js\?v=v1"/);
  assert.match(out, /import "\.\/chrome\.js\?v=v1"/);
  assert.match(out, /import\("\.\/proto\.js\?v=v1"\)/);
  assert.match(out, /from "\.\/menu\.js\?v=v1"/);
  assert.match(out, /from "\.\/not-served\.js"/);
  assert.match(out, /const text = "\.\/board\.js";/);
  assert.equal(pinAssets('<link href="/v2.css"><img src="/elsewhere.png"><script src="/app.js"></script>', "v1"), '<link href="/_beta/v2.css?v=v1"><img src="/elsewhere.png"><script src="/_beta/app.js?v=v1"></script>');
});
