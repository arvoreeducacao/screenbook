import { t } from "./i18n.js";

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const right = $("#rightpanel");
const comments = $("#comments-panel");
const aiHost = $("#ai-host");
const inspector = $("#inspector");
const wide = matchMedia("(min-width: 761px)");
const tool = (name) => $(`#tools [data-tool="${name}"]`);
const aiOpener = () => $("#rail-ai .ai-opener");

let chosen = "design";

function aiOpen() {
  return Boolean(aiHost && !aiHost.hidden);
}

function showing() {
  if (comments && !comments.hidden) return "comments";
  if (document.body.classList.contains("dev-on")) return "dev";
  if (aiOpen()) return "ai";
  return chosen === "ai" ? "design" : chosen;
}

function syncRight() {
  const view = showing();
  const { classList } = document.body;
  const open = !inspector.hidden || view === "comments" || view === "ai";
  right.dataset.view = view;
  classList.toggle("right-open", open);
  classList.toggle("proto-on", view === "proto" && wide.matches && (open || !classList.contains("left-closed")));
  $("#rp-tabs").hidden = view === "comments";
  $("#rp-tabs .rp-tablist").hidden = view === "dev";
  $("#rp-dev-title").hidden = view !== "dev";
  $("#dev-panel").hidden = view !== "dev";
  $("#rp-cmt-head").hidden = view !== "comments";
  $("#proto-panel").hidden = view !== "proto";
  for (const tab of $$("#rp-tabs [data-rp]")) {
    const on = tab.dataset.rp === view;
    tab.classList.toggle("on", on);
    tab.setAttribute("aria-selected", String(on));
  }
  document.dispatchEvent(new CustomEvent("sb-right", { detail: { view } }));
}

function choose(view) {
  if (view === "ai") {
    if (!aiOpen()) aiOpener()?.click();
    chosen = "ai";
    return syncRight();
  }
  if (aiOpen()) aiOpener()?.click();
  chosen = view;
  syncRight();
}

function setupRight() {
  $("#rp-tabs").addEventListener("click", (event) => {
    const tab = event.target.closest("[data-rp]");
    if (tab) choose(tab.dataset.rp);
  });
  $("#rp-cmt-close").addEventListener("click", () => tool("move")?.click());
  document.addEventListener("sb-dev", syncRight);
  wide.addEventListener("change", syncRight);
  new MutationObserver(syncRight).observe(inspector, { attributes: true, attributeFilter: ["hidden"] });
  new MutationObserver((records) => {
    const was = records[0].oldValue?.split(" ").includes("left-closed") ?? false;
    if (was !== document.body.classList.contains("left-closed")) syncRight();
  }).observe(document.body, { attributes: true, attributeFilter: ["class"], attributeOldValue: true });
  if (comments) new MutationObserver(syncRight).observe(comments, { attributes: true, attributeFilter: ["hidden"] });
  if (aiHost) new MutationObserver(() => {
    if (!aiOpen() && chosen === "ai") chosen = "design";
    syncRight();
  }).observe(aiHost, { attributes: true, attributeFilter: ["hidden"] });
  const slot = $("#rail-ai");
  const syncAiTab = () => {
    $("#rp-ai").hidden = !aiOpener();
  };
  new MutationObserver(syncAiTab).observe(slot, { childList: true });
  syncAiTab();
  syncRight();
}

function groupOf(button) {
  return button.closest("#status-filter") ? "status" : "device";
}

function setupFilter() {
  const button = $("#filter-btn");
  const pop = $("#filter-pop");
  const chips = $("#chips");
  const close = () => {
    pop.hidden = true;
    button.setAttribute("aria-expanded", "false");
  };
  button.addEventListener("click", () => {
    const open = pop.hidden;
    pop.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
  });
  document.addEventListener("pointerdown", (event) => {
    if (!pop.hidden && !event.target.closest("#filter-pop, #filter-btn")) close();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !pop.hidden) {
      close();
      button.focus();
    }
  });
  const render = () => {
    const picked = $("#status-filter").dataset.picked;
    const active = $$("#status-filter button, #device-filter button").filter(
      (entry) => entry.classList.contains("on") && entry.dataset.device !== "all" && (!entry.dataset.status || (entry.dataset.status !== "all" && entry.dataset.status === picked)),
    );
    for (const entry of $$("#status-filter button, #device-filter button")) entry.setAttribute("aria-checked", String(entry.classList.contains("on")));
    $("#filter-on").hidden = !active.length;
    chips.hidden = !active.length;
    chips.innerHTML = active
      .map((entry) => {
        const group = groupOf(entry);
        const dot = entry.querySelector(".dot")?.outerHTML ?? "";
        const label = entry.textContent.trim() || entry.getAttribute("aria-label") || "";
        return `<span class="chip">${dot}${label}<button type="button" data-unchip="${group}" aria-label="${t("Remove the filter {name}", { name: label })}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M7 7l10 10M17 7 7 17"/></svg></button></span>`;
      })
      .join("");
  };
  chips.addEventListener("click", (event) => {
    const chip = event.target.closest("[data-unchip]");
    if (!chip) return;
    const group = chip.dataset.unchip === "status" ? "#status-filter" : "#device-filter";
    $(`${group} button[data-${chip.dataset.unchip}="all"]`)?.click();
  });
  const watch = new MutationObserver(render);
  for (const entry of $$("#status-filter button, #device-filter button")) watch.observe(entry, { attributes: true, attributeFilter: ["class"] });
  watch.observe($("#status-filter"), { attributes: true, attributeFilter: ["data-picked"] });
  render();
}

function setupLayerCount() {
  const list = $("#section-list");
  const count = $("#layers-count");
  const render = () => {
    const total = $$(".ly-name .n", list).reduce((sum, entry) => sum + (Number(entry.textContent) || 0), 0);
    count.textContent = total ? String(total) : "";
  };
  new MutationObserver(render).observe(list, { childList: true, subtree: true });
  render();
}

setupRight();
setupFilter();
setupLayerCount();
