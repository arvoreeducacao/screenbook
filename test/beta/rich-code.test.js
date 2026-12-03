import { test } from "node:test";
import assert from "node:assert/strict";
import { linksIn, listKind, plainText, richHtml, serializeRich, toggleList } from "../../viewer-beta/richtext.js";
import { codeHeight, codeLang, codeTokens, highlightCode } from "../../viewer-beta/code.js";
import { SHAPES, applyOps, expandOps, summarize } from "../../viewer-beta/board-model.js";
import { parseMermaid } from "../../viewer-beta/mermaid.js";

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'", nbsp: " " };

function element(name, attributes = {}) {
  return {
    nodeType: 1,
    nodeName: name.toUpperCase(),
    childNodes: [],
    parentNode: null,
    attributes,
    getAttribute(key) {
      return this.attributes[key] ?? null;
    },
    get previousSibling() {
      const list = this.parentNode?.childNodes ?? [];
      return list[list.indexOf(this) - 1] ?? null;
    },
    get nextSibling() {
      const list = this.parentNode?.childNodes ?? [];
      return list[list.indexOf(this) + 1] ?? null;
    },
    get textContent() {
      return this.childNodes.map((child) => child.textContent).join("");
    },
  };
}

function parse(html) {
  const root = element("div");
  let current = root;
  const add = (node) => {
    node.parentNode = current;
    current.childNodes.push(node);
  };
  const decode = (text) => text.replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (_, name) => ENTITIES[name]);
  for (const piece of html.match(/<[^>]+>|[^<]+/g) ?? []) {
    if (piece.startsWith("</")) {
      current = current.parentNode;
    } else if (piece.startsWith("<")) {
      const name = piece.match(/^<(\w+)/)[1];
      const attributes = Object.fromEntries([...piece.matchAll(/([\w-]+)(?:="([^"]*)")?/g)].slice(1).map(([, key, value]) => [key, decode(value ?? "")]));
      const node = element(name, attributes);
      add(node);
      if (name.toLowerCase() !== "br") current = node;
    } else {
      const text = { nodeType: 3, nodeValue: decode(piece), parentNode: null };
      Object.defineProperty(text, "textContent", { get: () => text.nodeValue });
      add(text);
    }
  }
  return root;
}

const SAMPLE = "Plano\n- **Telas** prontas\n- revisar [doc](https://example.com/doc/1)\n1. um\n2. dois ~~velho~~ _novo_\n\nuser_id fica e veja https://example.com/a";

test("rich text draws bullets, numbers, bold, italic, strike and links, and goes back to the same text", () => {
  const html = richHtml(SAMPLE);
  assert.match(html, /<ul class="rt-list"><li><b>Telas<\/b> prontas<\/li>/);
  assert.match(html, /<ol class="rt-list"><li>um<\/li><li>dois <s>velho<\/s> <i>novo<\/i><\/li><\/ol>/);
  assert.match(html, /<a class="rt-link" href="https:\/\/example\.com\/doc\/1"[^>]*>doc<\/a>/);
  assert.match(html, /user_id fica/);
  assert.equal(serializeRich(parse(html)), SAMPLE);
  assert.equal(plainText("- **a** [b](https://x.com) ~~c~~"), "• a b c");
  assert.match(richHtml("um *dois* e **tres _quatro_**"), /um <i>dois<\/i> e <b>tres <i>quatro<\/i><\/b>/);
  assert.equal(serializeRich(parse(richHtml("**a e _fim_**"))), "**a e _fim_**");
  assert.deepEqual(linksIn(SAMPLE), ["https://example.com/doc/1", "https://example.com/a"]);
});

test("rich text never lets markup or a script link through", () => {
  const html = richHtml('<img src=x onerror="alert(1)"> [x](javascript:alert(1)) **<b>**');
  assert.doesNotMatch(html, /<img|href="javascript/);
  assert.match(html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  assert.equal(linksIn("[x](javascript:alert(1))").length, 0);
});

test("what the browser makes while editing turns back into the same light markup", () => {
  const chrome = '<div>Lista</div><ul><li>um</li><li>dois <b>forte </b></li></ul><div><br></div><div><b><a href="https://example.com/">site</a> e <i>fim</i></b></div><div>sobra<br></div>';
  assert.equal(serializeRich(parse(chrome)), "Lista\n- um\n- dois **forte**\n\n**[site](https://example.com/) e _fim_**\nsobra");
  assert.equal(serializeRich(parse("primeira<div>segunda</div>")), "primeira\nsegunda");
  assert.equal(serializeRich(parse('<span style="font-weight: 700">x</span> <a href="https://a.com/">https://a.com/</a>')), "**x** https://a.com/");
});

test("list toggles turn every line into a bullet or a number and back", () => {
  assert.equal(toggleList("a\nb\n\nc", "bullet"), "- a\n- b\n\n- c");
  assert.equal(toggleList("- a\n- b", "bullet"), "a\nb");
  assert.equal(toggleList("- a\n- b", "number"), "1. a\n2. b");
  assert.equal(listKind("1. a\n2. b"), "number");
  assert.equal(listKind("a\n- b"), null);
});

test("code blocks know their language by alias, color tokens without losing a character, and escape markup", () => {
  assert.deepEqual(["TS", "py", "ex", "sh", "postgres", "cobol", ""].map(codeLang), ["typescript", "python", "elixir", "bash", "sql", "plain", "plain"]);
  const source = 'const total = items.reduce((sum, item) => sum + item.price, 0); // soma\nreturn `R$ ${total}`;';
  assert.equal(codeTokens(source, "js").map((token) => token.text).join(""), source);
  assert.deepEqual(codeTokens("SELECT id FROM users -- x", "sql").filter((token) => token.kind).map((token) => [token.kind, token.text]), [["k", "SELECT"], ["k", "FROM"], ["c", "-- x"]]);
  assert.equal(highlightCode('<script>alert("x")</script>', "plain"), "&lt;script&gt;alert(\"x\")&lt;/script&gt;");
  assert.doesNotMatch(highlightCode('<img onerror="x">', "html"), /<img/);
  assert.ok(codeHeight("a\nb\nc") < codeHeight("a\nb\nc\nd"));
  assert.ok(codeHeight("x".repeat(400), 300) > codeHeight("x".repeat(400), 900));
});

test("a code block on the board takes its height from the code and its width", () => {
  let n = 0;
  const run = (items, ops) => {
    const result = expandOps({ rev: 0, items }, ops, { makeId: () => `c${++n}` });
    return applyOps(items, result.ops);
  };
  const made = run({}, [{ op: "add", item: { id: "k", type: "code", lang: "ts", text: "a\nb", h: 999 } }]);
  assert.equal(made.k.lang, "typescript");
  assert.equal(made.k.h, codeHeight("a\nb", 480));
  const longer = run(made, [{ op: "update", id: "k", set: { text: "a\nb\nc\nd" } }]);
  assert.equal(longer.k.h, codeHeight("a\nb\nc\nd", 480));
  const narrow = run(longer, [{ op: "update", id: "k", set: { w: 200, h: 5 } }]);
  assert.equal(narrow.k.h, codeHeight("a\nb\nc\nd", 200));
  const entry = summarize({ rev: 1, items: narrow }).items[0];
  assert.deepEqual([entry.type, entry.lang, entry.text], ["code", "typescript", "a\nb\nc\nd"]);
});

test("the board knows the FigJam shapes, and Mermaid subroutine, trapezoid and flag nodes use them", () => {
  for (const shape of ["triangle-down", "trapezoid", "pentagon", "octagon", "plus", "arrow-right", "arrow-left", "chevron", "speech", "shield", "documents", "process", "manual-input", "storage", "junction", "or"]) assert.ok(SHAPES.includes(shape), shape);
  const items = applyOps({}, expandOps({ rev: 0, items: {} }, [{ op: "add", item: { id: "s", type: "shape", shape: "speech" } }, { op: "add", item: { id: "z", type: "shape", shape: "blob" } }], { makeId: () => "x" }).ops);
  assert.deepEqual([items.s.shape, items.z.shape], ["speech", "rect"]);
  const graph = parseMermaid("flowchart LR\n A[[Sub]] --> B[/Trap\\] --> C>Flag] --> D[/In/]");
  assert.deepEqual(graph.nodes.map((node) => node.shape), ["process", "trapezoid", "chevron", "parallelogram"]);
});
