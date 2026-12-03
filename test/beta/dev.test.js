import { test } from "node:test";
import assert from "node:assert/strict";
import { distances } from "../../viewer-beta/dev.js";
import { INSPECT_BRIDGE } from "../../src/inspect-bridge.js";

const box = (x, y, w, h) => ({ x, y, w, h });
const values = (lines) => lines.map((line) => line.value).filter(Boolean);

test("two pieces side by side show one horizontal distance, the same from either piece", () => {
  const a = box(0, 0, 100, 40);
  const b = box(124.5, 10, 50, 40);
  assert.deepEqual(distances(a, b), [{ x1: 100, y1: 25, x2: 124.5, y2: 25, value: 24.5 }]);
  assert.deepEqual(values(distances(b, a)), [24.5]);
});

test("a piece inside another one shows the distance to each side, and leaves out the sides that touch", () => {
  const outer = box(0, 0, 200, 100);
  assert.deepEqual(values(distances(box(16, 8, 100, 80), outer)), [16, 84, 8, 12]);
  assert.deepEqual(values(distances(outer, box(0, 8, 200, 80))), [8, 12]);
});

test("pieces on the diagonal show both distances, with a guide line to reach the other piece", () => {
  const lines = distances(box(0, 0, 100, 40), box(140, 100, 60, 40));
  assert.deepEqual(values(lines), [40, 60]);
  assert.equal(lines.filter((line) => line.value === 0).length, 2);
});

test("a screen answers where a piece is, what it looks like and where a color or font is used", () => {
  for (const message of ["sb-at", "sb-node", "sb-match", "sb-styles"]) assert.ok(INSPECT_BRIDGE.includes(`data.type === "${message}"`), message);
});
