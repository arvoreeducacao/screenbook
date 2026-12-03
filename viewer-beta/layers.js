import { arrange } from "./arrange.js";
import { escapeHtml } from "./menu.js";
import { pageOfSection } from "./pages.js";
import { t } from "./i18n.js";

const CHEVRON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>';
const SECTION_ICON = '<svg class="ly-sec-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="7.5" width="17" height="12.5" rx="1.5"/><path d="M3.5 7.5v-2a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v2"/></svg>';

function fold(text) {
  return String(text ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
}

const OPEN_UP_TO = 150;

export function matchesScreen(screen, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = fold(`${screen.number} ${screen.name} ${screen.id} ${screen.route ?? ""}`);
  return words.every((word) => haystack.includes(word));
}

export function createLayers({ state, list, search, statusFilter = null, filter, tabs, focusSection, focusPlaced, focusProposal, showAllDevices = () => {}, onPick, board = () => null }) {
  const toggled = new Map();
  let roomy = true;
  let query = "";
  let picked = "all";

  const sectionKey = (id) => id ?? "sem-secao";
  const isOpen = (key) => toggled.get(key) ?? roomy;

  function placedOf(screenId) {
    const placed = state.placed.filter((entry) => entry.item.screen.id === screenId);
    return placed.find((entry) => entry.item.kind === "proposal") ?? placed[0] ?? null;
  }

  function latestProposal(screen) {
    const versions = [...screen.versions].reverse();
    for (const entry of versions) {
      const proposal = state.data.proposals.find((record) => record.id === entry.proposal && record.status === "open");
      if (proposal) return proposal;
    }
    return null;
  }

  function isPending(proposal, screen) {
    const version = proposal.screens[screen.id];
    return version !== undefined && version !== screen.official && !proposal.approved?.[screen.id];
  }

  function pendingProposal(screen) {
    let found = null;
    for (const proposal of state.data.proposals) {
      if (proposal.status !== "open" || !isPending(proposal, screen)) continue;
      const version = proposal.screens[screen.id];
      if (!found || version > found.screens[screen.id]) found = proposal;
    }
    return found;
  }

  function statuses() {
    const placed = new Set();
    const changed = new Set();
    for (const { item } of state.placed) {
      placed.add(item.screen.id);
      if (item.kind === "proposal") changed.add(item.screen.id);
    }
    return (screen) => {
      if (placed.has(screen.id)) return changed.has(screen.id) ? "prop" : "live";
      return screen.official && picked !== "prop" ? "live" : "prop";
    };
  }

  function reveal(screenId, { preferProposal = false } = {}) {
    const screen = state.data.screens.find((entry) => entry.id === screenId);
    if (!screen) return false;
    tabs.showFor(screen.section);
    let placed = placedOf(screenId);
    if (!placed || (preferProposal && placed.item.kind !== "proposal")) {
      const proposal = (preferProposal && pendingProposal(screen)) || latestProposal(screen);
      if (proposal && state.focus !== proposal.id && state.focus !== "all") focusProposal(proposal.id);
      placed = placedOf(screenId) ?? placed;
    }
    if (!placed && screen.official && state.focus) {
      focusProposal(null);
      placed = placedOf(screenId);
    }
    if (!placed && state.device !== "all") {
      showAllDevices();
      placed = placedOf(screenId);
    }
    if (!placed) return false;
    focusPlaced(placed);
    onPick?.();
    return true;
  }

  function revealSection(sectionId) {
    tabs.showFor(sectionId);
    const section = state.sections.find((entry) => sectionKey(entry.id) === sectionKey(sectionId));
    if (section) focusSection(section);
    onPick?.();
  }

  function rows() {
    const { project, screens } = state.data;
    const searching = Boolean(query.trim());
    const pages = tabs.pages();
    const visible = searching ? screens.filter((screen) => matchesScreen(screen, query) && filter.passes(screen, picked)) : screens;
    const placedIds = new Set(state.placed.map((entry) => entry.item.screen.id));
    const statusOf = statuses();
    const sections = [];
    for (const { section, groups } of arrange(project.sections, visible)) {
      if (!searching && !tabs.visible(section.id)) continue;
      const items = groups.flatMap((group) => [
        { screen: group.screen, variant: false },
        ...group.variants.map((screen) => ({ screen, variant: true })),
      ]);
      const listed = searching ? items : items.filter((entry) => placedIds.has(entry.screen.id));
      const shown = listed.map((entry) => ({ ...entry, status: statusOf(entry.screen) }));
      if (!shown.length) continue;
      const page = pageOfSection(pages, section.id);
      sections.push({ section, items: shown, page: page.id === tabs.current().id ? null : page });
    }
    return { sections, searching };
  }

  function renderStatusFilter(hidden) {
    if (!statusFilter) return;
    statusFilter.hidden = hidden;
    if (hidden) return;
    const status = filter.status();
    if (picked !== status) picked = "all";
    const found = filter.counts();
    statusFilter.dataset.picked = picked;
    statusFilter.querySelectorAll("[data-status]").forEach((button) => {
      const kind = button.dataset.status;
      const on = kind === status;
      button.classList.toggle("on", on);
      button.setAttribute("aria-checked", String(on));
      button.disabled = !on && ((kind === "live" && !found.anyLive) || (kind === "prop" && !found.anyProp));
      button.title =
        kind === "all"
          ? t("Every screen on this page ({n})", { n: found.all })
          : kind === "live"
            ? t("Screens in production ({n})", { n: found.live })
            : found.prop
              ? t("Screens with an open proposal ({n})", { n: found.prop })
              : t("No screen here has an open proposal");
    });
  }

  function rowTitle(screen, kind) {
    if (kind !== "prop") return screen.route ?? screen.name;
    const proposal = pendingProposal(screen) ?? latestProposal(screen);
    return proposal ? t("In the proposal: {title}", { title: proposal.title }) : screen.route ?? screen.name;
  }

  function render() {
    if (!state.data) return;
    const onBoard = board()?.active();
    const hint = onBoard ? t("Search the board") : t("Search screens");
    if (search.placeholder !== hint) {
      search.placeholder = hint;
      search.setAttribute("aria-label", hint);
    }
    renderStatusFilter(Boolean(onBoard) || state.view !== "canvas");
    if (onBoard) return board().renderLayers(list, query);
    delete list.dataset.boardLayers;
    if (state.view !== "canvas") {
      list.innerHTML = `<p class="sb-empty">${escapeHtml(t("In the flow, screens follow navigation, not sections."))}</p>`;
      return;
    }
    const { sections, searching } = rows();
    const selected = state.selected?.screen.id;
    roomy = sections.reduce((sum, entry) => sum + entry.items.length, 0) <= OPEN_UP_TO;
    if (!sections.length) {
      list.innerHTML = `<p class="sb-empty">${escapeHtml(searching ? t("No screen by that name.") : filter.status() === "prop" ? t("No screen in an open proposal on this page.") : t("No screens on this page."))}</p>`;
      return;
    }
    list.innerHTML = sections
      .map(({ section, items, page }) => {
        const key = sectionKey(section.id);
        const expanded = searching || isOpen(key);
        const head = `<div class="ly-section${expanded ? " open" : ""}"><button class="ly-fold" data-fold="${escapeHtml(key)}" aria-expanded="${expanded}" aria-label="${escapeHtml(t(expanded ? "Collapse {section}" : "Expand {section}", { section: section.name }))}">${CHEVRON}</button><button class="ly-name" data-section="${escapeHtml(key)}">${SECTION_ICON}<span class="sb-name">${escapeHtml(section.name)}</span>${
          page ? `<span class="ly-page">${escapeHtml(page.name)}</span>` : ""
        }<span class="n">${items.length}</span></button></div>`;
        if (!expanded) return head;
        const children = items
          .map(
            ({ screen, variant, status: kind }) =>
              `<button class="ly-screen${variant ? " variant" : ""}${screen.id === selected ? " on" : ""}" data-screen="${escapeHtml(screen.id)}" data-status="${kind}" title="${escapeHtml(rowTitle(screen, kind))}"><i class="ly-dot ${kind}" aria-label="${escapeHtml(t(kind === "prop" ? "In a proposal" : "Production"))}"></i><span class="num ${kind}">${screen.number}</span><span class="sb-name">${escapeHtml(screen.name)}</span></button>`,
          )
          .join("");
        return `${head}<div class="ly-children">${children}</div>`;
      })
      .join("");
    list.querySelectorAll("[data-fold]").forEach((button) =>
      button.addEventListener("click", () => {
        const key = button.dataset.fold;
        toggled.set(key, !isOpen(key));
        render();
      }),
    );
    list.querySelectorAll("[data-section]").forEach((button) =>
      button.addEventListener("click", () => {
        const key = button.dataset.section;
        toggled.set(key, true);
        revealSection(key === "sem-secao" ? null : key);
        render();
      }),
    );
    list.querySelectorAll("[data-section]").forEach((button) =>
      button.parentElement.addEventListener("contextmenu", (event) => tabs.sectionMenu(event, button.dataset.section === "sem-secao" ? null : button.dataset.section)),
    );
    list.querySelectorAll("[data-screen]").forEach((button) => button.addEventListener("click", () => reveal(button.dataset.screen, { preferProposal: filter.status() === "prop" })));
    list.querySelector(".ly-screen.on")?.scrollIntoView({ block: "nearest" });
  }

  statusFilter?.querySelectorAll("[data-status]").forEach((button) =>
    button.addEventListener("click", () => {
      if (button.disabled) return;
      picked = button.dataset.status;
      if (picked === filter.status()) render();
      else filter.set(picked);
    }),
  );

  search.addEventListener("input", () => {
    query = search.value;
    render();
  });
  search.addEventListener("keydown", (event) => {
    if (event.key === "Escape") {
      search.value = "";
      query = "";
      search.blur();
      render();
    }
    if (event.key === "Enter") list.querySelector("[data-screen], [data-board-item]")?.click();
  });

  function expandFor(screenId) {
    const screen = state.data?.screens.find((entry) => entry.id === screenId);
    if (screen) toggled.set(sectionKey(state.data.project.sections.some((section) => section.id === screen.section) ? screen.section : null), true);
  }

  return {
    render,
    reveal,
    revealSection,
    expandFor,
    focusSearch: () => {
      if (search.closest(".collapsed")) document.getElementById("sidebar-toggle")?.click();
      search.focus();
      search.select();
    },
  };
}
