import { test } from "node:test";
import assert from "node:assert/strict";
import { buildFlows } from "../../viewer-beta/proto.js";

function placed(ids, width = 1280) {
  return ids.map((id) => ({ item: { screen: { id, name: id, versions: [{ v: 1, width, height: 800 }] }, version: 1 } }));
}

test("a flow starts at the screen nothing links to and follows every link from it", () => {
  const links = [
    { from: "home", to: "list", el: "open" },
    { from: "list", to: "detail", el: "row" },
    { from: "detail", to: "list", el: "back" },
  ];
  const { list } = buildFlows(links, placed(["home", "list", "detail"]));
  assert.equal(list.length, 1);
  assert.equal(list[0].start, "home");
  assert.deepEqual(list[0].screens, ["home", "list", "detail"]);
  assert.equal(list[0].number, 1);
});

test("links to screens off the page are left out, and flows are numbered in canvas order", () => {
  const links = [
    { from: "b", to: "c" },
    { from: "a", to: "elsewhere" },
    { from: "x", to: "y" },
  ];
  const { list } = buildFlows(links, placed(["x", "y", "b", "c", "a"]));
  assert.deepEqual(list.map((flow) => flow.start), ["x", "b"]);
  assert.deepEqual(list.map((flow) => flow.number), [1, 2]);
});

test("a loop with no way in still becomes a flow, and the devices come from the screen widths", () => {
  const links = [
    { from: "p1", to: "p2" },
    { from: "p2", to: "p1" },
  ];
  const { list } = buildFlows(links, placed(["p1", "p2"], 390));
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].devices, ["phone"]);
});
