import { test } from "node:test";
import assert from "node:assert/strict";
import { fileForHost, readStatic, viewerForHost, viewerPage, withBridges } from "../src/host.js";

test("the viewer page carries its base and keeps root assets on its own server", async () => {
  const page = await viewerPage({ base: "/storefront" });
  assert.match(page, /<meta name="screenbook-base" content="\/storefront">/);
  assert.match(page, /href="\/style\.css"/);
  assert.match(page, /src="\/app\.js"/);
});

test("another app can serve the viewer files under its own path", async () => {
  const page = await viewerPage({ base: "/api/files/abc/viewer", assets: "/screens-viewer" });
  assert.match(page, /href="\/screens-viewer\/style\.css"/);
  assert.match(page, /src="\/screens-viewer\/app\.js"/);
  assert.match(page, /src="\/screens-viewer\/logo\.svg"/);
  assert.doesNotMatch(page, /href="\/style\.css"/);
  assert.match(page, /href="\/"/);
  assert.match(page, /content="\/api\/files\/abc\/viewer"/);
});

test("the base is escaped", async () => {
  const page = await viewerPage({ base: '/x"><script>' });
  assert.doesNotMatch(page, /content="\/x"><script>/);
});

test("only the viewer's own files are served", async () => {
  const style = await readStatic("style.css");
  assert.equal(style?.type, "text/css; charset=utf-8");
  assert.equal(await readStatic("../package.json"), null);
  assert.equal(await readStatic("index.html"), null);
});

test("screen bridges go before the end of the body, or at the end when there is none", () => {
  const withBody = withBridges("<html><body><main>Hi</main></body></html>");
  assert.match(withBody, /<main>Hi<\/main><script>[\s\S]*<\/script><\/body><\/html>$/);
  assert.match(withBridges("<main>Hi</main>"), /^<main>Hi<\/main><script>/);
});

const hosted = { base: "/api/files/abc/viewer", assets: "/screens-viewer", home: "/drive", head: '<script src="/extra.js"></script>\n' };

test("another app serves the current viewer by default, under its own path, with its home and head", async () => {
  const { html, beta } = await viewerForHost(hosted);
  assert.equal(beta, true);
  assert.match(html, /src="\/screens-viewer\/_beta\/app\.js\?v=[0-9a-f]+"/);
  assert.match(html, /<meta name="screenbook-base" content="\/api\/files\/abc\/viewer">/);
  assert.match(html, /<a class="tb-home" href="\/drive" target="_top"/);
  assert.match(html, /<meta name="screenbook-products" content="off">/);
  assert.match(html, /<body class="v2 hosted">/);
  assert.match(html, /<script src="\/extra\.js"><\/script>\n<\/head>/);
  assert.doesNotMatch(html, /fonts\.googleapis\.com/);
});

test("another app serves the classic viewer to someone who chose it", async () => {
  const { html, beta } = await viewerForHost({ ...hosted, cookie: "theme=dark; screenbook_viewer=classic" });
  assert.equal(beta, false);
  assert.match(html, /src="\/screens-viewer\/app\.js"/);
  assert.match(html, /<a class="sb-home" href="\/drive" target="_top"/);
  assert.doesNotMatch(html, /_beta/);
  assert.doesNotMatch(html, /hosted/);
});

test("the hosted files are only the viewers' own", async () => {
  assert.equal((await fileForHost("style.css"))?.type, "text/css; charset=utf-8");
  assert.equal((await fileForHost("_beta/v2.css"))?.type, "text/css; charset=utf-8");
  assert.equal(await fileForHost("_beta/../package.json"), null);
  assert.equal(await fileForHost("../package.json"), null);
});

