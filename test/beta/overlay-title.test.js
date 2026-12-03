import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const css = await readFile(new URL("../../viewer-beta/ui.css", import.meta.url), "utf8");
const app = await readFile(new URL("../../viewer-beta/app.js", import.meta.url), "utf8");

function declarations(selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const rules = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  assert.ok(rules.length > 0, `${selector} has a rule in ui.css`);
  return Object.fromEntries(
    rules.flatMap((rule) =>
      rule[1]
        .split(";")
        .map((part) => part.split(":").map((piece) => piece.trim()))
        .filter(([name, value]) => name && value),
    ),
  );
}

test("a long screen name is cut with an ellipsis instead of running under the version tabs", () => {
  const name = declarations(".ov-title b");
  assert.equal(name["white-space"], "nowrap");
  assert.equal(name.overflow, "hidden");
  assert.equal(name["text-overflow"], "ellipsis");
  assert.equal(name["min-width"], "0");
});

test("the line under the name gives up its room before the name does", () => {
  const meta = declarations(".ov-title span");
  assert.equal(meta.overflow, "hidden");
  assert.equal(meta["text-overflow"], "ellipsis");
  assert.ok(Number(meta["flex-shrink"]) > 1);
});

test("the whole name and line stay readable on hover", () => {
  assert.match(app, /overlayName\.title = overlayName\.textContent/);
  assert.match(app, /overlayMeta\.title = overlayMeta\.textContent/);
});
