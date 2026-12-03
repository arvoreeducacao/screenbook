import { test } from "node:test";
import assert from "node:assert/strict";
import { applyOps, expandOps, itemBox, matching, sectionMembers } from "../../viewer-beta/board-model.js";

let counter = 0;
const makeId = () => `n${++counter}`;

function run(items, ops) {
  const result = expandOps({ rev: 0, items }, ops, { makeId });
  return { ...result, items: applyOps(items, result.ops) };
}

function board(ops) {
  return run({}, ops).items;
}

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

test("update and front take a list of ids or a where filter, like a batch change in FigJam", () => {
  const items = board([
    { op: "add", item: { id: "a", type: "sticky", text: "one", color: "yellow", x: 0, y: 0 } },
    { op: "add", item: { id: "b", type: "sticky", text: "two", color: "yellow", x: 240, y: 0 } },
    { op: "add", item: { id: "c", type: "sticky", text: "three", color: "pink", x: 480, y: 0 } },
  ]);
  const byIds = run(items, [{ op: "update", ids: ["a", "c"], set: { color: "green" } }]).items;
  assert.deepEqual(["a", "b", "c"].map((id) => byIds[id].color), ["green", "yellow", "green"]);
  const byWhere = run(items, [{ op: "update", where: { type: "sticky", color: "yellow" }, set: { bold: true } }]).items;
  assert.deepEqual(["a", "b", "c"].map((id) => byWhere[id].bold ?? false), [true, true, false]);
  assert.deepEqual(matching(items, { text: "TWO" }).map((item) => item.id), ["b"]);
});

test("moving a section carries what sits inside it, unless contents is false", () => {
  const items = board([
    { op: "add", item: { id: "s", type: "section", text: "Ideas", x: 0, y: 0, w: 600, h: 400 } },
    { op: "add", item: { id: "a", type: "sticky", text: "in", x: 40, y: 80 } },
    { op: "add", item: { id: "out", type: "sticky", text: "out", x: 900, y: 0 } },
  ]);
  const carried = run(items, [{ op: "move", id: "s", dx: 100, dy: 50 }]).items;
  assert.deepEqual([carried.s.x, carried.s.y, carried.a.x, carried.a.y, carried.out.x], [100, 50, 140, 130, 900]);
  const alone = run(items, [{ op: "move", id: "s", x: 1000, y: 0, contents: false }]).items;
  assert.deepEqual([alone.s.x, alone.a.x], [1000, 40]);
  const several = run(items, [{ op: "move", ids: ["a", "out"], dx: 10 }]).items;
  assert.deepEqual([several.a.x, several.out.x], [50, 910]);
});

test("duplicate copies items with the connector between them, wired to the copies", () => {
  const items = board([
    { op: "add", item: { id: "a", type: "shape", text: "Start", x: 0, y: 0 } },
    { op: "add", item: { id: "b", type: "shape", text: "End", x: 300, y: 0 } },
    { op: "connect", from: "a", to: "b", text: "go" },
    { op: "add", item: { id: "c", type: "shape", text: "Other", x: 600, y: 0 } },
    { op: "connect", from: "b", to: "c" },
  ]);
  const result = run(items, [{ op: "duplicate", ids: ["a", "b"], dy: 300 }]);
  const copyA = result.items[result.copies.a];
  const copyB = result.items[result.copies.b];
  assert.deepEqual([copyA.text, copyA.x, copyA.y, copyB.y], ["Start", 0, 300, 300]);
  const wires = Object.values(result.items).filter((item) => item.type === "connector");
  assert.equal(wires.length, 3);
  assert.ok(wires.some((wire) => wire.from.id === copyA.id && wire.to.id === copyB.id && wire.text === "go"));
  assert.ok(!wires.some((wire) => wire.from.id === copyB.id));
});

test("align, distribute and tidy line items up without overlaps", () => {
  const items = board([
    { op: "add", item: { id: "a", type: "sticky", x: 0, y: 10 } },
    { op: "add", item: { id: "b", type: "sticky", x: 330, y: 70, w: 100, h: 100 } },
    { op: "add", item: { id: "c", type: "sticky", x: 900, y: 40 } },
  ]);
  const top = run(items, [{ op: "align", ids: ["a", "b", "c"], to: "top" }]).items;
  assert.deepEqual(["a", "b", "c"].map((id) => top[id].y), [10, 10, 10]);
  const middle = run(items, [{ op: "align", ids: ["a", "b"], to: "middle" }]).items;
  assert.equal(middle.b.y + 50, middle.a.y + 100);
  const even = run(items, [{ op: "distribute", ids: ["c", "a", "b"] }]).items;
  assert.equal(even.b.x - (even.a.x + 200), even.c.x - (even.b.x + 100));
  const gapped = run(items, [{ op: "distribute", ids: ["a", "b", "c"], gap: 20 }]).items;
  assert.deepEqual([gapped.a.x, gapped.b.x, gapped.c.x], [0, 220, 340]);
  const grid = run(items, [{ op: "tidy", ids: ["a", "b", "c"], columns: 2, gap: 30 }]).items;
  const boxes = ["a", "b", "c"].map((id) => itemBox(grid[id]));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) assert.ok(!overlaps(boxes[i], boxes[j]));
  assert.equal(grid.c.y, grid.a.y + 200 + 30);
});

test("group into an existing section places the items inside it and grows it; fit wraps it around its contents", () => {
  const items = board([
    { op: "add", item: { id: "s", type: "section", text: "Done", x: 0, y: 0, w: 320, h: 320 } },
    { op: "add", item: { id: "in", type: "sticky", x: 40, y: 60 } },
    { op: "add", item: { id: "x", type: "sticky", x: 900, y: 900 } },
    { op: "add", item: { id: "y", type: "sticky", x: 1200, y: 900 } },
  ]);
  const grouped = run(items, [{ op: "group", section: "s", ids: ["x", "y"] }]).items;
  assert.deepEqual(sectionMembers(grouped.s, grouped).map((item) => item.id).sort(), ["in", "x", "y"]);
  assert.ok(!overlaps(itemBox(grouped.in), itemBox(grouped.x)));
  const fitted = run(items, [{ op: "fit", id: "s" }]).items;
  assert.deepEqual(sectionMembers(fitted.s, fitted).map((item) => item.id), ["in"]);
  assert.ok(fitted.s.w < 320 && fitted.s.h < 340);
});

test("replace swaps words in text and table cells, ignoring case unless asked", () => {
  const items = board([
    { op: "add", item: { id: "a", type: "sticky", text: "Aluno lê" } },
    { op: "add", item: { id: "t", type: "table", rows: [["Quem", "O quê"], ["aluno", "lê"]] } },
    { op: "add", item: { id: "b", type: "text", text: "Professor" } },
  ]);
  const swapped = run(items, [{ op: "replace", find: "aluno", with: "estudante" }]);
  assert.equal(swapped.items.a.text, "estudante lê");
  assert.deepEqual(swapped.items.t.rows[1], ["estudante", "lê"]);
  assert.equal(swapped.ops.filter((op) => op.op === "update").length, 2);
  const exact = run(items, [{ op: "replace", find: "aluno", with: "x", case: true }]).items;
  assert.equal(exact.a.text, "Aluno lê");
});

test("deleting a section keeps its contents unless contents is true", () => {
  const items = board([
    { op: "add", item: { id: "s", type: "section", x: 0, y: 0, w: 600, h: 400 } },
    { op: "add", item: { id: "a", type: "sticky", x: 40, y: 80 } },
  ]);
  assert.deepEqual(Object.keys(run(items, [{ op: "delete", id: "s" }]).items), ["a"]);
  assert.deepEqual(Object.keys(run(items, [{ op: "delete", id: "s", contents: true }]).items), []);
  assert.throws(() => run(items, [{ op: "spin", id: "a" }]), /use add, update, move, delete, duplicate/);
});

async function boardTools() {
  const { mkdtemp } = await import("node:fs/promises");
  const { tmpdir } = await import("node:os");
  const { join } = await import("node:path");
  const { localStore } = await import("../../src/store/local.js");
  const { Book } = await import("../../src/book.js");
  const { buildTools } = await import("../../src/mcp.js");
  const book = new Book(localStore(await mkdtemp(join(tmpdir(), "screenbook-board-ops-"))));
  await book.init({ name: "CRM" });
  const shots = [];
  const tools = buildTools(book, {
    presence: null,
    boardShot: async (target, request) => {
      shots.push(request);
      return { png: Buffer.from("board-png"), width: 1600, height: 900 };
    },
  });
  const made = await book.createPage({ name: "Brainstorm", kind: "board", by: "claude" });
  return { book, tools, shots, page: made.id };
}

test("the MCP finds board items by text and type, and pictures a board, a part of it or the items found", async () => {
  const { tools, shots, page } = await boardTools();
  await tools.write_board.run({
    page,
    ops: [
      { op: "add", item: { id: "a", type: "sticky", text: "Login lento", x: 0, y: 0 } },
      { op: "add", item: { id: "b", type: "shape", text: "Login", x: 400, y: 0 } },
      { op: "add", item: { id: "c", type: "sticky", text: "Busca", x: 800, y: 600 } },
    ],
  });
  const found = JSON.parse((await tools.read_board.run({ page, find: "login", type: "sticky" })).content[0].text);
  assert.deepEqual(found.items.map((item) => item.id), ["a"]);
  const whole = await tools.screenshot.run({ page });
  assert.equal(whole.content[1].type, "image");
  assert.deepEqual(shots[0], { page, bounds: [0, 0, 1000, 800] });
  await tools.screenshot.run({ page, find: "login" });
  assert.deepEqual(shots[1].bounds, [0, 0, 580, 200]);
  await tools.screenshot.run({ page, near: [100, 100, 300, 200] });
  assert.deepEqual(shots[2].bounds, [100, 100, 400, 300]);
  const none = await tools.screenshot.run({ page, find: "nada" }).catch((error) => error);
  assert.match(none.message, /nothing on this board matches/);
  const wrote = JSON.parse((await tools.write_board.run({ page, ops: [{ op: "duplicate", id: "c", dx: 300 }] })).content[0].text);
  assert.ok(wrote.copies.c);
  assert.match(wrote.next, /screenshot/);
});

test("a diagram op draws sequence, state, ER, gantt and mindmap Mermaid as board items wired by id", () => {
  const sources = {
    sequence: "sequenceDiagram\n  Alice->>Bob: Hello\n  Bob-->>Alice: Hi",
    state: "stateDiagram-v2\n  [*] --> Idle\n  Idle --> Busy : start\n  Busy --> [*]",
    er: "erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  CUSTOMER { string name }",
    gantt: "gantt\n  title Plano\n  dateFormat YYYY-MM-DD\n  section Build\n  Design :a, 2026-12-01, 5d\n  Code :after a, 10d",
    mindmap: "mindmap\n  root((Leitura))\n    Aluno\n      Livros\n    Professor",
  };
  for (const [kind, mermaid] of Object.entries(sources)) {
    const result = run({}, [{ op: "diagram", mermaid, x: 0, y: 0, ref: "frame" }]);
    const items = Object.values(result.items);
    assert.ok(items.length > 2, kind);
    for (const wire of items.filter((item) => item.type === "connector")) {
      for (const end of [wire.from, wire.to]) assert.ok(end.id ? result.items[end.id] : Number.isFinite(end.x), `${kind} connector end`);
    }
    if (kind === "gantt") assert.equal(result.items[result.refs.frame].text, "Plano");
  }
  const named = run({}, [{ op: "diagram", mermaid: sources.state, name: "Ciclo", ref: "box" }]);
  const frame = named.items[named.refs.box];
  assert.equal(frame.type, "section");
  for (const item of Object.values(named.items).filter((entry) => entry.type === "shape")) assert.ok(item.x >= frame.x && item.y >= frame.y && item.x + item.w <= frame.x + frame.w && item.y + item.h <= frame.y + frame.h);
  assert.throws(() => run({}, [{ op: "diagram", mermaid: "pie\n  \"a\": 1" }]), /not supported/);
});
