import { test } from "node:test";
import assert from "node:assert/strict";
import { expandCommand, formatReply, mentionsIn, modelChoices, safeLink, trailSummary } from "../../viewer-beta/ai.js";

test("a slash command turns into the full request and keeps what the person added", () => {
  const variation = expandCommand("/variation more compact");
  assert.equal(variation.command.id, "variation");
  assert.match(variation.prompt, /2 variations[\s\S]*more compact$/);
  assert.equal(variation.rest, "more compact");
  assert.equal(expandCommand("/apply comments").command.id, "apply");
  assert.equal(expandCommand("/rev").command.id, "review");
  assert.deepEqual(expandCommand("/none of that"), { prompt: "/none of that", command: null });
});

test("@ cites known screens and pieces only, once each", () => {
  const screens = [{ id: "deal" }, { id: "home" }];
  assert.deepEqual(mentionsIn("compare @deal with @home/top and @deal again, not @ghost", screens), [{ screen: "deal" }, { screen: "home", el: "top" }]);
  assert.match(formatReply("look at @deal/card"), /<span class="ai-cite">@deal\/card<\/span>/);
});

test("the trail sums up how long the AI worked and how many steps it took", () => {
  assert.equal(trailSummary({ seconds: 83, trail: [{ kind: "tool" }, { kind: "note" }, { kind: "tool" }] }), "Worked for 1min 23s · 2 steps");
  assert.equal(trailSummary({ seconds: 9, trail: [{ kind: "tool" }] }), "Worked for 9s · 1 step");
});

test("a host can offer its own models, each with a name and a hint, and the built-in list still works", () => {
  const hosted = { model: "conn_1|northwind-large", models: [{ id: "conn_1|northwind-large", name: "Northwind Large", hint: "Northwind key" }, { id: "conn_2|northwind-small", name: "Northwind Small" }] };
  assert.deepEqual(modelChoices(hosted), [
    { id: "conn_1|northwind-large", name: "Northwind Large", hint: "Northwind key" },
    { id: "conn_2|northwind-small", name: "Northwind Small", hint: "" },
  ]);
  assert.deepEqual(modelChoices({ models: ["opus", "haiku"] }).map((entry) => entry.name), ["Opus", "Haiku"]);
  assert.equal(modelChoices(null).length, 3);
  assert.deepEqual(modelChoices({ models: [{ name: "No id" }, null, "", { id: "conn_3|ok", name: "Ok" }] }).map((entry) => entry.id), ["conn_3|ok"]);
});

test("the host's links only open a page of the host or a web address", () => {
  assert.equal(safeLink("/settings/ai"), "/settings/ai");
  assert.equal(safeLink("https://northwind.example.com/settings"), "https://northwind.example.com/settings");
  assert.equal(safeLink("javascript:alert(1)"), "/");
  assert.equal(safeLink("//evil.example.com"), "/");
  assert.equal(safeLink("/\\evil.example.com"), "/");
  assert.equal(safeLink(undefined), "/");
});
