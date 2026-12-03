import { test } from "node:test";
import assert from "node:assert/strict";
import { readStatic, viewerPage, withBridges } from "../src/host.js";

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
