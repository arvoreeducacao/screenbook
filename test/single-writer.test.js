import { test } from "node:test";
import assert from "node:assert/strict";
import { singleWriter } from "../src/store/single-writer.js";
import { Book } from "../src/book.js";

function countingStore(files) {
  const reads = new Map();
  let lists = 0;
  return {
    kind: "s3",
    describe: () => "memory",
    reads,
    get lists() {
      return lists;
    },
    async read(path) {
      reads.set(path, (reads.get(path) ?? 0) + 1);
      await new Promise((resolve) => setTimeout(resolve, 5));
      return files.has(path) ? Buffer.from(files.get(path)) : null;
    },
    async write(path, data) {
      await new Promise((resolve) => setTimeout(resolve, 5));
      files.set(path, Buffer.from(data));
    },
    async list(prefix) {
      lists += 1;
      return [...files.keys()].filter((path) => path.startsWith(prefix)).sort();
    },
  };
}

test("many readers asking for the same file at once cost one read from the store", async () => {
  const raw = countingStore(new Map([["crm/screens/home/meta.json", '{"id":"home"}']]));
  const store = singleWriter(raw);
  const results = await Promise.all(Array.from({ length: 50 }, () => store.read("crm/screens/home/meta.json")));
  assert.equal(raw.reads.get("crm/screens/home/meta.json"), 1);
  assert.ok(results.every((buffer) => buffer.toString("utf8") === '{"id":"home"}'));
});

test("screen metadata stays cached while big screenshots churn through the file cache", async () => {
  const files = new Map([["crm/screens/home/meta.json", '{"id":"home"}']]);
  for (let index = 0; index < 20; index++) files.set(`crm/screens/home/v${index}.png`, "x".repeat(1000));
  const raw = countingStore(files);
  const store = singleWriter(raw, { cacheBytes: 4000 });
  await store.read("crm/screens/home/meta.json");
  for (let index = 0; index < 20; index++) await store.read(`crm/screens/home/v${index}.png`);
  await store.read("crm/screens/home/meta.json");
  assert.equal(raw.reads.get("crm/screens/home/meta.json"), 1);
});

test("a write during a slow read wins over the read", async () => {
  const raw = countingStore(new Map([["crm/project.json", '{"name":"old"}']]));
  const store = singleWriter(raw);
  const reading = store.read("crm/project.json");
  await store.write("crm/project.json", '{"name":"new"}');
  await reading;
  assert.equal((await store.read("crm/project.json")).toString("utf8"), '{"name":"new"}');
});

test("a read that starts during a slow write gets the new file", async () => {
  const raw = countingStore(new Map([["crm/project.json", '{"name":"old"}']]));
  const store = singleWriter(raw);
  await store.read("crm/project.json");
  const writing = store.write("crm/project.json", '{"name":"new"}');
  const seen = await store.read("crm/project.json");
  await writing;
  assert.equal(seen.toString("utf8"), '{"name":"new"}');
});

test("two writes of the same file land in the order they were made", async () => {
  const files = new Map();
  const raw = {
    kind: "s3",
    describe: () => "memory",
    async read(path) {
      return files.has(path) ? Buffer.from(files.get(path)) : null;
    },
    async write(path, data) {
      await new Promise((resolve) => setTimeout(resolve, String(data).includes("first") ? 20 : 1));
      files.set(path, Buffer.from(data));
    },
    async list() {
      return [...files.keys()];
    },
  };
  const store = singleWriter(raw);
  await Promise.all([store.write("crm/project.json", '{"name":"first"}'), store.write("crm/project.json", '{"name":"second"}')]);
  assert.equal(files.get("crm/project.json").toString("utf8"), '{"name":"second"}');
  assert.equal((await store.read("crm/project.json")).toString("utf8"), '{"name":"second"}');
});

test("people polling the overview at the same time share one build of it", async () => {
  const book = new Book(singleWriter(countingStore(new Map())));
  let builds = 0;
  book.buildOverview = async () => {
    builds += 1;
    await new Promise((resolve) => setTimeout(resolve, 5));
    return { screens: [] };
  };
  const results = await Promise.all(Array.from({ length: 20 }, () => book.overview("claude")));
  assert.equal(builds, 1);
  assert.ok(results.every((result) => result === results[0]));
  await book.overview("claude");
  assert.equal(builds, 2);
});
