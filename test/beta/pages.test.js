import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { localStore } from "../../src/store/local.js";
import { Book } from "../../src/book.js";
import { onPage, pageOfSection, pagesOf } from "../../viewer-beta/pages.js";

async function bookWithSections(names) {
  const book = new Book(localStore(await mkdtemp(join(tmpdir(), "screenbook-pages-"))));
  await book.init({ name: "CRM" });
  for (const name of names) await book.writeScreen({ proposal: "p", screen: `screen-${name}`, section: name, html: "<p>a</p>" });
  return book;
}

const shape = (pages) => pages.map((page) => [page.id, page.sections]);

test("without pages every section lives on one page", () => {
  const pages = pagesOf({ sections: [{ id: "a" }, { id: "b" }] });
  assert.deepEqual(shape(pages), [["telas", ["a", "b"]]]);
  assert.equal(onPage(pages, "telas", null), true);
});

test("sections nobody placed fall on the first page, and gone sections drop out", () => {
  const pages = pagesOf({
    sections: [{ id: "a" }, { id: "b" }, { id: "c" }],
    pages: [{ id: "one", name: "One", sections: ["gone"] }, { id: "two", name: "Two", sections: ["b", "a"] }],
  });
  assert.deepEqual(shape(pages), [["one", ["c"]], ["two", ["b", "a"]]]);
  assert.equal(pageOfSection(pages, "a").id, "two");
  assert.equal(onPage(pages, "two", null), false);
});

test("a page is created, renamed, reordered and receives a section", async () => {
  const book = await bookWithSections(["Orders · list", "Orders · returns"]);
  const created = await book.createPage({ name: "Archive", by: "Ana" });
  assert.equal(created.id, "archive");
  assert.deepEqual(shape(pagesOf(await book.project())), [["telas", ["orders-list", "orders-returns"]], ["archive", []]]);
  await book.moveSection({ section: "orders-returns", page: "archive", by: "Ana" });
  await book.updatePage({ page: "archive", name: "Archived", index: 0, by: "Ana" });
  const pages = pagesOf(await book.project());
  assert.deepEqual(pages.map((page) => page.name), ["Archived", "Orders"]);
  assert.deepEqual(shape(pages), [["archive", ["orders-returns"]], ["telas", ["orders-list"]]]);
});

test("a new subject gets a page of its own, and a new part of a subject joins its page", async () => {
  const book = await bookWithSections(["Orders · list"]);
  assert.deepEqual(pagesOf(await book.project()).map((page) => [page.id, page.name]), [["telas", "Orders"]]);
  await book.createPage({ name: "Ideas", kind: "board" });
  await book.writeScreen({ proposal: "p", screen: "detail", section: "Orders · detail", html: "<p>n</p>" });
  await book.writeScreen({ proposal: "p", screen: "refund", section: "Returns: refund", html: "<p>n</p>" });
  await book.writeScreen({ proposal: "p", screen: "refund-done", section: "Returns · done", html: "<p>n</p>" });
  const pages = pagesOf(await book.project());
  assert.deepEqual(pages.map((page) => [page.id, page.name]), [["telas", "Orders"], ["returns", "Returns"], ["ideas", "Ideas"]]);
  assert.deepEqual(shape(pages), [["telas", ["orders-list", "orders-detail"]], ["returns", ["returns-refund", "returns-done"]], ["ideas", []]]);
});

test("a section made by arranging the canvas also gets the page of its subject", async () => {
  const book = await bookWithSections(["Orders · list", "Orders · detail"]);
  await book.arrange({ sections: [{ name: "Orders · list", screens: ["screen-Orders · list"] }, { name: "Billing · invoices", screens: ["screen-Orders · detail"] }] });
  assert.deepEqual(shape(pagesOf(await book.project())), [["telas", ["orders-list", "orders-detail"]], ["billing", ["billing-invoices"]]]);
});

test("deleting a page hands its sections to the page before it", async () => {
  const book = await bookWithSections(["Area · a", "Area · b"]);
  await book.createPage({ name: "Two" });
  await book.moveSection({ section: "area-b", page: "two" });
  await assert.rejects(book.createPage({ name: "  " }), /needs a name/);
  const result = await book.deletePage({ page: "two" });
  assert.equal(result.movedTo, "telas");
  assert.deepEqual(shape(pagesOf(await book.project())), [["telas", ["area-a", "area-b"]]]);
  await assert.rejects(book.deletePage({ page: "telas" }), /last page/);
});

test("two pages with the same name get different ids", async () => {
  const book = await bookWithSections(["A"]);
  await book.createPage({ name: "Rascunho" });
  const second = await book.createPage({ name: "Rascunho" });
  assert.equal(second.id, "rascunho-2");
});

test("a section nobody placed joins the page of its subject, else the first page", () => {
  const project = {
    sections: [
      { id: "student", name: "Aluno" },
      { id: "reports", name: "Painel · Relatórios" },
      { id: "new-reports", name: "Painel 2.0 · Relatórios" },
      { id: "panel-fix", name: "Painel · erro na busca" },
      { id: "later", name: "painel 2.0 · Conteúdos" },
      { id: "activities", name: "Atividades v4" },
      { id: "odd", name: "Login" },
    ],
    pages: [
      { id: "home", name: "Aluno", sections: ["student"] },
      { id: "panel", name: "Painel do educador", sections: ["reports"] },
      { id: "panel-2", name: "Painel 2.0", sections: ["new-reports"] },
      { id: "atividades", name: "Atividades", sections: [] },
      { id: "board", name: "Login", kind: "board", sections: [] },
    ],
  };
  assert.deepEqual(shape(pagesOf(project)), [
    ["home", ["student", "odd"]],
    ["panel", ["reports", "panel-fix"]],
    ["panel-2", ["new-reports", "later"]],
    ["atividades", ["activities"]],
    ["board", []],
  ]);
});
