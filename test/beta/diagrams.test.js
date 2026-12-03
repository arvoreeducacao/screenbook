import { test } from "node:test";
import assert from "node:assert/strict";
import { diagramPlan } from "../../viewer-beta/diagrams.js";

const BOARD_COLORS = ["yellow", "orange", "pink", "violet", "blue", "teal", "green", "gray"];
const INK_COLORS = ["ink", "red", "orange", "green", "blue", "violet"];
const SHAPES = ["rect", "rounded", "ellipse", "diamond", "triangle", "parallelogram", "cylinder", "hexagon", "document", "star"];
const SIDES = ["n", "s", "e", "w"];
const SOLID = new Set(["shape", "table", "sticky", "text"]);
const ORDER = { section: 0, connector: 2 };

const SEQUENCE = `sequenceDiagram
  title Checkout
  autonumber
  participant Shop
  actor C as Customer
  C->>Shop: add item
  Shop-->>Pay: charge
  Pay->Shop: ok
  loop every minute
    Shop-->>C: status
  end
  Note over C,Shop: both see this
  Shop->>Shop: save<br/>to disk
  activate Shop
  deactivate Shop`;

const BLOCKS = `sequenceDiagram
  A->>B: hi
  alt is valid
    B->>+A: yes
    opt extra
      A-)B: more
    end
  else fails
    B--xA: no
  end
  par first
    A->>B: x
  and second
    A-->B: y
  end
  rect rgb(200, 150, 255)
    A<<->>B: both ways
  end
  Note left of A: left side
  Note right of B: right side`;

const STATES = `stateDiagram-v2
  direction TB
  state "Waiting for input" as Wait
  [*] --> Wait
  Wait --> Moving : start
  Wait : idle state
  state Moving {
    [*] --> Slow
    Slow --> Fast : speed up
    Fast --> [*]
  }
  Moving --> check
  state check <<choice>>
  check --> Wait : again
  check --> [*] : done
  state split <<fork>>
  note right of Wait : the user decides
  note left of Fast
    keeps going
    until stopped
  end note
  classDef bad fill:#f00
  class Wait bad`;

const ENTITIES = `erDiagram
  CUSTOMER ||--o{ ORDER : places
  ORDER ||--|{ LINE-ITEM : contains
  CUSTOMER }|..|{ DELIVERY-ADDRESS : "uses"
  CUSTOMER {
    string name
    string custNumber PK "the id"
  }
  ORDER {
    int orderNumber PK
    string customer FK
  }`;

const GANTT = `gantt
  title Launch plan
  dateFormat YYYY-MM-DD
  axisFormat %d/%m
  excludes weekends
  section Design
  Research :done, a, 2024-01-01, 5d
  Mockups :crit, b, after a, 4d
  section Build
  Code :active, c, after b, 2w
  Review : 2d
  Launch :milestone, m, after c, 0d`;

const MINDMAP = `mindmap
  root((Product))
    Goals
      Grow
      **Retain**
    id1[Team]
      ::icon(fa fa-users)
      Design
        UX
    Risks:::urgent
    id2{{Money}}
    id3))Bang((`;

function overlaps(a, b) {
  return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
}

function contains(outer, inner) {
  return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

function label(item) {
  return `${item.type} "${item.ref ?? item.text ?? ""}"`;
}

function checkPlan(plan, kind) {
  assert.equal(plan.kind, kind);
  assert.ok(Number.isInteger(plan.width) && plan.width > 0, "the width is a positive integer");
  assert.ok(Number.isInteger(plan.height) && plan.height > 0, "the height is a positive integer");
  assert.ok(plan.items.length <= 400);
  const refs = new Map();
  for (const item of plan.items) {
    if (item.ref === undefined) continue;
    assert.match(item.ref, /^[A-Za-z0-9_-]{1,40}$/);
    assert.ok(!refs.has(item.ref), `the ref ${item.ref} is unique`);
    refs.set(item.ref, item);
  }
  let phase = 0;
  for (const item of plan.items) {
    const rank = ORDER[item.type] ?? 1;
    assert.ok(rank >= phase, `${label(item)} comes after sections and before connectors`);
    phase = rank;
    if (item.type === "connector") {
      for (const end of [item.from, item.to]) {
        if (typeof end === "string") assert.ok(refs.has(end), `the connector end ${end} exists`);
        else if (end.ref !== undefined) {
          assert.ok(refs.has(end.ref), `the connector end ${end.ref} exists`);
          assert.ok(SIDES.includes(end.side));
        } else {
          assert.ok(Number.isInteger(end.x) && Number.isInteger(end.y), "connector points are integers");
          assert.ok(end.x >= 0 && end.y >= 0 && end.x <= plan.width && end.y <= plan.height, "connector points sit inside the drawing");
        }
      }
      assert.ok(INK_COLORS.includes(item.color));
      assert.ok(["straight", "elbow", "curved"].includes(item.style));
      assert.ok(["solid", "dashed"].includes(item.dash));
      assert.ok(["none", "arrow"].includes(item.start) && ["none", "arrow"].includes(item.end));
      continue;
    }
    for (const key of ["x", "y", "w", "h"]) assert.ok(Number.isInteger(item[key]), `${label(item)} has an integer ${key}`);
    assert.ok(item.x >= 0 && item.y >= 0 && item.x + item.w <= plan.width && item.y + item.h <= plan.height, `${label(item)} sits inside the drawing`);
    assert.ok((item.type === "text" ? INK_COLORS : BOARD_COLORS).includes(item.color), `${label(item)} has a known color`);
    if (item.type === "shape") assert.ok(SHAPES.includes(item.shape));
    if (item.type === "table") {
      assert.equal(item.w, item.widths.reduce((total, width) => total + width, 0));
      assert.ok(item.rows.length <= 30 && item.rows.every((row) => row.length <= 12));
    }
  }
  const solids = plan.items.filter((item) => SOLID.has(item.type));
  for (let first = 0; first < solids.length; first++) {
    for (let second = first + 1; second < solids.length; second++) assert.ok(!overlaps(solids[first], solids[second]), `${label(solids[first])} and ${label(solids[second])} overlap`);
  }
  return refs;
}

const shapes = (plan) => plan.items.filter((item) => item.type === "shape");
const wires = (plan) => plan.items.filter((item) => item.type === "connector");
const messageByText = (plan, text) => wires(plan).find((item) => item.text === text);

test("flowcharts are left to the flowchart module", () => {
  assert.equal(diagramPlan("flowchart TD\n A --> B"), null);
  assert.equal(diagramPlan("graph LR\n A --> B"), null);
  assert.equal(diagramPlan("---\ntitle: Flow\n---\n%% a comment\n\ngraph TD;\n A --> B"), null);
});

test("other diagram types and empty sources say what is supported", () => {
  assert.throws(() => diagramPlan('pie title Pets\n "Dogs" : 3'), /^Error: Mermaid "pie" diagrams are not supported; use flowchart, sequenceDiagram, stateDiagram, erDiagram, gantt or mindmap$/);
  assert.throws(() => diagramPlan("classDiagram\n A <|-- B"), /"classDiagram" diagrams are not supported/);
  assert.throws(() => diagramPlan(""), /empty/);
  assert.throws(() => diagramPlan("%% only a comment"), /empty/);
  assert.throws(() => diagramPlan("hello world"), /must start with flowchart, sequenceDiagram/);
});

test("a sequence diagram lays out participants, lifelines, messages, notes and a loop", () => {
  const plan = diagramPlan(SEQUENCE);
  const refs = checkPlan(plan, "sequence");
  assert.equal(plan.title, "Checkout");
  const heads = shapes(plan).filter((item) => item.y === 0).sort((a, b) => a.x - b.x);
  assert.deepEqual(heads.map((item) => item.text), ["Shop", "Customer", "Pay"]);
  assert.deepEqual(heads.map((item) => item.shape), ["rect", "ellipse", "rect"]);
  assert.ok(heads.every((item) => item.color === "blue" && item.h >= 56));
  const feet = shapes(plan).filter((item) => item.y + item.h === plan.height);
  assert.deepEqual(feet.map((item) => item.text).sort(), ["Customer", "Pay", "Shop"]);
  const lifelines = wires(plan).filter((item) => item.from.ref);
  assert.equal(lifelines.length, 3);
  for (const line of lifelines) {
    assert.deepEqual([line.style, line.dash, line.start, line.end, line.from.side, line.to.side], ["straight", "dashed", "none", "none", "s", "n"]);
    assert.equal(refs.get(line.from.ref).text, refs.get(line.to.ref).text);
  }
  const center = (text) => {
    const head = heads.find((item) => item.text === text);
    return head.x + head.w / 2;
  };
  const add = messageByText(plan, "1. add item");
  assert.deepEqual([add.from.x, add.to.x, add.from.y === add.to.y], [center("Customer"), center("Shop"), true]);
  assert.deepEqual([add.dash, add.end], ["solid", "arrow"]);
  const charge = messageByText(plan, "2. charge");
  assert.deepEqual([charge.dash, charge.end, charge.to.x], ["dashed", "arrow", center("Pay")]);
  const ok = messageByText(plan, "3. ok");
  assert.deepEqual([ok.dash, ok.end], ["solid", "none"]);
  assert.ok(add.from.y < charge.from.y && charge.from.y < ok.from.y, "messages run top to bottom");
  const loop = plan.items.find((item) => item.type === "section");
  assert.equal(loop.text, "loop · every minute");
  const status = messageByText(plan, "4. status");
  assert.ok(status.from.y > loop.y && status.from.y < loop.y + loop.h, "the loop holds its message");
  assert.ok(ok.from.y < loop.y, "earlier messages stay above the loop");
  const note = plan.items.find((item) => item.type === "sticky");
  assert.deepEqual([note.text, note.color], ["both see this", "yellow"]);
  assert.ok(note.x <= center("Shop") && note.x + note.w >= center("Customer"), "a note over two participants spans both lifelines");
  assert.ok(note.y > status.from.y);
  const saved = plan.items.find((item) => item.type === "text" && item.text === "5. save\nto disk");
  assert.ok(saved, "a self message keeps its numbered label");
  const loopSegments = wires(plan).filter((item) => item.from.x !== undefined && item.from.y > note.y + note.h);
  assert.equal(loopSegments.length, 3);
  assert.equal(loopSegments.at(-1).to.x, center("Shop"));
  assert.equal(loopSegments.at(-1).end, "arrow");
});

test("sequence blocks nest, split with else and and, and every arrow form is read", () => {
  const plan = diagramPlan(BLOCKS);
  checkPlan(plan, "sequence");
  const sections = plan.items.filter((item) => item.type === "section");
  assert.deepEqual(sections.map((item) => item.text), ["alt · is valid", "opt · extra", "par · first", "highlight"]);
  const [alt, opt, par, highlight] = sections;
  assert.ok(contains(alt, opt), "the opt block sits inside the alt block");
  assert.ok(par.y > alt.y + alt.h);
  assert.deepEqual([alt.color, highlight.color], ["gray", "blue"]);
  const both = messageByText(plan, "both ways");
  assert.deepEqual([both.start, both.end, both.dash], ["arrow", "arrow", "solid"]);
  const texts = plan.items.filter((item) => item.type === "text").map((item) => item.text);
  assert.ok(texts.includes("else · fails") && texts.includes("and · second"));
  const elseText = plan.items.find((item) => item.text === "else · fails");
  assert.ok(contains(alt, elseText));
  const separators = wires(plan).filter((item) => item.from.x !== undefined && !item.text && item.dash === "dashed" && item.from.y === item.to.y);
  assert.equal(separators.length, 2);
  assert.deepEqual([messageByText(plan, "yes").end, messageByText(plan, "more").end], ["arrow", "arrow"]);
  assert.deepEqual([messageByText(plan, "no").dash, messageByText(plan, "no").end], ["dashed", "arrow"]);
  assert.deepEqual([messageByText(plan, "y").dash, messageByText(plan, "y").end], ["dashed", "none"]);
  const no = messageByText(plan, "no");
  assert.ok(no.from.y > elseText.y && no.from.y < alt.y + alt.h);
  const [left, right] = plan.items.filter((item) => item.type === "sticky");
  const heads = shapes(plan).filter((item) => item.y === 0).sort((a, b) => a.x - b.x);
  assert.ok(left.x + left.w <= heads[0].x + heads[0].w / 2, "a left note ends before its lifeline");
  assert.ok(right.x >= heads[1].x + heads[1].w / 2, "a right note starts after its lifeline");
});

test("a state diagram draws start and end dots, a composite section, a choice and notes", () => {
  const plan = diagramPlan(STATES);
  const refs = checkPlan(plan, "state");
  const starts = shapes(plan).filter((item) => item.shape === "ellipse" && item.text === "");
  const ends = shapes(plan).filter((item) => item.shape === "ellipse" && item.text === "●");
  assert.equal(starts.length, 2);
  assert.equal(ends.length, 2);
  assert.ok([...starts, ...ends].every((item) => item.color === "gray" && item.w <= 44 && item.w === item.h));
  const wait = refs.get("Wait");
  assert.deepEqual([wait.shape, wait.text, wait.color, wait.size], ["rounded", "Waiting for input\nidle state", "blue", 16]);
  const moving = refs.get("Moving");
  assert.deepEqual([moving.type, moving.text, moving.color], ["section", "Moving", "gray"]);
  for (const ref of ["Slow", "Fast", "Moving-start", "Moving-end"]) assert.ok(contains(moving, refs.get(ref)), `${ref} sits in its composite state`);
  assert.ok(!contains(moving, wait) && !contains(moving, refs.get("start")));
  assert.equal(refs.get("check").shape, "diamond");
  const fork = refs.get("split");
  assert.deepEqual([fork.shape, fork.w, fork.h, fork.text], ["rect", 80, 10, ""]);
  const speed = wires(plan).find((item) => item.text === "speed up");
  assert.deepEqual([speed.from.ref, speed.to.ref, speed.from.side, speed.to.side, speed.style, speed.end], ["Slow", "Fast", "s", "n", "elbow", "arrow"]);
  const start = wires(plan).find((item) => item.text === "start");
  assert.deepEqual([start.from.ref ?? start.from, start.to.ref ?? start.to], ["Wait", "Moving"]);
  assert.ok(wires(plan).some((item) => item.text === "again") && wires(plan).some((item) => item.text === "done"));
  const [right, left] = plan.items.filter((item) => item.type === "sticky");
  assert.deepEqual([right.text, right.color], ["the user decides", "yellow"]);
  assert.ok(right.x >= wait.x + wait.w, "the note sits right of its state");
  assert.equal(left.text, "keeps going\nuntil stopped");
  assert.ok(left.x + left.w <= refs.get("Fast").x, "the note sits left of its state");
  assert.ok(!overlaps(left, moving), "a note does not straddle the border of a composite state");
  const tether = wires(plan).find((item) => item.from === left.ref);
  assert.deepEqual([tether?.to, tether?.dash, tether?.end], ["Fast", "dashed", "none"]);
});

test("a state diagram follows direction LR and takes its title from the frontmatter", () => {
  const plan = diagramPlan("---\ntitle: Door\n---\nstateDiagram\n  direction LR\n  [*] --> Closed\n  Closed --> Open : open\n  Open --> Closed : close\n  Open --> [*]");
  const refs = checkPlan(plan, "state");
  assert.equal(plan.title, "Door");
  assert.ok(refs.get("Open").x > refs.get("Closed").x);
  const opening = wires(plan).find((item) => item.text === "open");
  assert.deepEqual([opening.from.side, opening.to.side], ["e", "w"]);
});

test("an ER diagram draws one table per entity and labels relationships with cardinality", () => {
  const plan = diagramPlan(ENTITIES);
  const refs = checkPlan(plan, "er");
  const tables = plan.items.filter((item) => item.type === "table");
  assert.equal(tables.length, 4);
  const customer = refs.get("CUSTOMER");
  assert.deepEqual(customer.rows, [["CUSTOMER"], ["string name"], ["string custNumber PK · the id"]]);
  assert.deepEqual([customer.header, customer.color, customer.h, customer.widths.length], [true, "blue", 120, 1]);
  assert.ok(customer.w >= 180 && customer.w <= 360);
  assert.deepEqual(refs.get("ORDER").rows, [["ORDER"], ["int orderNumber PK"], ["string customer FK"]]);
  assert.deepEqual(refs.get("LINE-ITEM").rows, [["LINE-ITEM"]]);
  for (const table of tables) assert.equal(table.h, table.rows.length * 40);
  assert.ok(refs.get("ORDER").x >= customer.x + customer.w + 120, "related entities sit in the next column");
  assert.ok(refs.get("LINE-ITEM").x > refs.get("ORDER").x + refs.get("ORDER").w);
  const places = wires(plan).find((item) => item.text === "places · one to zero or more");
  assert.deepEqual([places.from.ref, places.to.ref, places.from.side, places.to.side, places.dash, places.start, places.end, places.style], ["CUSTOMER", "ORDER", "e", "w", "solid", "none", "none", "elbow"]);
  assert.equal(wires(plan).find((item) => item.text.startsWith("contains")).text, "contains · one to one or more");
  const uses = wires(plan).find((item) => item.text.startsWith("uses"));
  assert.deepEqual([uses.text, uses.dash], ["uses · one or more to one or more", "dashed"]);
});

test("ER word cardinalities, aliases, self relationships and long attribute lists are drawn", () => {
  const attributes = Array.from({ length: 35 }, (_, index) => `    string field${index}`).join("\n");
  const plan = diagramPlan(`erDiagram\n  CAR 1 to zero or more NAMED-DRIVER : allows\n  PERSON |o..o| PERSON : "is married to"\n  p[Owner] {\n${attributes}\n  }`);
  const refs = checkPlan(plan, "er");
  assert.ok(wires(plan).some((item) => item.text === "allows · one to zero or more" && item.dash === "solid"));
  const married = wires(plan).find((item) => item.text === "is married to · zero or one to zero or one");
  assert.deepEqual([married.from.ref, married.to.ref, married.dash], ["PERSON", "PERSON", "dashed"]);
  const owner = refs.get("p");
  assert.equal(owner.rows[0][0], "Owner");
  assert.equal(owner.rows.length, 30);
  assert.equal(owner.rows.at(-1)[0], "+ 7 more attributes");
});

test("a gantt chart resolves after and lengths, colors tasks by tag and bands its sections", () => {
  const plan = diagramPlan(GANTT);
  const refs = checkPlan(plan, "gantt");
  assert.equal(plan.title, "Launch plan");
  const [research, mockups, code, launch] = ["a", "b", "c", "m"].map((ref) => refs.get(ref));
  assert.equal(research.w, 5 * 28);
  assert.equal(mockups.x, research.x + research.w, "b starts where a ends");
  assert.equal(mockups.w, 4 * 28);
  assert.equal(code.x, mockups.x + mockups.w);
  assert.equal(code.w, 14 * 28);
  const review = shapes(plan).find((item) => item.ref === "Review");
  assert.equal(review.x, code.x + code.w, "a task with only a length starts when the previous one ends");
  assert.deepEqual([research.color, mockups.color, code.color, review.color], ["gray", "pink", "blue", "teal"]);
  assert.deepEqual([research.shape, research.h], ["rect", 28]);
  assert.deepEqual([launch.shape, launch.w, launch.h], ["diamond", 24, 24]);
  assert.equal(launch.x + launch.w / 2, review.x, "the milestone sits at the end of the task it follows");
  const design = refs.get("Design");
  const build = refs.get("Build");
  assert.deepEqual([design.type, design.color, build.text], ["section", "gray", "Build"]);
  for (const bar of [research, mockups]) assert.ok(contains(design, bar) && !contains(build, bar));
  for (const bar of [code, review, launch]) assert.ok(contains(build, bar) && !contains(design, bar));
  assert.equal(design.w, plan.width);
  const names = plan.items.filter((item) => item.type === "text" && item.size === 13).map((item) => item.text);
  assert.deepEqual(names, ["Research", "Mockups", "Code", "Review", "Launch"]);
  const ticks = plan.items.filter((item) => item.type === "text" && item.size === 12).map((item) => item.text);
  assert.deepEqual(ticks, ["01/01", "08/01", "15/01", "22/01"]);
});

test("a long gantt chart scales to about 1600px with monthly ticks", () => {
  const plan = diagramPlan("gantt\n  dateFormat YYYY-MM-DD\n  Year : y, 2024-01-01, 2024-12-31\n  Call : 2024-03-04, 12h");
  const refs = checkPlan(plan, "gantt");
  assert.ok(Math.abs(refs.get("y").w - 1600) <= 2);
  assert.equal(refs.get("Call").w, 24);
  const ticks = plan.items.filter((item) => item.type === "text" && item.size === 12).map((item) => item.text);
  assert.deepEqual(ticks.slice(0, 3), ["01/01", "01/02", "01/03"]);
  assert.equal(plan.title, null);
});

test("broken gantt charts explain what is wrong", () => {
  assert.throws(() => diagramPlan("gantt\n  dateFormat DD-MM-YYYY\n  A : a, 01-01-2024, 3d"), /dateFormat "DD-MM-YYYY" is not supported; use dateFormat YYYY-MM-DD/);
  assert.throws(() => diagramPlan("gantt\n  title Empty\n  section Nothing"), /no tasks/);
  assert.throws(() => diagramPlan("gantt\n  A : a, 2024-01-01, 3d\n  B : b, after zz, 2d"), /"zz", which is not a task id/);
  assert.throws(() => diagramPlan("gantt\n  A : 3d"), /needs a start date/);
  assert.throws(() => diagramPlan("gantt\n  A : a, 2024-02-30, 3d"), /not a YYYY-MM-DD date/);
  assert.throws(() => diagramPlan("gantt\n  A : a, after b, 3d\n  B : b, after a, 3d"), /could not be placed/);
});

test("a mindmap grows to the right with one color per branch", () => {
  const plan = diagramPlan(MINDMAP);
  const refs = checkPlan(plan, "mindmap");
  const root = refs.get("root");
  assert.deepEqual([root.shape, root.text, root.color, root.size, root.bold, root.x], ["ellipse", "Product", "violet", 18, true, 0]);
  const links = wires(plan);
  assert.equal(links.length, shapes(plan).length - 1);
  for (const link of links) {
    const parent = refs.get(link.from.ref);
    const child = refs.get(link.to.ref);
    assert.deepEqual([link.from.side, link.to.side, link.style, link.end, link.color], ["e", "w", "curved", "none", "ink"]);
    assert.ok(child.x >= parent.x + parent.w + 80, `${child.text} sits right of ${parent.text}`);
  }
  const branches = links.filter((link) => link.from.ref === "root").map((link) => refs.get(link.to.ref));
  assert.deepEqual(branches.map((item) => item.text), ["Goals", "Team", "Risks", "Money", "Bang"]);
  assert.deepEqual(branches.map((item) => item.color), ["yellow", "orange", "pink", "teal", "green"]);
  assert.deepEqual(branches.map((item) => item.shape), ["rounded", "rect", "rounded", "hexagon", "star"]);
  const byText = (text) => shapes(plan).find((item) => item.text === text);
  assert.deepEqual(["Grow", "Retain"].map((text) => byText(text).color), ["yellow", "yellow"]);
  assert.deepEqual(["Design", "UX"].map((text) => byText(text).color), ["orange", "orange"]);
  const middle = (item) => item.y + item.h / 2;
  assert.ok(Math.abs(middle(byText("Goals")) - (middle(byText("Grow")) + middle(byText("Retain"))) / 2) <= 1, "a parent is centered on its children");
});

test("a mindmap indented with tabs reads its tree", () => {
  const plan = diagramPlan("mindmap\n\tCenter\n\t\tLeft\n\t\t\tDeep\n\t\tRight");
  const refs = checkPlan(plan, "mindmap");
  assert.equal(refs.get("Center").shape, "ellipse");
  assert.ok(refs.get("Deep").x > refs.get("Left").x);
  assert.equal(refs.get("Deep").color, refs.get("Left").color);
  assert.notEqual(refs.get("Left").color, refs.get("Right").color);
});

test("a diagram that needs more than 400 items is refused", () => {
  const leaves = Array.from({ length: 201 }, (_, index) => `    leaf${index}`).join("\n");
  assert.throws(() => diagramPlan(`mindmap\n  root\n${leaves}`), /at most 400|more than the 400/);
  const messages = Array.from({ length: 420 }, (_, index) => `  A->>B: m${index}`).join("\n");
  assert.throws(() => diagramPlan(`sequenceDiagram\n${messages}`), /400/);
});
