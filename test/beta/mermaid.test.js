import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localStore } from "../../src/store/local.js";
import { singleWriter } from "../../src/store/single-writer.js";
import { Book } from "../../src/book.js";
import { MAX_DIAGRAM_NODES, edgeSides, layoutMermaid, parseMermaid } from "../../viewer-beta/mermaid.js";
import { expandOps } from "../../viewer-beta/board-model.js";

const LOGIN = `flowchart TD
  %% the sign in flow
  A([Start]) --> B{Signed in?}
  B -->|yes| C[Home]
  B -- no --> D[/Login form/]
  D --> C
  subgraph data [Data layer]
    C --> E[(Users)]
    E -.-> F{{Cache}}
  end
  F ==> A`;

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function contains(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

test("a flowchart with labels, a decision and a subgraph is read", () => {
  const graph = parseMermaid(LOGIN);
  assert.equal(graph.direction, "down");
  assert.deepEqual(
    graph.nodes.map((node) => [node.id, node.label, node.shape, node.group]),
    [
      ["A", "Start", "rounded", null],
      ["B", "Signed in?", "diamond", null],
      ["C", "Home", "rect", "data"],
      ["D", "Login form", "parallelogram", null],
      ["E", "Users", "cylinder", "data"],
      ["F", "Cache", "hexagon", "data"],
    ],
  );
  assert.deepEqual(
    graph.edges.map((edge) => [edge.from, edge.to, edge.label, edge.dash, edge.end]),
    [
      ["A", "B", "", "solid", "arrow"],
      ["B", "C", "yes", "solid", "arrow"],
      ["B", "D", "no", "solid", "arrow"],
      ["D", "C", "", "solid", "arrow"],
      ["C", "E", "", "solid", "arrow"],
      ["E", "F", "", "dashed", "arrow"],
      ["F", "A", "", "solid", "arrow"],
    ],
  );
  assert.deepEqual(graph.groups, [{ id: "data", title: "Data layer", parent: null }]);
});

test("every node shape and edge form is read", () => {
  const graph = parseMermaid(`graph LR;
    a((Circle)) --- b[[Routine]];
    b <--> c(((Double)))
    c -. maybe .-> d["Label with [brackets]<br>and a line"]
    d == sure ==> e>Flag]
    e ~~~ f[\\Back\\]
    a & b --> g
    g --o h:::hot
    h -->|"quoted"| i
    classDef hot fill:#f00
    style i fill:#0f0
  `);
  const shape = Object.fromEntries(graph.nodes.map((node) => [node.id, node.shape]));
  assert.deepEqual(shape, { a: "ellipse", b: "process", c: "ellipse", d: "rect", e: "chevron", f: "parallelogram", g: "rect", h: "rect", i: "rect" });
  assert.equal(graph.nodes.find((node) => node.id === "d").label, "Label with [brackets]\nand a line");
  const edge = (from, to) => graph.edges.find((entry) => entry.from === from && entry.to === to);
  assert.deepEqual([edge("a", "b").end, edge("a", "b").start], ["none", "none"]);
  assert.deepEqual([edge("b", "c").start, edge("b", "c").end], ["arrow", "arrow"]);
  assert.deepEqual([edge("c", "d").label, edge("c", "d").dash], ["maybe", "dashed"]);
  assert.equal(edge("d", "e").label, "sure");
  assert.equal(edge("e", "f"), undefined);
  assert.ok(edge("a", "g") && edge("b", "g"));
  assert.equal(edge("g", "h").end, "arrow");
  assert.equal(edge("h", "i").label, "quoted");
});

test("the layout ranks nodes along the direction and keeps them apart", () => {
  const along = { TD: ["y", 1], BT: ["y", -1], LR: ["x", 1], RL: ["x", -1] };
  for (const [direction, [axis, sign]] of Object.entries(along)) {
    const plan = layoutMermaid(parseMermaid(`flowchart ${direction}\n A --> B\n A --> C\n B --> D\n C --> D`));
    const at = Object.fromEntries(plan.nodes.map((node) => [node.id, node]));
    assert.ok(sign * (at.B[axis] - at.A[axis]) > 0, `${direction}: B comes after A`);
    assert.ok(sign * (at.D[axis] - at.B[axis]) > 0, `${direction}: D comes after B`);
    for (const first of plan.nodes) for (const second of plan.nodes) if (first !== second) assert.ok(!overlaps(first, second), `${direction}: ${first.id} and ${second.id} overlap`);
    assert.ok(plan.nodes.every((node) => node.x >= 0 && node.y >= 0));
  }
  const plan = layoutMermaid(parseMermaid(LOGIN), { name: "Sign in" });
  const group = plan.groups.find((entry) => entry.id === "data");
  for (const node of plan.nodes.filter((entry) => ["C", "E", "F"].includes(entry.id))) assert.ok(contains(group, node), `${node.id} sits in its subgraph`);
  for (const node of plan.nodes.filter((entry) => ["A", "B", "D"].includes(entry.id))) assert.ok(!contains(group, node), `${node.id} stays out of the subgraph`);
  for (const part of [...plan.nodes, ...plan.groups]) assert.ok(contains(plan.frame, part));
  const spans = Object.fromEntries(plan.edges.map((edge) => [`${edge.from}${edge.to}`, edge.span]));
  assert.equal(spans.AB, 1);
  assert.ok(spans.BC > 1);
  assert.ok(spans.FA < 0);
  assert.deepEqual(edgeSides("down", 1), ["s", "n"]);
  assert.deepEqual(edgeSides("right", 1), ["e", "w"]);
  assert.deepEqual(edgeSides("down", -2), ["w", "w"]);
});

test("unsupported diagrams and broken flowcharts say what is supported", () => {
  assert.throws(() => parseMermaid("sequenceDiagram\n A->>B: hi"), /"sequenceDiagram" diagram is not supported.*flowchart/s);
  assert.throws(() => parseMermaid("pie title Pets"), /"pie" diagram is not supported/);
  assert.throws(() => parseMermaid("mindmap\n root"), /not supported/);
  assert.throws(() => parseMermaid(""), /empty/);
  assert.throws(() => parseMermaid("hello"), /must start with "flowchart" or "graph"/);
  assert.throws(() => parseMermaid("graph XY\n A-->B"), /unknown direction/);
  assert.throws(() => parseMermaid("graph TD\n subgraph one\n A-->B"), /not closed with end/);
  assert.throws(() => parseMermaid("graph TD\n end"), /without a subgraph/);
  assert.throws(() => parseMermaid("graph TD\n A[open --> B"), /line 2: the shape of A is not closed/);
  assert.throws(() => parseMermaid("graph TD\n A@{ shape: rect } --> B"), /not supported/);
  assert.throws(() => parseMermaid("graph TD\n A -->"), /points to nothing/);
  assert.throws(() => parseMermaid("graph TD\n A ?? B"), /expected an arrow/);
  const many = ["graph TD", ...Array.from({ length: MAX_DIAGRAM_NODES + 1 }, (_, index) => `n${index}`)].join("\n");
  assert.throws(() => parseMermaid(many), /at most 300 nodes/);
});

test("the diagram op draws shapes, elbow connectors and sections to the right of the board", async () => {
  const book = new Book(singleWriter(localStore(await mkdtemp(join(tmpdir(), "screenbook-mermaid-")))));
  await book.init({ name: "Demo" });
  await book.createPage({ name: "Flows", kind: "board" });
  await book.applyBoard({ page: "flows", ops: [{ op: "add", item: { type: "sticky", text: "Before", x: 0, y: 0 } }] });
  const result = await book.applyBoard({ page: "flows", by: "claude", ops: [{ op: "diagram", mermaid: LOGIN, name: "Sign in", ref: "flow" }, { op: "connect", from: "C", to: "B", text: "back" }] });
  const board = await book.board("flows");
  const items = Object.values(board.items);
  const shapes = items.filter((item) => item.type === "shape");
  const sections = items.filter((item) => item.type === "section");
  const wires = items.filter((item) => item.type === "connector");
  assert.equal(shapes.length, 6);
  assert.equal(sections.length, 2);
  assert.equal(wires.length, 8);
  assert.ok(shapes.every((item) => item.x > 200 && item.size === 16 && item.color === "blue"));
  assert.deepEqual(
    Object.keys(result.refs).sort(),
    ["A", "B", "C", "D", "E", "F", "data", "flow"],
  );
  const frame = board.items[result.refs.flow];
  assert.equal(frame.text, "Sign in");
  assert.ok(frame.z < board.items[result.refs.data].z);
  const first = wires.find((item) => item.from.id === result.refs.A && item.to.id === result.refs.B);
  assert.deepEqual([first.style, first.from.side, first.to.side, first.end], ["elbow", "s", "n", "arrow"]);
  const dashed = wires.find((item) => item.from.id === result.refs.E);
  assert.equal(dashed.dash, "dashed");
  const loop = wires.find((item) => item.from.id === result.refs.F);
  assert.deepEqual([loop.from.side, loop.to.side], ["w", "w"]);
  assert.ok(wires.some((item) => item.text === "back" && item.from.id === result.refs.C));
  const summary = await book.boardSummary({ page: "flows" });
  assert.equal(summary.items.find((item) => item.id === result.refs.E).in, result.refs.data);
  assert.equal(summary.items.find((item) => item.id === result.refs.data).in, result.refs.flow);
  const framed = await book.boardSummary({ page: "flows", section: result.refs.flow });
  assert.ok(framed.items.some((item) => item.id === result.refs.data));
  assert.equal(framed.items.filter((item) => item.type === "shape").length, 6);
  await assert.rejects(book.applyBoard({ page: "flows", ops: [{ op: "diagram", mermaid: "classDiagram\n A <|-- B" }] }), /not supported/);
  const placed = expandOps({ rev: 0, items: {} }, [{ op: "diagram", mermaid: "graph LR\n A --> B", x: 500, y: 300 }]);
  const corner = Object.values(placed.items).filter((item) => item.type === "shape").reduce((least, item) => Math.min(least, item.x), Infinity);
  assert.equal(corner, 500);
});
