import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localStore } from "../src/store/local.js";
import { Book } from "../src/book.js";
import { createViewerServer } from "../src/server.js";

const chrome = process.env.SCREENBOOK_CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((path) => existsSync(path));

for (const viewer of ["classic", "beta"]) {
  test(`${viewer}: a proposal opened while still empty stays in focus, and the link to its first screen opens it`, { skip: !chrome && "no Chrome on this machine" }, async () => {
    const dir = await mkdtemp(join(tmpdir(), "screenbook-follow-"));
    const store = localStore(dir);
    const book = new Book(store);
    await book.init({ name: "Shop" });
    await book.writeScreen({ proposal: "cart", name: "Cart", section: "Shop", html: `<main data-el="items">Items</main>` });
    await book.approve("cart", "ada");
    await book.writeJson("proposals/home/proposal.json", {
      id: "home",
      title: "How does the home look?",
      status: "open",
      createdBy: "agent",
      createdAt: new Date().toISOString(),
      screens: {},
    });
    const server = createViewerServer({ store, makeThumb: async () => Buffer.from("webp"), takeShot: async () => Buffer.alloc(0) });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const { chromium } = await import("playwright-core");
    const browser = await chromium.launch({ executablePath: chrome });
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, extraHTTPHeaders: { Cookie: `screenbook_viewer=${viewer}` } });
      await page.goto(`http://127.0.0.1:${server.address().port}/?proposal=home`, { waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => document.querySelector("#zoom-pct")?.textContent.endsWith("%"));
      await page.waitForTimeout(500);
      assert.equal(await page.locator(".frame").count(), 0, "the approved Cart screen stays out of an empty proposal's view");
      assert.notEqual(await page.textContent("#toast"), "This proposal has no screens here.");

      const drawn = await book.writeScreen({ proposal: "home", name: "Home", section: "Shop", html: `<main data-el="hello">Hello</main>` });
      await page.evaluate((hash) => {
        location.hash = hash;
      }, `${drawn.screen}/v${drawn.version}`);
      await page.waitForFunction(() => !document.querySelector("#overlay").hidden, null, { timeout: 5000 });
    } finally {
      await browser.close();
      server.close();
    }
  });
}
