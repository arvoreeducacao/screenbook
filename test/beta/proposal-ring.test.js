import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localStore } from "../../src/store/local.js";
import { Book } from "../../src/book.js";
import { createViewerServer } from "../../src/server.js";

const chrome = process.env.SCREENBOOK_CHROME || ["/Applications/Google Chrome.app/Contents/MacOS/Google Chrome", "/usr/bin/google-chrome"].find((path) => existsSync(path));

test("at 500% a proposal screen keeps its name small, clear above the screen, with no ring around it", { skip: !chrome && "no Chrome on this machine" }, async () => {
  const dir = await mkdtemp(join(tmpdir(), "screenbook-ring-"));
  const store = localStore(dir);
  const book = new Book(store);
  await book.init({ name: "Notes" });
  await book.writeScreen({
    proposal: "p",
    name: "Meeting note · keep the question · dark",
    section: "Notes",
    html: `<body style="margin:0;background:#1b1b1b;color:#eee"><h1 data-el="title">Planning</h1></body>`,
  });
  const viewer = createViewerServer({ alwaysBeta: true, store, makeThumb: async () => Buffer.from("webp"), takeShot: async () => Buffer.alloc(0) });
  await new Promise((resolve) => viewer.listen(0, "127.0.0.1", resolve));
  const { chromium } = await import("playwright-core");
  const browser = await chromium.launch({ executablePath: chrome });
  try {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
    await page.goto(`http://127.0.0.1:${viewer.address().port}/?proposal=p`, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".frame.proposal .cap");
    await page.evaluate(() => {
      for (let step = 0; step < 40 && document.querySelector("#zoom-pct").textContent !== "500%"; step++) document.querySelector("#zoom-in").click();
    });
    assert.equal(await page.textContent("#zoom-pct"), "500%");
    const geometry = await page.evaluate(() => {
      const frame = document.querySelector(".frame.proposal");
      const shotBox = frame.querySelector(".box").getBoundingClientRect();
      const name = frame.querySelector(".cap").getBoundingClientRect();
      const ring = getComputedStyle(frame.querySelector(".shot"), "::after");
      return { nameHeight: name.height, nameBottom: name.bottom, shotTop: shotBox.top, ring: ring.display };
    });
    assert.ok(geometry.nameHeight > 0 && geometry.nameHeight <= 30, `name is ${geometry.nameHeight}px tall on screen`);
    assert.ok(geometry.nameBottom <= geometry.shotTop, `name ends at ${geometry.nameBottom}, screen starts at ${geometry.shotTop}`);
    assert.equal(geometry.ring, "none");
  } finally {
    await browser.close();
    viewer.close();
  }
});
