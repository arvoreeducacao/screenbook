import { test } from "node:test";
import assert from "node:assert/strict";
import * as old from "../../viewer/board-model.js";
import * as beta from "../../viewer-beta/board-model.js";

const made = [
  { id: "hex", type: "shape", shape: "hexagon", x: 0, y: 0, w: 200, h: 120, text: "Start", bold: true, align: "left", size: 24, locked: true },
  { id: "rect", type: "shape", shape: "rect", x: 300, y: 0, w: 200, h: 120, text: "End" },
  { id: "note", type: "sticky", x: 600, y: 0, w: 200, h: 200, text: "Note", size: 30, bold: true },
  { id: "wire", type: "connector", from: { id: "hex", side: "e" }, to: { id: "rect", side: "w" }, style: "elbow", dash: "dashed", start: "arrow" },
  { id: "grid", type: "table", x: 0, y: 300, rows: [["Name", "Plan"], ["Acme", "Pro"]], header: true },
  { id: "pic", type: "image", x: 300, y: 300, w: 100, h: 100, src: "a.png" },
  { id: "site", type: "link", x: 600, y: 300, url: "https://example.com", text: "Docs" },
  { id: "snippet", type: "code", x: 900, y: 300, text: "const a = 1;", lang: "javascript" },
];

const board = { rev: 1, items: beta.expandOps(beta.emptyBoard(), made.map((item) => ({ op: "add", item })), { by: "ana" }).items };
const ids = Object.keys(board.items);

test("an item made in the beta and deleted in the old version comes back whole", () => {
  const removed = old.expandOps(board, ids.map((id) => ({ op: "delete", id })));
  assert.deepEqual(removed.items, {});
  const undo = old.invertOps(board.items, removed.ops);
  const back = old.expandOps({ rev: 2, items: {} }, undo, { by: "bia" });
  assert.deepEqual(back.items, board.items);
  assert.deepEqual(beta.expandOps({ rev: 2, items: {} }, back.ops, { by: "bia" }).items, board.items);
});

test("moving a beta item in the old version changes only its place", () => {
  for (const id of ids.filter((key) => key !== "wire")) {
    const { ops } = old.expandOps(board, [{ op: "update", id, set: { x: 40, y: 50 } }]);
    assert.deepEqual(ops, [{ op: "update", id, set: { x: 40, y: 50 } }], id);
    const saved = beta.expandOps(board, ops).items[id];
    assert.deepEqual(saved, { ...board.items[id], x: 40, y: 50 }, id);
  }
});
