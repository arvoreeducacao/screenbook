import { escapeHtml, openMenu } from "./menu.js";
import { homePage, isBoard, onPage, pageOfSection, pagesOf } from "./pages.js";
import { t } from "./i18n.js";

const OPEN_KEY = "screenbook.tabs";
const BOARD_MARK = '<svg class="page-row-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8.3 10a.7.7 0 0 1-.626-1.079L11.4 3a.7.7 0 0 1 1.198-.043L16.3 8.9a.7.7 0 0 1-.572 1.1Z"/><rect x="3" y="14" width="7" height="7" rx="1"/><circle cx="17.5" cy="17.5" r="3.5"/></svg>';
const PAGE_MARK = '<svg class="page-row-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 8V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h8"/><path d="M10 19v-3.96 3.15"/><path d="M7 19h5"/><rect width="6" height="10" x="16" y="12" rx="2"/></svg>';
const CHECK_MARK = '<svg class="page-row-check" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7"/></svg>';

function read(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

const CAN_PRERENDER = typeof HTMLScriptElement !== "undefined" && Boolean(HTMLScriptElement.supports?.("speculationrules"));

export function goHome() {
  const home = document.querySelector('meta[name="screenbook-home"]')?.content;
  if (home) window.top.location.href = home;
  else location.href = "/";
}

export function createTabs({ base, state, bar, menu, closeMenu, api, post, ensureName, refresh, toast, readOnly, onChange, shownBySection, showEverything }) {
  const list = document.getElementById("page-list") ?? bar;
  const listSection = document.getElementById("pages-sec");
  const addButton = document.getElementById("page-add");
  const hosted = document.querySelector('meta[name="screenbook-products"]')?.content === "off";
  const product = hosted ? "" : base.replace(/^\//, "");
  const pageKey = `screenbook.page.${hosted ? base : product || "_"}`;
  let products = null;
  let renaming = null;
  let revealed = null;
  let dragged = null;

  let known = { project: null, pages: [] };
  const pages = () => {
    const project = state.data?.project;
    if (!project || known.project !== project) known = { project, pages: pagesOf(project) };
    return known.pages;
  };
  const current = () => pages().find((page) => page.id === state.page) ?? pages()[0];

  function openProducts() {
    const saved = (read(OPEN_KEY) ?? "").split(",").filter(Boolean);
    return product && !saved.includes(product) ? [...saved, product] : saved;
  }

  function setOpenProducts(list) {
    write(OPEN_KEY, list.join(","));
  }

  async function loadProducts() {
    if (!product || products) return;
    products = await api("/api/products").catch(() => []);
    const known = new Set(products.map((entry) => entry.id));
    setOpenProducts(openProducts().filter((id) => known.has(id)));
    render();
  }

  function remember() {
    const url = new URL(location.href);
    if (state.page && state.page !== pages()[0].id) url.searchParams.set("page", state.page);
    else url.searchParams.delete("page");
    history.replaceState(history.state, "", url);
    write(pageKey, state.page ?? "");
  }

  function go(pageId, { fit = true } = {}) {
    const target = pages().find((page) => page.id === pageId) ?? pages()[0];
    if (target.id === current().id && state.page) return;
    state.page = target.id;
    remember();
    if (fit) fillEmptyPage();
    onChange({ fit });
  }

  function showFor(sectionId) {
    const target = pageOfSection(pages(), sectionId ?? null);
    if (target.id !== current().id) go(target.id, { fit: false });
  }

  function visible(sectionId) {
    return onPage(pages(), current().id, sectionId ?? null);
  }

  function showMenu(event, title, entries) {
    openMenu({ menu, close: closeMenu, event, title, entries });
  }

  async function save(path, body) {
    const by = await ensureName();
    if (!by) return null;
    try {
      const result = await post(`${base}${path}`, { ...body, by });
      await refresh(true);
      return result;
    } catch (error) {
      toast(t("Could not do it: {error}", { error: error.message }));
      return null;
    }
  }

  function chooseKind(event) {
    showMenu(event, t("New page"), [
      { label: t("Page of screens"), run: () => createPage("screens") },
      { label: t("Board"), run: () => createPage("board") },
    ]);
  }

  async function createPage(kind = "screens") {
    const board = kind === "board";
    const taken = new Set(pages().map((page) => page.name));
    let n = board ? 1 : pages().length + 1;
    const nameOf = (count) => (board ? t("Board {n}", { n: count }) : t("Page {n}", { n: count }));
    while (taken.has(nameOf(n))) n++;
    const made = await save("/api/pages", { name: nameOf(n), ...(board ? { kind: "board" } : {}) });
    if (!made) return;
    renaming = made.id;
    go(made.id);
    render();
  }

  async function renamePage(pageId, name) {
    if (renaming !== pageId) return;
    renaming = null;
    const page = pages().find((entry) => entry.id === pageId);
    const clean = name.trim();
    if (!page || !clean || clean === page.name) return render();
    await save(`/api/pages/${pageId}`, { name: clean });
  }

  async function movePage(pageId, index) {
    await save(`/api/pages/${pageId}`, { index });
  }

  async function deletePage(page) {
    const count = page.sections.length;
    const list = pages();
    const at = list.findIndex((entry) => entry.id === page.id);
    const heir = at === 0 ? list[1] : list[at - 1];
    const detail = count ? ` ${count === 1 ? t("Its section moves to \"{page}\".", { page: heir.name }) : t("Its {n} sections move to \"{page}\".", { n: count, page: heir.name })}` : "";
    if (!confirm(`${t("Delete the page \"{page}\"?", { page: page.name })}${detail}`)) return;
    const result = await save(`/api/pages/${page.id}/delete`, {});
    if (result) go(result.movedTo);
  }

  async function moveSection(sectionId, pageId) {
    const page = pages().find((entry) => entry.id === pageId);
    const done = await save(`/api/sections/${sectionId}/page`, { page: pageId });
    if (!done) return;
    const name = state.data.project.sections.find((section) => section.id === sectionId)?.name ?? sectionId;
    toast(t("\"{section}\" moved to {page}.", { section: name, page: page.name }), { label: t("Go there"), run: () => go(pageId) });
  }

  async function moveSectionToNewPage(sectionId) {
    const name = state.data.project.sections.find((section) => section.id === sectionId)?.name ?? t("New page");
    const made = await save("/api/pages", { name });
    if (made) await moveSection(sectionId, made.id);
  }

  function sectionMenu(event, sectionId) {
    if (readOnly() || !sectionId) return;
    event.preventDefault();
    event.stopPropagation();
    const here = current().id;
    const others = pages().filter((page) => page.id !== here && !isBoard(page));
    const name = state.data.project.sections.find((section) => section.id === sectionId)?.name ?? "";
    showMenu(event, t("Move \"{section}\" to", { section: name }), [
      ...others.map((page) => ({ label: page.name, run: () => moveSection(sectionId, page.id) })),
      ...(others.length ? [null] : []),
      { label: t("New page with this section"), run: () => moveSectionToNewPage(sectionId) },
    ]);
  }

  function pageMenu(event, page) {
    if (readOnly()) return;
    event.preventDefault();
    const list = pages();
    const at = list.indexOf(page);
    showMenu(event, page.name, [
      { label: t("Rename"), run: () => ((renaming = page.id), render()) },
      { label: t("Move up"), disabled: at === 0, run: () => movePage(page.id, at - 1) },
      { label: t("Move down"), disabled: at === list.length - 1, run: () => movePage(page.id, at + 1) },
      null,
      { label: t("Delete page"), disabled: list.length === 1, run: () => deletePage(page) },
    ]);
  }

  function productMenu(event) {
    const open = new Set(openProducts());
    const rest = (products ?? []).filter((entry) => !open.has(entry.id));
    showMenu(event, rest.length ? t("Open product") : "", [
      ...rest.map((entry) => ({ label: entry.name, run: () => switchProduct(entry.id) })),
      ...(rest.length ? [null] : []),
      { label: t("All products"), run: goHome },
    ]);
  }

  let warmed = null;

  function warm(id) {
    const url = `/${id}/`;
    if (!CAN_PRERENDER || id === product || warmed?.dataset.url === url) return;
    warmed?.remove();
    warmed = document.createElement("script");
    warmed.type = "speculationrules";
    warmed.dataset.url = url;
    warmed.textContent = JSON.stringify({ prerender: [{ source: "list", urls: [url] }] });
    document.head.appendChild(warmed);
  }

  function switchProduct(id) {
    const list = openProducts();
    if (!list.includes(id)) setOpenProducts([...list, id]);
    location.href = `/${id}/`;
  }

  function closeProduct(id) {
    const list = openProducts();
    const at = list.indexOf(id);
    const rest = list.filter((entry) => entry !== id);
    setOpenProducts(rest);
    if (id !== product) return render();
    const next = rest[Math.min(at, rest.length - 1)];
    location.href = next ? `/${next}/` : "/";
  }

  function productTabs() {
    if (!product || readOnly()) return "";
    const names = new Map((products ?? []).map((entry) => [entry.id, entry.name]));
    names.set(product, state.data?.project?.name ?? product);
    const tabs = openProducts()
      .filter((id) => names.has(id))
      .map(
        (id) =>
          `<div class="ptab${id === product ? " on" : ""}" data-product="${escapeHtml(id)}" title="${escapeHtml(names.get(id))}"><span class="ptab-initial">${escapeHtml(names.get(id).trim().charAt(0).toUpperCase())}</span><span class="ptab-name">${escapeHtml(names.get(id))}</span><button class="ptab-close" data-close="${escapeHtml(id)}" aria-label="${escapeHtml(t("Close {name}", { name: names.get(id) }))}">×</button></div>`,
      )
      .join("");
    return `<div class="tabs-group products" role="tablist" aria-label="${escapeHtml(t("Open products"))}">${tabs}<button class="tab-add" data-add-product title="${escapeHtml(t("Open another product"))}" aria-label="${escapeHtml(t("Open another product"))}">+</button></div>`;
  }

  function shownOn(page, shown) {
    const ids = page === homePage(pages()) ? [...page.sections, null] : page.sections;
    const entries = ids.map((id) => shown.get(id)).filter(Boolean);
    return { total: entries.reduce((sum, entry) => sum + entry.total, 0), changed: entries.reduce((sum, entry) => sum + entry.changed, 0) };
  }

  function fillEmptyPage() {
    const page = current();
    if (isBoard(page) || !page.sections.length) return;
    const filled = () => shownOn(page, shownBySection()).total > 0;
    if (!filled()) showEverything(filled);
  }

  function firstShown() {
    const shown = shownBySection();
    if (isBoard(current()) || shownOn(current(), shown).total) return null;
    return pages().find((page) => !isBoard(page) && shownOn(page, shown).total) ?? null;
  }

  function pageRows() {
    const here = current().id;
    const shown = shownBySection();
    return pages()
      .map((page) => {
        const held = isBoard(page) ? null : shownOn(page, shown);
        const dim = Boolean(held && page.sections.length && !held.total);
        return page.id === renaming
          ? `<input class="page-row renaming" data-rename="${escapeHtml(page.id)}" value="${escapeHtml(page.name)}" maxlength="60" aria-label="${escapeHtml(t("Page name"))}">`
          : `<button class="page-row${page.id === here ? " on" : ""}${isBoard(page) ? " board" : ""}${dim ? " dim" : ""}" aria-current="${page.id === here ? "page" : "false"}" data-page="${escapeHtml(page.id)}" draggable="${!readOnly()}"${dim ? ` title="${escapeHtml(t("No screen here in this filter. Click to see everything."))}"` : ""}>${isBoard(page) ? BOARD_MARK : PAGE_MARK}<span class="page-row-name">${escapeHtml(page.name)}</span>${held?.changed ? `<i class="ly-dot prop" role="img" aria-label="${escapeHtml(t("Has screens in a proposal"))}"></i>` : ""}${page.id === here ? CHECK_MARK : ""}</button>`;
      })
      .join("");
  }

  function render() {
    if (!state.data) return;
    if (renaming && list.querySelector(`[data-rename="${CSS.escape(renaming)}"]`)) return;
    if (!pages().some((page) => page.id === state.page)) state.page = pages()[0].id;
    const showPages = !readOnly() || pages().length > 1;
    const products = productTabs();
    bar.hidden = !products;
    bar.innerHTML = products;
    if (listSection) listSection.hidden = !showPages;
    if (addButton) addButton.hidden = readOnly();
    list.innerHTML = showPages ? pageRows() : "";
    if (revealed !== state.page) {
      revealed = state.page;
      list.querySelector(".page-row.on")?.scrollIntoView({ block: "nearest" });
    }
    bar.querySelectorAll("[data-product]").forEach((tab) => {
      tab.addEventListener("click", (event) => {
        if (event.target.closest("[data-close]")) return;
        if (tab.dataset.product !== product) switchProduct(tab.dataset.product);
      });
      tab.addEventListener("pointerenter", () => warm(tab.dataset.product));
    });
    bar.querySelectorAll("[data-close]").forEach((button) => button.addEventListener("click", () => closeProduct(button.dataset.close)));
    bar.querySelector("[data-add-product]")?.addEventListener("click", (event) => productMenu(event));
    list.querySelectorAll("[data-page]").forEach((tab) => {
      const page = pages().find((entry) => entry.id === tab.dataset.page);
      tab.addEventListener("click", () => go(page.id));
      tab.addEventListener("dblclick", () => {
        if (readOnly()) return;
        renaming = page.id;
        render();
      });
      tab.addEventListener("contextmenu", (event) => pageMenu(event, page));
      tab.addEventListener("dragstart", (event) => {
        dragged = page.id;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", page.id);
      });
      tab.addEventListener("dragover", (event) => {
        if (!dragged && !event.dataTransfer.types.includes("application/x-screenbook-section")) return;
        event.preventDefault();
        tab.classList.add("drop");
      });
      tab.addEventListener("dragleave", () => tab.classList.remove("drop"));
      tab.addEventListener("drop", (event) => {
        event.preventDefault();
        tab.classList.remove("drop");
        const section = event.dataTransfer.getData("application/x-screenbook-section");
        if (section) {
          if (isBoard(page)) return;
          if (page.id !== current().id || !page.sections.includes(section)) moveSection(section, page.id);
          return;
        }
        const from = dragged;
        dragged = null;
        if (!from || from === page.id) return;
        movePage(from, pages().findIndex((entry) => entry.id === page.id));
      });
      tab.addEventListener("dragend", () => (dragged = null));
    });
    const input = list.querySelector("[data-rename]");
    if (input) {
      input.focus();
      input.select();
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") renamePage(input.dataset.rename, input.value);
        if (event.key === "Escape") {
          renaming = null;
          render();
        }
      });
      input.addEventListener("blur", () => renamePage(input.dataset.rename, input.value));
    }
  }

  function start() {
    addButton?.addEventListener("click", chooseKind);
    const asked = new URLSearchParams(location.search).get("page") ?? read(pageKey);
    state.page = asked || null;
    loadProducts();
  }

  return {
    start,
    render,
    go,
    showFor,
    visible,
    pages,
    firstShown,
    fillEmptyPage,
    current,
    sectionMenu,
    createPage,
    moveSection,
    switchProduct,
    product,
    products: () => products ?? [],
    renameCurrent: () => ((renaming = current().id), render()),
  };
}
