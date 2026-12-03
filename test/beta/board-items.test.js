import { test, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localStore } from "../../src/store/local.js";
import { singleWriter } from "../../src/store/single-writer.js";
import { Book } from "../../src/book.js";
import { buildTools } from "../../src/mcp.js";
import { createViewerServer } from "../../src/server.js";
import { BOARD_IMAGE_BYTES, fittedSize, imageSize, isPublicAddress, readImageSource } from "../../src/board-images.js";
import { cleanItem, cleanSet, expandOps, summarize, tableRowHeights } from "../../viewer-beta/board-model.js";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

function png(width, height) {
  const header = Buffer.alloc(25);
  Buffer.from(PNG_SIGNATURE).copy(header, 0);
  header.writeUInt32BE(13, 8);
  header.write("IHDR", 12, "latin1");
  header.writeUInt32BE(width, 16);
  header.writeUInt32BE(height, 20);
  return Buffer.concat([header, Buffer.alloc(16)]);
}

function gif(width, height) {
  const bytes = Buffer.alloc(16);
  bytes.write("GIF89a", 0, "latin1");
  bytes.writeUInt16LE(width, 6);
  bytes.writeUInt16LE(height, 8);
  return bytes;
}

function jpeg(width, height) {
  const app = Buffer.from([0xff, 0xe0, 0x00, 0x06, 0x4a, 0x46, 0x49, 0x46]);
  const frame = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, height >> 8, height & 0xff, width >> 8, width & 0xff, 0x03]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), app, frame, Buffer.alloc(16)]);
}

async function freshBook() {
  const book = new Book(singleWriter(localStore(await mkdtemp(join(tmpdir(), "screenbook-board-items-")))));
  await book.init({ name: "Demo" });
  await book.createPage({ name: "Research", kind: "board" });
  return book;
}

test("new shapes, connector styles and text styles are kept, and bad values fall back", () => {
  const { items, refs } = expandOps({ rev: 0, items: {} }, [
    { op: "add", ref: "db", item: { type: "shape", shape: "cylinder", text: "Users", size: 22, bold: true, align: "left", locked: true, x: 0, y: 0 } },
    { op: "add", ref: "odd", item: { type: "shape", shape: "blob", size: 900, bold: "yes", align: "right", x: 300, y: 0 } },
    { op: "add", ref: "note", item: { type: "sticky", text: "Pain", size: 14, x: 600, y: 0 } },
    { op: "add", ref: "plain", item: { type: "sticky", text: "Plain", x: 900, y: 0 } },
    { op: "add", ref: "wire", item: { type: "connector", from: { id: "db", side: "e" }, to: { id: "odd", side: "top" }, style: "elbow", dash: "dashed", start: "arrow", end: "none" } },
    { op: "add", ref: "fallback", item: { type: "connector", from: "db", to: "odd", style: "zigzag", dash: "dotted", start: "both" } },
    { op: "connect", ref: "linked", from: "db", to: "note", style: "curved", dash: "dashed" },
    { op: "connect", ref: "pinned", from: { id: "note", side: "s" }, to: { id: "plain", side: "n" }, style: "elbow" },
  ]);
  const db = items[refs.db];
  assert.deepEqual([db.shape, db.size, db.bold, db.align, db.locked], ["cylinder", 22, true, "left", true]);
  const odd = items[refs.odd];
  assert.deepEqual([odd.shape, odd.size, odd.bold, odd.align], ["rect", 120, false, "center"]);
  assert.equal(items[refs.note].size, 14);
  assert.equal("size" in items[refs.plain], false);
  assert.equal("locked" in items[refs.plain], false);
  const wire = items[refs.wire];
  assert.deepEqual([wire.style, wire.dash, wire.start, wire.end, wire.from, wire.to], ["elbow", "dashed", "arrow", "none", { id: refs.db, side: "e" }, { id: refs.odd }]);
  const fallback = items[refs.fallback];
  assert.deepEqual([fallback.style, fallback.dash, fallback.start, fallback.end], ["straight", "solid", "none", "arrow"]);
  assert.deepEqual([items[refs.linked].style, items[refs.linked].dash], ["curved", "dashed"]);
  assert.deepEqual([items[refs.pinned].from, items[refs.pinned].to], [{ id: refs.note, side: "s" }, { id: refs.plain, side: "n" }]);
  assert.deepEqual(cleanSet(db, { locked: false, align: "justify", shape: "star" }), { locked: false, align: "center", shape: "star" });
  assert.deepEqual(cleanSet(wire, { from: { id: "x", side: "w" }, style: "curved" }), { from: { id: "x", side: "w" }, style: "curved" });
});

test("a table keeps its rows inside 30 by 12, pads short rows and sizes itself from them", () => {
  const big = Array.from({ length: 40 }, (_, row) => Array.from({ length: 20 }, (_, column) => `${row}:${column}`));
  const table = cleanItem({ type: "table", rows: big }, "t1");
  assert.equal(table.rows.length, 30);
  assert.equal(table.rows[0].length, 12);
  assert.equal(table.header, true);
  assert.deepEqual([table.w, table.h], [12 * 160, 30 * 40]);
  const ragged = cleanItem({ type: "table", rows: [["Who", "Pain", "Quote"], ["Ana", 3], "loose", [{ bad: 1 }, "x".repeat(900)]], header: false, widths: [100, 200, "wide"], color: "teal", size: 12, bold: true }, "t2");
  assert.deepEqual(ragged.rows.slice(0, 3), [["Who", "Pain", "Quote"], ["Ana", "3", ""], ["loose", "", ""]]);
  assert.equal(ragged.rows[3][1].length, 500);
  assert.equal(ragged.rows[3][0], "");
  assert.deepEqual([ragged.header, ragged.widths, ragged.w, ragged.h, ragged.color, ragged.size, ragged.bold], [false, [100, 200, 160], 460, 444, "teal", 12, true]);
  const empty = cleanItem({ type: "table" }, "t3");
  assert.deepEqual(empty.rows, [["", "", ""], ["", "", ""], ["", "", ""]]);
  assert.deepEqual(cleanSet(ragged, { rows: "nope" }).rows, [[""]]);
  assert.equal(cleanItem({ type: "table", rows: [["a"]], w: 50, h: 30 }, "t4").w, 50);
});

test("a link takes only http and https urls, and an image only a stored file name", () => {
  const link = cleanItem({ type: "link", url: " https://example.com/research?q=1 ", text: "Interview notes" }, "l1");
  assert.deepEqual([link.url, link.text, link.w, link.h], ["https://example.com/research?q=1", "Interview notes", 300, 84]);
  for (const url of ["javascript:alert(1)", "data:text/html,hi", "ftp://example.com", "not a url", 42]) {
    assert.throws(() => cleanItem({ type: "link", url }, "l2"), /http/);
  }
  assert.deepEqual(cleanSet(link, { url: "javascript:alert(1)", text: "Notes" }), { text: "Notes" });
  for (const src of ["../project.json", "boards/x/images/a.png", "a.svg", "a b.png", "..png"]) assert.equal(cleanItem({ type: "image", src }, "i1").src, "");
  assert.equal(cleanItem({ type: "image", src: "0a1b2c.webp", text: "A user at the library" }, "i2").src, "0a1b2c.webp");
  assert.deepEqual(cleanSet(cleanItem({ type: "image", src: "a.png" }, "i3"), { src: "../a.png" }), {});
  assert.throws(() => expandOps({ rev: 0, items: {} }, [{ op: "add", item: { type: "link", url: "javascript:void(0)" } }]), /http/);
});

test("read_board shows every new field", () => {
  const { items } = expandOps({ rev: 0, items: {} }, [
    { op: "add", ref: "a", item: { type: "shape", shape: "hexagon", text: "Prep", bold: true, align: "left", size: 20, locked: true, x: 0, y: 0 } },
    { op: "add", ref: "b", item: { type: "table", rows: [["Who", "Said"], ["Ana", "x".repeat(300)]], x: 300, y: 0 } },
    { op: "add", ref: "c", item: { type: "image", src: "abc.png", text: "Map", x: 900, y: 0, w: 200, h: 100 } },
    { op: "add", ref: "d", item: { type: "link", url: "https://example.com", text: "Doc", x: 1200, y: 0 } },
    { op: "connect", from: "a", to: "b", style: "elbow", dash: "dashed", start: "arrow", end: "none" },
    { op: "add", item: { type: "connector", from: { id: "a", side: "s" }, to: { id: "d", side: "n" } } },
  ]);
  const summary = summarize({ rev: 1, items });
  const find = (type) => summary.items.filter((entry) => entry.type === type);
  const [shape] = find("shape");
  assert.deepEqual([shape.shape, shape.bold, shape.align, shape.size, shape.locked], ["hexagon", true, "left", 20, true]);
  const [table] = find("table");
  assert.equal(table.header, true);
  assert.equal(table.rows[1][1].length, 121);
  const [image] = find("image");
  assert.deepEqual([image.image, image.text], ["abc.png", "Map"]);
  assert.equal(find("link")[0].url, "https://example.com/");
  const [styled, pinned] = find("connector");
  assert.deepEqual([styled.style, styled.dash, styled.start, styled.end], ["elbow", "dashed", "arrow", "none"]);
  assert.deepEqual([pinned.style, pinned.fromSide, pinned.toSide, pinned.dash, pinned.start, pinned.end], ["straight", "s", "n", undefined, undefined, undefined]);
  const legacy = summarize({ rev: 1, items: { w: { id: "w", type: "connector", from: { x: 0, y: 0 }, to: { x: 9, y: 9 }, end: "arrow", color: "ink", text: "", z: 1 } } });
  assert.equal(legacy.items[0].style, "curved");
});

test("an image is stored with the board by its bytes, sized from its picture and served back", async () => {
  const book = await freshBook();
  const wide = png(800, 400);
  const first = await book.applyBoard({
    page: "research",
    ops: [
      { op: "add", ref: "pic", item: { type: "image", image: wide.toString("base64"), text: "Persona map", x: 0, y: 0 } },
      { op: "add", ref: "tall", item: { type: "image", image: gif(100, 300), w: 50, x: 600, y: 0 } },
      { op: "add", ref: "photo", item: { type: "image", image: `data:image/jpeg;base64,${jpeg(1200, 900).toString("base64")}`, x: 900, y: 0 } },
    ],
  });
  const board = await book.board("research");
  const pic = board.items[first.refs.pic];
  assert.match(pic.src, /^[0-9a-f]{32}\.png$/);
  assert.equal("image" in pic, false);
  assert.deepEqual([pic.w, pic.h, pic.text], [480, 240, "Persona map"]);
  assert.deepEqual([board.items[first.refs.tall].w, board.items[first.refs.tall].h], [50, 150]);
  assert.deepEqual([board.items[first.refs.photo].w, board.items[first.refs.photo].h], [480, 360]);
  const stored = await book.store.read(`boards/research/images/${pic.src}`);
  assert.ok(stored.equals(wide));
  const served = await book.boardImage("research", pic.src);
  assert.equal(served.type, "image/png");
  assert.ok(served.data.equals(wide));
  const again = await book.applyBoard({ page: "research", ops: [{ op: "add", ref: "copy", item: { type: "image", image: wide, x: 0, y: 500 } }] });
  assert.equal((await book.board("research")).items[again.refs.copy].src, pic.src);
  const swapped = await book.applyBoard({ page: "research", ops: [{ op: "update", id: pic.id, set: { image: gif(10, 10) } }] });
  assert.match(swapped.ops[0].set.src, /\.gif$/);
  await assert.rejects(book.applyBoard({ page: "research", ops: [{ op: "add", item: { type: "image", image: Buffer.from("<svg xmlns='http://www.w3.org/2000/svg'/>").toString("base64") } }] }), /PNG, JPEG, WebP or GIF/);
  await assert.rejects(book.applyBoard({ page: "research", ops: [{ op: "add", item: { type: "image", image: "/etc/hosts" } }] }), /PNG, JPEG, WebP or GIF/);
  const huge = Buffer.concat([png(10, 10), Buffer.alloc(BOARD_IMAGE_BYTES)]);
  await assert.rejects(book.applyBoard({ page: "research", ops: [{ op: "add", item: { type: "image", image: huge } }] }), /at most 8 MB/);
  for (const file of ["../project.json", "..%2Fproject.json", `../research/images/${pic.src}`, "nope.png", "a.svg"]) await assert.rejects(book.boardImage("research", file), /no image/);
  await assert.rejects(book.boardImage("missing", pic.src), /no image/);
  await book.store.write("boards/research/images/fake.png", gif(1, 1));
  await assert.rejects(book.boardImage("research", "fake.png"), /no image/);
});

test("the image route serves only stored pictures, as images that cannot run", async () => {
  const dir = await mkdtemp(join(tmpdir(), "screenbook-board-route-"));
  const book = new Book(localStore(dir));
  await book.init({ name: "CRM" });
  await book.createPage({ name: "Research", kind: "board" });
  const made = await book.applyBoard({ page: "research", ops: [{ op: "add", ref: "pic", item: { type: "image", image: png(4, 4) } }] });
  const file = made.ops[0].item.src;
  const server = createViewerServer({ alwaysBeta: true, store: localStore(dir) });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const served = await fetch(`${base}/api/boards/research/images/${file}`);
  assert.equal(served.status, 200);
  assert.equal(served.headers.get("content-type"), "image/png");
  assert.equal(served.headers.get("x-content-type-options"), "nosniff");
  assert.match(served.headers.get("content-security-policy"), /default-src 'none'; sandbox/);
  assert.ok(Buffer.from(await served.arrayBuffer()).equals(png(4, 4)));
  for (const path of [`/api/boards/research/images/nope.png`, `/api/boards/research/images/a.svg`, `/api/boards/research/images/..%2Fresearch.json`, `/api/boards/other/images/${file}`]) {
    assert.equal((await fetch(`${base}${path}`)).status, 404, path);
  }
  assert.equal((await fetch(`${base}/_beta/mermaid.js`)).status, 200);
});

test("an image source is a file path, base64 or an https URL on a public address", async () => {
  const dir = await mkdtemp(join(tmpdir(), "screenbook-image-source-"));
  const path = join(dir, "persona.png");
  await writeFile(path, png(20, 10));
  assert.ok((await readImageSource(path)).equals(png(20, 10)));
  assert.ok((await readImageSource(gif(3, 3).toString("base64"))).equals(gif(3, 3)));
  assert.ok((await readImageSource(`data:image/png;base64,${png(2, 2).toString("base64")}`)).equals(png(2, 2)));
  assert.ok((await readImageSource("https://example.com/a.png", { fetchUrl: async () => png(5, 5) })).equals(png(5, 5)));
  await assert.rejects(readImageSource("https://example.com/a.svg", { fetchUrl: async () => Buffer.from("<svg/>") }), /PNG, JPEG, WebP or GIF/);
  await assert.rejects(readImageSource(path, { files: false }), /cannot read files/);
  await assert.rejects(readImageSource(join(dir, "missing.png")), /no image file/);
  await assert.rejects(readImageSource("http://example.com/a.png"), /https/);
  await assert.rejects(readImageSource("file:///etc/hosts"), /https/);
  await assert.rejects(readImageSource("https://127.0.0.1/a.png"), /private address/);
  await assert.rejects(readImageSource("https://[::1]/a.png"), /private address/);
  await assert.rejects(readImageSource("https://169.254.169.254/latest"), /private address/);
  await assert.rejects(readImageSource(""), /empty/);
  const textFile = join(dir, "notes.png");
  await writeFile(textFile, "not a picture");
  await assert.rejects(readImageSource(textFile), /PNG, JPEG, WebP or GIF/);
  for (const address of ["10.0.0.1", "172.20.1.1", "192.168.1.1", "100.64.0.1", "0.0.0.0", "::ffff:127.0.0.1", "fd00::1", "fe80::1"]) assert.equal(isPublicAddress(address), false, address);
  for (const address of ["8.8.8.8", "151.101.1.1", "2606:4700::1111"]) assert.equal(isPublicAddress(address), true, address);
  for (const address of ["::ffff:a00:1", "[::ffff:a00:1]", "::ffff:7f00:1", "0:0:0:0:0:ffff:a9fe:a9fe", "::ffff:0:a00:1", "::a00:1", "64:ff9b::a00:1", "64:ff9b:1::1", "2002:a00:1::1", "fe80::1%en0", "fec0::1", "::", "::1"]) assert.equal(isPublicAddress(address), false, address);
  for (const address of ["::ffff:808:808", "::ffff:8.8.8.8", "64:ff9b::808:808", "2002:808:808::1"]) assert.equal(isPublicAddress(address), true, address);
  await assert.rejects(readImageSource("https://[::ffff:10.0.0.1]/a.png"), /private address/);
  await assert.rejects(readImageSource("https://[::ffff:169.254.169.254]/latest"), /private address/);
  assert.deepEqual(imageSize(jpeg(640, 480)), { width: 640, height: 480 });
  assert.deepEqual(fittedSize(png(100, 50)), { w: 100, h: 50 });
  assert.deepEqual(fittedSize(png(100, 50), { h: 20 }), { w: 40, h: 20 });
});

test("write_board takes an image path, keeps only the stored file and read_board shows it", async () => {
  const book = await freshBook();
  const dir = await mkdtemp(join(tmpdir(), "screenbook-image-tool-"));
  const path = join(dir, "journey.png");
  await writeFile(path, png(960, 540));
  const tools = buildTools(book, { presence: null, render: async () => ({ png: Buffer.from("") }) });
  const wrote = JSON.parse(
    (
      await tools.write_board.run({
        page: "research",
        ops: [
          { op: "add", item: { type: "image", image: path, text: "Journey of a teacher", x: 0, y: 0 } },
          { op: "add", item: { type: "link", url: "https://example.com/interview", text: "Interview 3", x: 600, y: 0 } },
          { op: "add", item: { type: "table", rows: [["Step", "Pain"], ["Plan", "No time"]], x: 0, y: 400 } },
          { op: "diagram", mermaid: "graph LR\n a[Plan] --> b{Ready?}", x: 0, y: 700 },
        ],
      })
    ).content[0].text,
  );
  const added = wrote.added.find((item) => item.type === "image");
  assert.match(added.image, /^[0-9a-f]{32}\.png$/);
  const read = JSON.parse((await tools.read_board.run({ page: "research" })).content[0].text);
  const image = read.items.find((item) => item.type === "image");
  assert.deepEqual([image.image, image.text, image.box], [added.image, "Journey of a teacher", [0, 0, 480, 270]]);
  assert.equal(read.items.find((item) => item.type === "link").url, "https://example.com/interview");
  assert.deepEqual(read.items.find((item) => item.type === "table").rows, [["Step", "Pain"], ["Plan", "No time"]]);
  assert.ok(read.items.some((item) => item.type === "shape" && item.shape === "diamond" && item.text === "Ready?"));
  const hosted = buildTools(book, { presence: null, ask: true });
  const refused = await hosted.write_board.run({ page: "research", ops: [{ op: "add", item: { type: "image", image: path } }] }).catch((error) => error);
  assert.match(refused.message, /cannot read files/);
  assert.match(tools.write_board.description, /diagram/);
  assert.match(tools.write_board.description, /locked/);
  assert.match(tools.read_board.description, /tables, images, links/);
});

test("a text without a width grows with its longest line, and an empty one keeps the default", () => {
  const { items, refs } = expandOps({ rev: 0, items: {} }, [
    { op: "add", ref: "title", item: { type: "text", text: "Discovery: how the team reviews screens", size: 40, x: 0, y: 0 } },
    { op: "add", ref: "blank", item: { type: "text", x: 0, y: 100 } },
    { op: "add", ref: "fixed", item: { type: "text", text: "Fixed width", w: 300, x: 0, y: 200 } },
  ]);
  assert.ok(items[refs.title].w > 800);
  assert.equal(items[refs.blank].w, 240);
  assert.equal(items[refs.fixed].w, 300);
});

test("a table row grows with the longest text in it, so a wrapped cell is never cut", () => {
  const rows = [["Short", "Short"], ["A cell with enough words to wrap into three lines or more", "Short"]];
  const [first, second] = tableRowHeights(rows, [160, 160]);
  assert.equal(first, 40);
  assert.ok(second > 60);
  const { items, refs } = expandOps({ rev: 0, items: {} }, [{ op: "add", ref: "grid", item: { type: "table", rows, x: 0, y: 0 } }]);
  assert.equal(items[refs.grid].h, first + second);
});
