import { createInspector } from "./inspect.js";
import { createDev } from "./dev.js";
import { createEditing } from "./edit.js";
import { createHistory } from "./history.js";
import { createPresenter, playVersion } from "./present.js";
import { fetchBlob, fileName, saveBlob } from "./export.js";
import { clientId, startLive } from "./live.js";
import { createBoard } from "./board.js";
import { isBoard } from "./pages.js";
import { closedLabel, closedVersion, isClosed, pinnedVersions } from "./proposal.js";
import { annotationPreview, isAnnotation, splitAnnotations } from "./annotations.js";
import { arrange, columnsPerRow, packBoxes } from "./arrange.js";
import { FLOW, layoutFlow } from "./flow.js";
import { createTabs, goHome } from "./tabs.js";
import { createLayers } from "./layers.js";
import { createComponents, shotStamp } from "./components.js";
import { SHOT_SCALE } from "./shot.js";
import { createProto } from "./proto.js";
import { createCardFrames } from "./card-frames.js";
import { leaveBeta } from "./version.js";
import { createZoom, wheelZoomFactor } from "./zoom.js";
import { createPalette } from "./palette.js";
import { createStickies } from "./stickies.js";
import { startAi } from "./ai.js";
import { lang, t, translateDom } from "./i18n.js";
import { openMenu } from "./menu.js";
import { mayChangeSticky, readHostAccess } from "./host-access.js";
import { IMAGES_PER_COMMENT, IMAGE_TYPES, base64Of, fitImage, imagesFrom } from "./attachments.js";
import { LOCAL_LOGIN, attachMentionPicker, chatHandlesIn, closeMentionPicker, fold, handlesIn, initials, peopleMap, photoHtml, photoOf, replaceHandles, tagsLogin, watchPhotos } from "./mentions.js";

translateDom(document.body);
document.documentElement.lang = lang;

let aiPanel = null;

const CARD_REFERENCE_WIDTH = 320;
const BOXES_TIMEOUT_MS = 10000;
const FRAME_GAP = 120;
const MAX_PER_ROW = 18;
const ROW_GAP = 280;
const VARIANT_GAP = 280;
const MAX_STACK = 4;
const TALL_RATIO = 3;
const PHONE_MAX_WIDTH = 600;
const SECTION_PAD = 280;
const SECTION_GAP = 480;
const ANNO_GAP = 40;
const ANNO_WIDTH = 210;
const ANNO_SPACE = ANNO_GAP + ANNO_WIDTH;
const POLL_MS = 4000;
const SHOT_ZOOM_CAP = 2;
const MIN_SCALE = 0.005;
const SECTION_RATIO = 1.6;
const PAGE_RATIO = 1.3;
const MAX_SCALE = 5;
const WHEEL_GLIDE_MS = 50;
const WHEEL_SETTLED = 0.002;
const BASE = document.querySelector('meta[name="screenbook-base"]')?.content ?? "";
const HANDLE = (new URLSearchParams(location.search).get("handle") ?? "claude").toLowerCase();
const SEEN_MENTIONS_KEY = `screenbook.seen-mentions:${BASE}`;
const SEEN_MENTIONS_KEPT = 500;

const SUN = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
const MOON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>';

const $ = (selector) => document.querySelector(selector);
const phone = () => matchMedia("(max-width: 760px)").matches;
const viewport = $("#viewport");
const world = $("#world");
const edges = $("#edges");
world.appendChild(edges);

const state = {
  data: null,
  signature: "",
  focus: null,
  tool: "move",
  note: null,
  boxes: {},
  sections: [],
  view: "canvas",
  scale: 1,
  tx: 0,
  ty: 0,
  fitted: false,
  manual: false,
  placed: [],
  selected: null,
  overlay: null,
  annotation: null,
  showAnnotations: true,
  archivedOpen: false,
  historyOpen: false,
  device: "all",
  scope: "proposal",
  people: new Map(),
  editingComment: null,
  attachments: { note: [], side: [] },
  commentsPanel: { open: false, tab: "open", filter: "all", query: "" },
};

function storageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {}
}

function escapeHtml(text) {
  return String(text ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function formatAnnotation(text) {
  return escapeHtml(text).replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
}

function mentionChip(handle) {
  const person = state.people.get(handle.toLowerCase());
  if (person) {
    const url = photoOf(person.login, state.people);
    const you = Boolean(signedIn?.login) && person.login.toLowerCase() === signedIn.login.toLowerCase();
    return `<span class="mention ${you ? "you" : "person"}" title="@${escapeHtml(person.login)}">${url ? photoHtml(url) : ""}${escapeHtml(person.name)}</span>`;
  }
  return `<span class="mention${handle.toLowerCase() === HANDLE ? " chat" : ""}">@${handle}</span>`;
}

function withMentions(text) {
  return replaceHandles(escapeHtml(text), mentionChip);
}

function avatarHtml(message) {
  const agent = message.kind === "agent";
  const url = agent ? null : photoOf(message.login, state.people);
  return `<span class="avatar${agent ? " agent" : ""}${url ? " has-photo" : ""}">${url ? photoHtml(url, initials(message.author)) : escapeHtml(initials(message.author))}</span>`;
}

function authorTag(message) {
  if (message.kind === "agent") return ' <span class="tag plain">chat</span>';
  if (message.kind === "guest") return ` <span class="tag plain">${t("via link")}</span>`;
  return "";
}

function timeAgo(iso) {
  const seconds = Math.max(1, Math.round((Date.now() - new Date(iso)) / 1000));
  if (seconds < 60) return t("just now");
  if (seconds < 3600) return t("{n} min ago", { n: Math.round(seconds / 60) });
  if (seconds < 86400) return t("{n}h ago", { n: Math.round(seconds / 3600) });
  return t("{n}d ago", { n: Math.round(seconds / 86400) });
}

function toast(message, action) {
  const element = $("#toast");
  element.textContent = t(message);
  if (action) {
    const button = document.createElement("button");
    button.className = "toast-action";
    button.textContent = action.label;
    button.addEventListener("click", () => {
      element.hidden = true;
      action.run();
    });
    element.appendChild(button);
  }
  element.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (element.hidden = true), action ? 12000 : 3200);
}

async function api(path, options) {
  const response = await fetch(path, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? t("error {status}", { status: response.status }));
  return body;
}

function post(path, body) {
  return api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

function patch(path, body) {
  return api(path, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

let signedIn = null;
let shared = null;
let localMode = false;
const hostAccess = readHostAccess(document);

function cannotEdit() {
  return Boolean(shared) || !hostAccess.edit;
}

function cannotComment() {
  return Boolean(shared) || !hostAccess.comment;
}

function myLogin() {
  return signedIn?.login ?? (localMode ? LOCAL_LOGIN : null);
}

async function loadPeople() {
  if (shared) return;
  try {
    state.people = peopleMap(await api(`${BASE}/api/people`));
    rerenderComments();
  } catch {}
}

function attachPicker(field) {
  if (!shared) attachMentionPicker(field, { people: () => state.people, chats: () => [HANDLE] });
}

function myName() {
  return signedIn?.name ?? storageGet("screenbook.name");
}

function askName() {
  if (signedIn) {
    location.href = "/auth/logout";
    return Promise.resolve(null);
  }
  const dialog = $("#name-dialog");
  const input = $("#name-input");
  input.value = myName() ?? "";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener(
      "close",
      () => {
        const name = input.value.trim();
        if (name) {
          storageSet("screenbook.name", name);
          renderMe();
        }
        resolve(myName());
      },
      { once: true },
    );
  });
}

async function ensureName() {
  return myName() ?? (await askName());
}

function renderMe() {
  const name = myName();
  if (signedIn) {
    $("#me").title = t("Sign out");
    $("#me").innerHTML = `${signedIn.avatar ? `<img class="avatar" src="${escapeHtml(signedIn.avatar)}" alt="">` : `<span class="avatar">${escapeHtml(initials(name))}</span>`}${escapeHtml(name)}`;
    return;
  }
  $("#me").innerHTML = name ? `<span class="avatar">${escapeHtml(initials(name))}</span>${escapeHtml(name)}` : t("Sign in");
}

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $("#theme").innerHTML = theme === "dark" ? SUN : MOON;
  storageSet("screenbook.theme", theme);
}

function versionEntry(screen, version) {
  return screen.versions.find((entry) => entry.v === version);
}

function deviceOf(item) {
  const entry = versionEntry(item.screen, item.version);
  return entry && entry.width <= PHONE_MAX_WIDTH ? "mobile" : "desktop";
}

function showsDevice(item) {
  return state.device === "all" || deviceOf(item) === state.device;
}

function availableDevices() {
  const found = new Set();
  for (const screen of state.data?.screens ?? []) {
    if (!tabs.visible(screen.section)) continue;
    for (const item of itemsFor(screen)) found.add(deviceOf(item));
  }
  return found;
}

function renderDeviceFilter() {
  const found = availableDevices();
  if (state.device !== "all" && !found.has(state.device)) state.device = "all";
  const both = found.size > 1;
  document.querySelectorAll("#device-filter [data-device]").forEach((button) => {
    const device = button.dataset.device;
    const on = device === state.device;
    button.classList.toggle("on", on);
    button.setAttribute("aria-checked", String(on));
    button.disabled = device !== "all" && !both;
    button.title = button.disabled
      ? t(found.has(device) ? "Every screen here is already this size" : device === "mobile" ? "No phone screens here" : "No desktop screens here")
      : t(device === "all" ? "All screens" : device === "mobile" ? "Phone screens only" : "Desktop screens only");
  });
}

function renderScopeLine() {
  const line = $("#scope-line");
  const focused = proposalById(state.focus);
  const all = state.focus === "all";
  const open = openProposals().length;
  line.classList.toggle("on", Boolean(focused || all));
  $("#scope-name").textContent = all ? t("All open proposals") : focused ? focused.title : t("Production screens");
  $("#view-switch").title = focused ? focused.title : t("Switch between the official screens and an open proposal");
  const count = $("#proposals-count");
  count.hidden = Boolean(focused || all) || !open;
  count.textContent = t(open === 1 ? "{n} proposal" : "{n} proposals", { n: open });
  $("#scope-close").hidden = !(focused || all) || Boolean(shared?.proposal);
  const badge = $("#review-badge");
  badge.hidden = !open;
  badge.textContent = String(open);
  renderReviewCheck();
}

const CHECK_MARK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>';

function renderReviewCheck() {
  const box = $("#review-check");
  const proposal = proposalById(state.focus);
  $("#view-menu").hidden = Boolean(proposal);
  box.hidden = !proposal;
  if (!proposal) {
    box.innerHTML = "";
    return;
  }
  const approved = approvalsOf(proposal);
  const screens = liveScreens(proposal).map(screenById).filter(Boolean).sort((a, b) => (a.number ?? 0) - (b.number ?? 0));
  const row = (screen, done) => {
    const change = !done && screen.official && screen.official !== proposal.screens[screen.id];
    return `<button type="button" class="rv-row${done ? " done" : ""}${state.selected?.screen.id === screen.id ? " on" : ""}" data-check="${escapeHtml(screen.id)}"><span class="rv-state${done ? " done" : ""}">${done ? CHECK_MARK : ""}</span><span class="num">${screen.number ?? ""}</span><span class="name">${escapeHtml(screen.name)}</span>${change ? `<span class="rv-tag">${t("Change")}</span>` : ""}</button>`;
  };
  const group = (title, list, done) => (list.length ? `<div class="group-title">${escapeHtml(title)}<span class="count">${list.length}</span></div><div class="rv-rows">${list.map((screen) => row(screen, done)).join("")}</div>` : "");
  box.innerHTML = group(t("Waiting"), screens.filter((screen) => !approved[screen.id]), false) + group(t("Approved screens"), screens.filter((screen) => approved[screen.id]), true);
}

$("#review-check").addEventListener("click", (event) => {
  const id = event.target.closest("[data-check]")?.dataset.check;
  if (!id) return;
  const candidates = state.placed.filter((entry) => entry.item.screen.id === id);
  const placed = candidates.find((entry) => entry.item.kind === "proposal") ?? candidates[0];
  if (!placed) return;
  zoomTo({ left: placed.x - 60, top: placed.y - 110, right: placed.x + (placed.reach ?? placed.width) + 60, bottom: placed.y + placed.height + 60 });
  select(placed.item);
  collapseOnPhone();
});

function setViewMenu() {
  renderSidebar();
}

function screenNumber(id) {
  return screenById(id)?.number ?? (state.data.archived ?? []).find((screen) => screen.id === id)?.number ?? "?";
}

function proposalHistory(proposal) {
  const events = [];
  const push = (kind, at, by, text, screen = null) => {
    if (at) events.push({ kind, at: String(at), by, text, screen, proposal });
  };
  push("opened", proposal.createdAt, proposal.createdBy, t("Proposal opened"));
  for (const screen of state.data.screens) {
    for (const version of screen.versions ?? []) {
      if (version.proposal === proposal.id) push("drawn", version.at, version.by, t("Screen {number} drawn · v{version}", { number: screen.number, version: version.v }), screen.id);
    }
  }
  for (const [id, approval] of Object.entries(approvalsOf(proposal))) push("approved", approval?.at, approval?.by, t("Screen {number} approved", { number: screenNumber(id) }), id);
  for (const screen of state.data.archived ?? []) {
    if (proposal.screens[screen.id]) push("removed", screen.at, screen.by, t("Screen {number} archived", { number: screen.number ?? "?" }));
  }
  for (const entry of state.data.shares ?? []) {
    if (entry.proposal === proposal.id) push("shared", entry.at, entry.by, t("Public link created"));
  }
  if (proposal.archived) push("archived", proposal.archived.at, proposal.archived.by, t("Proposal archived"));
  return events.sort((first, second) => second.at.localeCompare(first.at));
}

const GROUPED = {
  drawn: "{n} screens drawn",
  approved: "{n} screens approved",
  removed: "{n} screens archived",
};
const GROUP_WINDOW = 12 * 3600 * 1000;

function groupHistory(events) {
  const groups = [];
  for (const event of events) {
    const last = groups.at(-1);
    const joins = last && GROUPED[event.kind] && last.kind === event.kind && last.proposal === event.proposal && last.by === event.by && Date.parse(last.first) - Date.parse(event.at) <= GROUP_WINDOW;
    if (joins) {
      last.count += 1;
      last.text = t(GROUPED[event.kind], { n: last.count });
      continue;
    }
    groups.push({ ...event, first: event.at, count: 1 });
  }
  return groups;
}

function historyItems(events, withProposal = false) {
  return events
    .map((event) => {
      const who = [event.by, timeAgo(event.at)].filter(Boolean).join(" · ");
      const head = withProposal ? `<span class="rp-ev-text rp-ev-title">${escapeHtml(event.proposal.title)}</span><span class="rp-ev-where">${escapeHtml(event.text)}</span>` : `<span class="rp-ev-text">${escapeHtml(event.text)}</span>`;
      return `<li><button type="button" class="rp-ev" data-history-proposal="${escapeHtml(event.proposal.id)}" data-history-screen="${escapeHtml(event.screen ?? "")}" title="${escapeHtml(event.proposal.title)}">${head}<span class="rp-ev-meta">${escapeHtml(who)}</span></button></li>`;
    })
    .join("");
}

function proposalShareLinks(proposal) {
  return state.data.shares
    .filter((entry) => entry.proposal === proposal.id)
    .map(
      (entry) =>
        `<div class="sb-share"><span>${t("Public link until {date}", { date: new Date(entry.expiresAt).toLocaleDateString(lang, { day: "2-digit", month: "2-digit" }) })}</span><button class="sb-link" data-copy-share="${escapeHtml(entry.token)}">${t("copy")}</button><button class="sb-link" data-revoke-share="${escapeHtml(entry.token)}">${t("revoke")}</button></div>`,
    )
    .join("");
}

function proposalActions(proposal) {
  if (cannotEdit()) return "";
  if (proposal.status === "archived") return `<button class="btn sm" data-restore-proposal="${escapeHtml(proposal.id)}">${t("Restore")}</button>`;
  if (isClosed(proposal)) return "";
  const pending = pendingScreens(proposal).length;
  const approve = pending > 1 ? `<button class="btn sm primary" data-approve-all="${escapeHtml(proposal.id)}">${t("Approve all {n} screens", { n: pending })}</button>` : "";
  return `${approve}<button class="btn sm" data-share="${escapeHtml(proposal.id)}">${t("Share public link")}</button>${proposalShareLinks(proposal)}<button class="btn sm rp-archive" data-archive="${escapeHtml(proposal.id)}">${t("Archive proposal")}</button>`;
}

function proposalSummary(proposal) {
  const screens = liveScreens(proposal).length;
  const pending = pendingScreens(proposal).length;
  if (isClosed(proposal)) return t("{label} · read-only", { label: closedLabel(proposal) });
  if (pending === screens) return t(screens === 1 ? "{n} screen" : "{n} screens", { n: screens });
  return t("{approved} of {total} approved", { approved: screens - pending, total: screens });
}

function proposalStatus(proposal) {
  const screens = liveScreens(proposal).length;
  const pending = pendingScreens(proposal).length;
  if (isClosed(proposal)) return t("{label} · read-only", { label: closedLabel(proposal) });
  if (pending === screens) return t(screens === 1 ? "{n} screen waiting for review" : "{n} screens waiting for review", { n: screens });
  return t("{approved} of {total} approved", { approved: screens - pending, total: screens });
}

function proposalSection(proposal) {
  const screens = liveScreens(proposal).length;
  const done = screens ? Math.round(((screens - pendingScreens(proposal).length) / screens) * 100) : 0;
  const opened = [proposal.createdBy, proposal.createdAt ? timeAgo(proposal.createdAt) : ""].filter(Boolean).join(" · ");
  const actions = proposalActions(proposal);
  return `<section class="rp-sec rp-proposal"><div class="rp-sec-title"><i class="dot ${proposal.status === "open" ? "prop" : "archived"}" aria-hidden="true"></i>${t("Proposal")}</div><div class="rp-prop-title">${escapeHtml(proposal.title)}</div>${
    opened ? `<div class="rp-prop-meta">${escapeHtml(t("Opened by {who}", { who: opened }))}</div>` : ""
  }<div class="rp-progress" aria-hidden="true"><span style="width:${done}%"></span></div><div class="rp-prop-status">${escapeHtml(proposalStatus(proposal))}</div>${actions ? `<div class="rp-actions">${actions}</div>` : ""}</section>`;
}

function historySection(title, raw, withProposal) {
  const events = withProposal ? raw : groupHistory(raw);
  if (!events.length) return "";
  const limit = 6;
  const shown = state.historyOpen ? events : events.slice(0, limit);
  const more = events.length > limit ? `<button type="button" class="sb-link rp-more" data-history-more>${state.historyOpen ? t("Show less") : t("Show all {n}", { n: events.length })}</button>` : "";
  return `<section class="rp-sec rp-history"><div class="rp-sec-title">${t(title)}</div><ol class="rp-timeline">${historyItems(shown, withProposal)}</ol>${more}</section>`;
}

function recentActivity() {
  return openProposals()
    .map((proposal) => groupHistory(proposalHistory(proposal))[0])
    .filter(Boolean)
    .sort((first, second) => second.at.localeCompare(first.at));
}

function renderPagePanel() {
  const panel = $("#page-panel");
  const page = tabs.current();
  if (!page) return;
  const onBoard = isBoard(page);
  const pageSection = `<section class="rp-sec"><div class="rp-sec-title">${t(onBoard ? "Board" : "Page")}</div><div class="rp-page-name">${escapeHtml(page.name)}</div>${onBoard ? `<p class="rp-hint">${t("Click an item on the board to change it.")}</p>` : ""}</section>`;
  const focused = onBoard ? null : proposalById(state.focus);
  if (focused) panel.innerHTML = proposalSection(focused) + historySection("History", proposalHistory(focused), false);
  else if (onBoard || shared) panel.innerHTML = pageSection;
  else panel.innerHTML = pageSection + historySection("Recent activity in proposals", recentActivity(), true);
  wireProposalActions(panel);
  panel.querySelector("[data-history-more]")?.addEventListener("click", () => {
    state.historyOpen = !state.historyOpen;
    renderPagePanel();
  });
  panel.querySelectorAll("[data-history-proposal]").forEach((button) =>
    button.addEventListener("click", () => {
      const { historyProposal, historyScreen } = button.dataset;
      if (state.focus !== historyProposal && state.focus !== "all") focusOn(historyProposal);
      if (historyScreen && !layers.reveal(historyScreen)) toast(t("This screen is not on the canvas anymore."));
    }),
  );
}

function wireProposalActions(root) {
  root.querySelectorAll("[data-share]").forEach((button) => button.addEventListener("click", () => shareProposal(button.dataset.share)));
  root.querySelectorAll("[data-copy-share]").forEach((button) => button.addEventListener("click", () => copyShare(button.dataset.copyShare)));
  root.querySelectorAll("[data-revoke-share]").forEach((button) => button.addEventListener("click", () => revokeShare(button.dataset.revokeShare)));
  root.querySelectorAll("[data-archive]").forEach((button) => button.addEventListener("click", () => archiveProposal(button.dataset.archive)));
  root.querySelectorAll("[data-restore-proposal]").forEach((button) => button.addEventListener("click", () => restoreProposal(button.dataset.restoreProposal)));
  root.querySelectorAll("[data-approve-all]").forEach((button) => {
    button.addEventListener("click", () => approveAll(openProposals().find((proposal) => proposal.id === button.dataset.approveAll)));
  });
}

function renderScopeFilter() {
  renderScopeLine();
  const filter = $("#scope-filter");
  filter.hidden = !state.focus || state.view !== "canvas" || isBoard(tabs.current());
  if (filter.hidden) return;
  const all = state.focus === "all";
  filter.querySelectorAll("[data-scope]").forEach((button) => {
    const on = button.dataset.scope === state.scope;
    button.classList.toggle("on", on);
    button.setAttribute("aria-checked", String(on));
    button.title = button.dataset.scope === "proposal"
      ? t(all ? "Only the screens of the open proposals" : "Only the screens of this proposal")
      : t(all ? "The open proposals among the official screens" : "This proposal among the official screens");
  });
}

function setScope(scope) {
  if (scope === state.scope) return;
  state.scope = scope;
  focusOn(state.focus);
}

function setDevice(device) {
  if (device === state.device) return;
  state.device = device;
  render();
  fit();
}

function currentStatus() {
  if (!state.focus) return "live";
  return state.scope === "proposal" ? "prop" : "all";
}

function proposalsToFilter() {
  const chosen = proposalById(state.focus ?? state.lastFocus);
  return chosen ? [chosen] : openProposals();
}

function setStatus(status) {
  if (status === currentStatus()) return;
  if (state.focus) state.lastFocus = state.focus;
  if (status === "live") return focusOn(null);
  state.scope = status === "prop" ? "proposal" : "all";
  focusOn(state.focus ?? proposalById(state.lastFocus)?.id ?? "all");
  if (status === "all") fit();
}

function shownBySection() {
  const shown = new Map();
  const known = new Set(state.data.project.sections.map((section) => section.id));
  for (const screen of state.data.screens) {
    const items = itemsFor(screen);
    if (!items.length) continue;
    const key = known.has(screen.section) ? screen.section : null;
    const entry = shown.get(key) ?? { total: 0, changed: 0 };
    entry.total += items.length;
    entry.changed += items.filter((item) => item.kind === "proposal").length;
    shown.set(key, entry);
  }
  return shown;
}

function showEverything(filled) {
  const { focus, scope } = state;
  state.scope = "all";
  for (const candidate of [focus, "all"]) {
    if (!candidate) continue;
    state.focus = candidate;
    if (!filled()) continue;
    if (candidate !== focus) state.historyOpen = false;
    return;
  }
  state.focus = focus;
  state.scope = scope;
}

function leaveEmptyPage() {
  const next = tabs.firstShown();
  if (next) tabs.go(next.id, { fit: false });
}

function statusCounts() {
  const proposed = new Map();
  for (const proposal of proposalsToFilter()) {
    for (const [id, version] of Object.entries(proposal.screens)) {
      if (!proposed.has(id)) proposed.set(id, []);
      proposed.get(id).push(version);
    }
  }
  const counts = { all: 0, live: 0, prop: 0, anyLive: false, anyProp: false };
  for (const screen of state.data.screens) {
    const live = Boolean(screen.official) && showsDevice({ screen, version: screen.official });
    const prop = (proposed.get(screen.id) ?? []).some((version) => version !== screen.official && showsDevice({ screen, version }));
    counts.anyLive ||= live;
    counts.anyProp ||= prop;
    if (!tabs.visible(screen.section)) continue;
    if (live) counts.live += 1;
    if (prop) counts.prop += 1;
    if (live || prop) counts.all += 1;
  }
  return counts;
}

function passesFilter(screen, status) {
  const versions = [];
  if (status !== "prop" && screen.official) versions.push(screen.official);
  if (status !== "live") {
    for (const proposal of openProposals()) {
      const version = proposal.screens[screen.id];
      if (version !== undefined && version !== screen.official) versions.push(version);
    }
  }
  if (!versions.length && status === "all" && screen.versions.length) versions.push(screen.versions.at(-1).v);
  return versions.some((version) => showsDevice({ screen, version }));
}

function screenById(id) {
  return state.data.screens.find((screen) => screen.id === id);
}

function openProposals() {
  return state.data.proposals.filter((proposal) => proposal.status === "open");
}

function proposalById(id) {
  return state.data.proposals.find((proposal) => proposal.id === id) ?? null;
}

function frozen(item) {
  return item.kind === "proposal" && isClosed(item.proposal);
}

function placedOfProposal(proposal) {
  return state.placed.filter((entry) => proposal.screens[entry.item.screen.id] === entry.item.version);
}

function proposalOfVersion(screenId, version) {
  return state.data.proposals.find((proposal) => proposal.screens[screenId] === version);
}

function previousVersion(screen, version) {
  return screen.versions.filter((entry) => entry.v < version).at(-1)?.v ?? null;
}

function replacedOf(screen) {
  const replaced = screen.replaces ? screenById(screen.replaces) : null;
  return replaced?.official ? replaced : null;
}

function compareBase(screen, version) {
  if (screen.official && screen.official !== version) return { version: screen.official, official: true };
  const replaced = screen.official ? null : replacedOf(screen);
  if (replaced) return { version: replaced.official, official: true, screen: replaced };
  const previous = previousVersion(screen, version);
  return previous ? { version: previous, official: false } : null;
}

function compareLabel(base) {
  if (base.screen) return t("Compare with screen {number}", { number: base.screen.number });
  return base.official ? t("Compare with official") : t("See previous version · v{version}", { version: base.version });
}

function lineageLabel(item) {
  if (item.kind !== "proposal") return null;
  if (item.screen.official) return t("Changes the official one");
  const replaced = replacedOf(item.screen);
  return replaced ? t("Replaces screen {number}", { number: replaced.number }) : null;
}

async function openCompare(item) {
  await openOverlay(item.screen.id, item.version);
  state.overlay.compare = true;
  renderOverlay();
}

function focusedProposals() {
  if (state.focus === "all") return openProposals();
  const proposal = proposalById(state.focus);
  return proposal ? [proposal] : [];
}

function onlyProposals() {
  return Boolean(state.focus) && state.scope === "proposal";
}

function itemsFor(screen) {
  const pinned = state.focus ? focusedProposals().filter((proposal) => proposal.screens[screen.id]) : [];
  const items = [];
  if (screen.official && (!onlyProposals() || (state.focus !== "all" && pinned.some((proposal) => proposal.screens[screen.id] === screen.official)))) {
    items.push({ screen, version: screen.official, kind: "official" });
  }
  for (const proposal of pinned) {
    const version = proposal.screens[screen.id];
    if (version !== screen.official) items.push({ screen, version, kind: "proposal", proposal });
  }
  return items;
}

const loadedShots = new Map();
const SHOT_RETRIES = [1000, 3000, 8000, 20000];
const latestShotOfScreen = new Map();
let screensPainted = null;

function reusableShot(key) {
  const shot = loadedShots.get(key);
  if (!shot || shot.tagName !== "IMG") return null;
  return shot.isConnected ? shot.cloneNode() : shot;
}

function attachShot(item, entry, box) {
  const stamp = shotStamp(state, item.screen, item.version);
  const key = `${item.screen.id}/v${item.version}${stamp ? `@${stamp}` : ""}`;
  const ready = reusableShot(key);
  if (ready) {
    box.prepend(ready);
    return;
  }
  const shownBefore = latestShotOfScreen.get(item.screen.id);
  const changed = shownBefore ? shownBefore !== key : screensPainted !== null && !screensPainted.has(item.screen.id);
  box.classList.add(changed ? "dreaming" : "loading");
  const previous = changed ? reusableShot(shownBefore) : null;
  if (previous) {
    previous.classList.add("ghost");
    box.prepend(previous);
  }
  const reveal = (shot) => {
    loadedShots.set(key, shot);
    latestShotOfScreen.set(item.screen.id, key);
    box.classList.remove("loading");
    if (!box.classList.contains("dreaming")) return;
    box.classList.remove("dreaming");
    box.classList.add("revealed");
    previous?.remove();
    previous?.classList.remove("ghost");
    shot.addEventListener("animationend", () => box.classList.remove("revealed"), { once: true });
  };
  const image = new Image();
  image.alt = item.screen.name;
  image.loading = "lazy";
  image.className = "shot-img";
  image.draggable = false;
  image.addEventListener("load", () => reveal(image), { once: true });
  const source = `${BASE}/api/screens/${item.screen.id}/v${item.version}.thumb.webp${stamp ? `?p=${stamp}` : ""}`;
  let tries = 0;
  image.addEventListener("error", () => {
    if (tries >= SHOT_RETRIES.length || !image.isConnected) return;
    setTimeout(() => {
      if (image.isConnected) image.src = `${source}${stamp ? "&" : "?"}retry=${tries}`;
    }, SHOT_RETRIES[tries++]);
  });
  image.dataset.full = `${BASE}/api/screens/${item.screen.id}/v${item.version}.png${stamp ? `?p=${stamp}` : ""}`;
  image.dataset.width = String(entry.width * SHOT_SCALE);
  image.addEventListener("load", scheduleSharpen, { once: true });
  image.src = source;
  box.prepend(image);
}

let sharpenTimer = 0;

function scheduleSharpen() {
  clearTimeout(sharpenTimer);
  sharpenTimer = setTimeout(() => {
    sharpenVisible();
    cardFrames.sharpen();
  }, 180);
}

function sharpenVisible() {
  const density = window.devicePixelRatio || 1;
  const view = viewport.getBoundingClientRect();
  world.querySelectorAll(".frame:not(.off) img.shot-img[data-full]:not([data-sharp])").forEach((image) => {
    if (!image.naturalWidth || image.naturalWidth >= Number(image.dataset.width)) return;
    const box = image.getBoundingClientRect();
    if (image.naturalWidth >= box.width * density * 0.95) return;
    if (box.right < view.left || box.left > view.right || box.bottom < view.top || box.top > view.bottom) return;
    image.dataset.sharp = "1";
    const full = new Image();
    full.addEventListener("load", () => {
      if (image.isConnected) image.src = full.src;
    }, { once: true });
    full.addEventListener("error", () => delete image.dataset.sharp, { once: true });
    full.src = image.dataset.full;
  });
}

function frameSize(item) {
  const entry = versionEntry(item.screen, item.version);
  return { width: entry.width, height: entry.height };
}

function isTall(item) {
  const { width, height } = frameSize(item);
  return height > width * TALL_RATIO;
}

function cardUnit(width) {
  return Math.max(1, width / CARD_REFERENCE_WIDTH);
}

function widestUnit(items) {
  return cardUnit(Math.max(...items.map((item) => frameSize(item).width)));
}

function annotationSpace(item, annotated) {
  return annotated.has(item) ? ANNO_SPACE * cardUnit(frameSize(item).width) : 0;
}

const CAPTION_HEIGHT = 26;

function frameElement(item, x, y) {
  const entry = versionEntry(item.screen, item.version);
  const { width, height } = frameSize(item);
  const element = document.createElement("div");
  element.className = `frame ${item.kind}`;
  element.style.left = `${x}px`;
  element.style.top = `${y}px`;
  element.style.width = `${width}px`;
  element.style.height = `${height + CAPTION_HEIGHT}px`;
  element.style.setProperty("--card-w", `${width}px`);
  element.style.setProperty("--unit", String(cardUnit(width)));
  const label = item.screen.name;
  const hint = item.kind === "official"
    ? t("Screen {number} · official · v{version}", { number: item.screen.number, version: item.version })
    : t("Screen {number} · {title}{closed} · v{version}", { number: item.screen.number, title: item.proposal.title, closed: frozen(item) ? ` · ${closedLabel(item.proposal).toLowerCase()}` : "", version: item.version });
  const base = compareBase(item.screen, item.version);
  const waiting = item.kind === "official" && item.version === item.screen.official ? state.data.outdated?.[item.screen.id] : null;
  const flag = waiting?.length ? `<span class="cp-flag" title="${escapeHtml(t("A component of this screen has a newer version: {names}", { names: waiting.map((row) => `${row.part} v${row.latest}`).join(", ") }))}">◆ ${escapeHtml(t("component changed"))}</span>` : "";
  const lineage = lineageLabel(item);
  const caption = `<i class="dot ${item.kind === "official" ? "live" : "prop"}"></i><span class="num">${item.screen.number}</span><span class="cap-text" title="${escapeHtml(hint)}">${escapeHtml(label)}</span>${flag}`;
  const compare = lineage
    ? `<button type="button" class="lineage" title="${escapeHtml(compareLabel(base))}">${escapeHtml(lineage)}</button>`
    : base ? `<button type="button" class="prev-btn">${escapeHtml(compareLabel(base))}</button>` : "";
  element.innerHTML = `<div class="cap">${caption}</div><div class="shot"><div class="box" style="width:${width}px;height:${height}px"></div><div class="pins"></div><div class="annos"></div>${compare}</div>`;
  const box = element.querySelector(".box");
  for (const button of element.querySelectorAll(".prev-btn, .lineage")) {
    button.addEventListener("pointerdown", (event) => event.stopPropagation());
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      openCompare(item);
    });
  }
  attachShot(item, entry, box);
  element.addEventListener("click", (event) => {
    event.stopPropagation();
    if (moved) return;
    if (state.tool === "comment") return startDraft(item, box, event);
    if (phone()) return openOverlay(item.screen.id, item.version);
    select(item);
    if (dev.on && box.contains(event.target)) dev.pick(item, pointIn(box, event));
  });
  box.addEventListener("mousemove", (event) => hoverPiece(item, box, event));
  box.addEventListener("mouseleave", () => hoverPiece(item, box, null));
  element.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    event.stopPropagation();
    openFrameMenu(item, event);
  });
  element.addEventListener("dblclick", (event) => {
    event.stopPropagation();
    openOverlay(item.screen.id, item.version);
  });
  return { element, width, height };
}

function layoutSection(columns, annotated) {
  const measured = columns.map((rows) => {
    const size = { width: 0, height: 0 };
    const spots = [];
    const depth = Math.ceil(rows.length / Math.ceil(rows.length / MAX_STACK));
    let from = 0;
    for (let start = 0; start < rows.length; start += depth) {
      let top = 0;
      let width = 0;
      rows.slice(start, start + depth).forEach((row, step) => {
        if (step) top += VARIANT_GAP;
        let left = from;
        let tallest = 0;
        for (const item of row) {
          const extra = annotationSpace(item, annotated);
          const frame = frameSize(item);
          spots.push({ item, extra, left, top });
          width = Math.max(width, left + frame.width + extra - from);
          tallest = Math.max(tallest, frame.height + CAPTION_HEIGHT);
          left += frame.width + extra + FRAME_GAP;
        }
        top += tallest;
      });
      size.width = from + width;
      size.height = Math.max(size.height, top);
      from = size.width + FRAME_GAP;
    }
    return { spots, size };
  });
  const perRow = columnsPerRow(measured.map((column) => column.size), { max: MAX_PER_ROW, gap: FRAME_GAP, rowGap: ROW_GAP, ratio: SECTION_RATIO });
  const spots = [];
  let x = SECTION_PAD;
  let y = SECTION_PAD;
  let rowHeight = 0;
  let right = 0;
  measured.forEach((column, index) => {
    if (index && index % perRow === 0) {
      y += rowHeight + ROW_GAP;
      rowHeight = 0;
      x = SECTION_PAD;
    }
    for (const spot of column.spots) spots.push({ ...spot, left: x + spot.left, top: y + spot.top });
    rowHeight = Math.max(rowHeight, column.size.height);
    right = Math.max(right, x + column.size.width);
    x += column.size.width + FRAME_GAP;
  });
  return { spots, width: right + SECTION_PAD, height: y + rowHeight + SECTION_PAD };
}

function sectionBlocks() {
  const { project, screens } = state.data;
  const blocks = [];
  for (const { section, groups } of arrange(project.sections, screens)) {
    if (!tabs.visible(section.id)) continue;
    const columns = groups
      .map((group) => [group.screen, ...group.variants].map((screen) => itemsFor(screen).filter(showsDevice)).filter((row) => row.length))
      .filter((rows) => rows.length)
      .map((rows) => (rows.flat().some(isTall) ? [rows.flat()] : rows));
    const items = columns.flat(2);
    if (!items.length) continue;
    const annotated = annotatedItems(items);
    blocks.push({ section, items, ...layoutSection(columns, annotated) });
  }
  return blocks;
}

function renderCanvas() {
  world.querySelectorAll(".frame, .section").forEach((node) => node.remove());
  edges.innerHTML = "";
  state.placed = [];
  state.sections = [];
  const blocks = sectionBlocks();
  const spread = Math.sqrt(blocks.reduce((sum, block) => sum + block.width * block.height, 0));
  const origins = packBoxes(blocks, { gap: Math.max(SECTION_GAP, spread * 0.06), ratio: PAGE_RATIO });
  blocks.forEach(({ section, items, spots, width, height }, index) => {
    const origin = origins[index];
    const official = new Set(items.filter((item) => item.kind === "official").map((item) => item.screen.id)).size;
    const proposed = items.filter((item) => item.kind === "proposal").length;
    const frame = document.createElement("div");
    frame.className = "section";
    if (section.id) frame.dataset.section = section.id;
    frame.style.left = `${origin.x}px`;
    frame.style.top = `${origin.y}px`;
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
    frame.style.setProperty("--w", `${width}px`);
    frame.style.setProperty("--unit", String(widestUnit(items)));
    frame.innerHTML = `<div class="section-head"><span class="section-name">${escapeHtml(section.name)}</span><span class="section-meta">${official ? `<i class="dot live"></i>${official}` : ""}${
      proposed ? `<i class="dot prop"></i>${proposed}` : ""
    }</span></div>`;
    const counted = [official && t(official === 1 ? "{n} official screen" : "{n} official screens", { n: official }), proposed && t("{n} in proposals", { n: proposed })].filter(Boolean);
    frame.querySelector(".section-head").title = [section.name, ...counted].join(" · ");
    world.appendChild(frame);
    for (const spot of spots) {
      const x = origin.x + spot.left;
      const y = origin.y + spot.top;
      const placed = frameElement(spot.item, x, y);
      if (spot.extra) placed.element.dataset.annos = "";
      world.appendChild(placed.element);
      state.placed.push({ item: spot.item, element: placed.element, x, y: y + CAPTION_HEIGHT, width: placed.width, height: placed.height, reach: placed.width + spot.extra });
    }
    state.sections.push({ id: section.id, name: section.name, count: items.length, box: { left: origin.x, top: origin.y, right: origin.x + width, bottom: origin.y + height } });
  });
}

function flowItem(screen) {
  const focused = focusedProposals().map((proposal) => proposal.screens[screen.id]).find(Boolean);
  const version = focused ?? (state.focus === "all" ? screen.versions.at(-1).v : screen.official ?? screen.versions.at(-1).v);
  if (version === screen.official) return { screen, version, kind: "official" };
  return { screen, version, kind: "proposal", proposal: proposalOfVersion(screen.id, version) ?? { title: t("draft"), status: "open" } };
}

function flowTitle(ids, items) {
  const owners = new Map();
  for (const id of ids) {
    const proposal = proposalOfVersion(id, items.get(id).version) ?? items.get(id).proposal;
    if (proposal?.id) owners.set(proposal.id, proposal);
  }
  if (owners.size === 1) return [...owners.values()][0].title;
  const sections = new Map(state.data.project.sections.map((section) => [section.id, section.name]));
  return sections.get(items.get(ids[0]).screen.section) ?? t("No section");
}

function shortLabel(text, limit = 30) {
  return text.length > limit ? `${text.slice(0, limit - 1).trimEnd()}…` : text;
}

function focusFlow(id) {
  edges.classList.toggle("focusing", Boolean(id));
  for (const node of edges.querySelectorAll("[data-from]")) node.classList.toggle("on", Boolean(id) && (node.dataset.from === id || node.dataset.to === id));
}

function renderFlow() {
  world.querySelectorAll(".frame, .section").forEach((node) => node.remove());
  edges.innerHTML = "";
  edges.classList.remove("focusing");
  state.placed = [];
  state.sections = [];
  const items = new Map();
  for (const screen of state.data.screens) {
    if (!screen.versions.length || !tabs.visible(screen.section)) continue;
    const item = flowItem(screen);
    if (showsDevice(item)) items.set(screen.id, item);
  }
  const order = arrange(state.data.project.sections, [...items.values()].map((item) => item.screen)).flatMap(({ groups }) => groups.flatMap((group) => [group.screen, ...group.variants]));
  const annotated = annotatedItems([...items.values()]);
  const spread = Math.max(0, ...[...annotated].map((item) => annotationSpace(item, annotated)));
  const { groups, positions, edges: links } = layoutFlow({
    nodes: order.map((screen) => ({ id: screen.id, variantOf: screen.variantOf, ...frameSize(items.get(screen.id)) })),
    flows: state.data.flows,
    size: { columnGap: FLOW.columnGap + spread, looseGap: FLOW.looseGap + spread },
  });
  for (const group of groups) {
    const frame = document.createElement("div");
    frame.className = `section flow-group${group.loose ? " loose" : ""}`;
    frame.style.left = `${group.box.left}px`;
    frame.style.top = `${group.box.top}px`;
    frame.style.width = `${group.box.width}px`;
    frame.style.height = `${group.box.height}px`;
    frame.style.setProperty("--w", `${group.box.width}px`);
    frame.style.setProperty("--unit", String(widestUnit(group.ids.map((id) => items.get(id)))));
    const title = group.loose ? t("Not linked to any screen") : flowTitle(group.ids, items);
    frame.innerHTML = `<div class="flow-head"><span class="section-name">${escapeHtml(shortLabel(title, 72))}</span><span class="section-meta">${escapeHtml(t(group.screens === 1 ? "{n} screen" : "{n} screens", { n: group.screens }))}</span></div>`;
    frame.querySelector(".flow-head").title = title;
    world.appendChild(frame);
  }
  world.appendChild(edges);
  for (const [id, spot] of positions) {
    const item = items.get(id);
    const { element, width, height } = frameElement(item, spot.x, spot.y);
    if (annotated.has(item)) element.dataset.annos = "";
    element.addEventListener("mouseenter", () => focusFlow(id));
    element.addEventListener("mouseleave", () => focusFlow(state.selected?.screen.id));
    element.addEventListener("click", () => focusFlow(id));
    world.appendChild(element);
    state.placed.push({ item, element, x: spot.x, y: spot.y + 26, width, height, reach: width + annotationSpace(item, annotated) });
  }
  const ns = "http://www.w3.org/2000/svg";
  edges.innerHTML = `<defs><marker id="flow-arrow" class="flow-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z"/></marker><marker id="flow-arrow-on" class="flow-arrow on" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 10 5 L 0 10 z"/></marker></defs>`;
  for (const link of links) {
    const path = document.createElementNS(ns, "path");
    path.setAttribute("class", `link-path${link.back ? " back" : ""}`);
    path.setAttribute("d", link.path);
    path.dataset.from = link.from;
    path.dataset.to = link.to;
    edges.appendChild(path);
    const label = link.label ?? link.el;
    if (!label) continue;
    const text = document.createElementNS(ns, "text");
    text.setAttribute("class", `flow-label${link.back ? " back" : ""}`);
    text.setAttribute("x", link.labelAt.x);
    text.setAttribute("y", link.labelAt.y);
    text.setAttribute("text-anchor", link.labelAt.anchor);
    text.dataset.from = link.from;
    text.dataset.to = link.to;
    text.textContent = shortLabel(label);
    const hint = document.createElementNS(ns, "title");
    hint.textContent = `${label} → ${items.get(link.to).screen.name}`;
    text.appendChild(hint);
    edges.appendChild(text);
  }
  if (state.selected) focusFlow(state.selected.screen.id);
}

function render() {
  cardFrames.park();
  const { project, screens, proposals } = state.data;
  $("#project-name").textContent = project.name;
  document.title = `${project.name} · Screenbook`;
  renderWaiting();
  renderAnnotationToggle();
  renderDeviceFilter();
  renderScopeFilter();
  $("#empty").hidden = screens.length > 0;
  tabs.render();
  const onBoard = isBoard(tabs.current());
  if (onBoard) {
    world.querySelectorAll(".frame, .section").forEach((node) => node.remove());
    edges.innerHTML = "";
    state.placed = [];
    state.sections = [];
    board.enter(tabs.current().id);
    board.render();
  } else {
    board.leave();
    if (state.view === "flow") renderFlow();
    else renderCanvas();
  }
  $("#empty").hidden = onBoard || screens.length > 0;
  $("#page-empty").hidden = onBoard || !screens.length || state.placed.length > 0;
  proto.refresh(world);
  syncFlowCount();
  screensPainted = new Set(screens.map((screen) => screen.id));
  stickies.render();
  renderSidebar();
  renderPagePanel();
  if (state.selected) {
    const still = state.placed.find((entry) => entry.item.screen.id === state.selected.screen.id && entry.item.version === state.selected.version);
    if (still) select(still.item);
    else deselect();
  }
  renderPins();
  zoom.update();
  if (!state.fitted && state.placed.length) {
    state.fitted = true;
    fit();
  }
  hiddenFrames.clear();
  hideFarFrames();
  cardFrames.adopt();
  live?.rerender();
}

const PIN_COLORS = { waiting: "var(--agent)", human: "var(--human)" };

function noteThreads() {
  return threadsOf(splitAnnotations(withPending(state.data.notes)).comments).filter((thread) => !thread.root.resolved);
}

function targetOf(root, items) {
  const candidates = items.filter((item) => item.screen.id === root.screen);
  return candidates.find((item) => item.version === root.version) ?? candidates.find((item) => item.kind === "official") ?? candidates[0];
}

let placedIndex = { placed: null, count: 0, byScreen: new Map() };

function placedOfScreen(id) {
  if (placedIndex.placed !== state.placed || placedIndex.count !== state.placed.length) placedIndex = { placed: state.placed, count: state.placed.length, byScreen: groupBy(state.placed, (entry) => entry.item.screen.id) };
  return placedIndex.byScreen.get(id) ?? [];
}

function placedFor(root) {
  const entries = placedOfScreen(root.screen);
  const item = targetOf(root, entries.map((entry) => entry.item));
  return item ? entries.find((entry) => entry.item === item) : undefined;
}

function groupBy(list, keyOf) {
  const groups = new Map();
  for (const entry of list) {
    const key = keyOf(entry);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(entry);
  }
  return groups;
}

let annotationCache = { notes: null, threads: [] };

function annotationThreads(notes = state.data?.notes ?? []) {
  if (annotationCache.notes === notes) return annotationCache.threads;
  const { annotations } = splitAnnotations(notes);
  const replies = groupBy(annotations, (entry) => entry.replyTo);
  const threads = annotations.filter(isAnnotation).map((root) => ({ root, replies: replies.get(root.id) ?? [] }));
  annotationCache = { notes, threads };
  return threads;
}

function annotatedItems(items) {
  if (!state.showAnnotations) return new Set();
  const byScreen = groupBy(items, (item) => item.screen.id);
  return new Set(annotationThreads().map((thread) => targetOf(thread.root, byScreen.get(thread.root.screen) ?? [])).filter(Boolean));
}

function renderAnnotationToggle() {
  const button = $("#annotations-toggle");
  const count = annotationThreads().length;
  button.hidden = !count;
  button.setAttribute("aria-pressed", String(state.showAnnotations));
  button.title = state.showAnnotations ? t("Hide the AI notes") : t("Show the AI notes");
  button.querySelector("b").textContent = String(count);
}

function setAnnotationsShown(shown) {
  state.showAnnotations = shown;
  state.annotation = null;
  storageSet("screenbook.annotations", shown ? "shown" : "hidden");
  render();
  if (!state.manual) fit();
}

function annotationAnchor(root, placed) {
  const piece = piecesOfRoot(root)[0] ?? null;
  const key = `${placed.item.screen.id}/v${placed.item.version}`;
  if (piece && !(key in state.boxes)) loadBoxes(placed.item.screen.id, placed.item.version);
  const box = piece && state.boxes[key]?.[piece];
  if (box) return { x: Math.min(1, box.left + box.width) * placed.width, y: Math.min(1, box.top + box.height / 2) * placed.height, piece, found: true };
  return { x: placed.width, y: root.point ? root.point.y * placed.height : 18, piece, found: false };
}

function lightPiece(placed, piece, on) {
  const layer = placed.element.querySelector(".pins");
  layer.querySelectorAll(".piece-hl.anno-hover").forEach((mark) => mark.remove());
  if (on && piece) highlight(layer, placed.item, [piece], "anno anno-hover");
}

function annotationCard(thread, placed, anchor) {
  const { root, replies } = thread;
  const open = state.annotation === root.id;
  const card = document.createElement("div");
  card.className = `anno${open ? " open" : ""}`;
  card.dataset.anno = root.id;
  if (open) {
    card.innerHTML = `<div class="anno-head"><span class="anno-chip">${escapeHtml(root.category || t("AI note"))}</span>${
      anchor.piece ? `<span class="anno-piece">${escapeHtml(prettyPiece(anchor.piece))}</span>` : ""
    }<span class="grow"></span><button type="button" class="anno-close" aria-label="${t("Close note")}">×</button></div>
      <div class="anno-text">${formatAnnotation(root.text)}</div>${
        replies.length
          ? `<div class="anno-replies">${replies.map((reply) => `<div><b>${escapeHtml(reply.author)}</b> ${withMentions(reply.text)}</div>`).join("")}</div>`
          : ""
      }<div class="anno-foot">${escapeHtml(root.author)} · ${timeAgo(root.at)}${root.version ? ` · v${root.version}` : ""}</div>`;
  } else {
    card.innerHTML = `<button type="button" class="anno-pill" aria-expanded="false" title="${escapeHtml(root.text)}"><i class="anno-mark" aria-hidden="true">✦</i><span>${escapeHtml(annotationPreview(root.text))}</span></button>`;
  }
  card.addEventListener("pointerdown", (event) => event.stopPropagation());
  card.addEventListener("dblclick", (event) => event.stopPropagation());
  card.addEventListener("click", (event) => {
    event.stopPropagation();
    if (open && !event.target.closest(".anno-close")) return;
    state.annotation = open ? null : root.id;
    renderAnnotations();
  });
  card.addEventListener("mouseenter", () => {
    lightPiece(placed, anchor.piece, true);
    placed.element.querySelector(`.anno-line[data-anno="${CSS.escape(root.id)}"]`)?.classList.add("hot");
  });
  card.addEventListener("mouseleave", () => {
    lightPiece(placed, anchor.piece, false);
    placed.element.querySelector(`.anno-line[data-anno="${CSS.escape(root.id)}"]`)?.classList.remove("hot");
  });
  return card;
}

function annotationScale(placed) {
  return Math.min(cardUnit(placed.width), Math.max(1, 1 / state.scale));
}

function annotationLayer(placed) {
  placed.annos ??= placed.element.querySelector(".annos");
  return placed.annos;
}

function layoutAnnotations(groups) {
  const drafts = groups.map(([placed, threads]) => {
    const layer = annotationLayer(placed);
    const size = annotationScale(placed);
    const column = placed.width + ANNO_GAP * size;
    layer.style.setProperty("--anno-scale", String(size));
    layer.dataset.scale = String(size);
    const rows = threads
      .map((thread) => ({ thread, anchor: annotationAnchor(thread.root, placed) }))
      .sort((first, second) => first.anchor.y - second.anchor.y)
      .map((row) => ({ ...row, card: annotationCard(row.thread, placed, row.anchor) }));
    for (const { card } of rows) card.style.left = `${column}px`;
    layer.append(...rows.map((row) => row.card));
    return { placed, layer, size, column, rows };
  });
  for (const draft of drafts) for (const row of draft.rows) row.height = row.card.offsetHeight;
  for (const draft of drafts) placeAnnotations(draft);
}

function placeAnnotations({ placed, layer, size, column, rows }) {
  const ns = "http://www.w3.org/2000/svg";
  const lines = document.createElementNS(ns, "svg");
  lines.setAttribute("class", "anno-lines");
  layer.prepend(lines);
  let floor = 0;
  for (const { thread, anchor, card, height } of rows) {
    const top = Math.max(floor, anchor.y - 13 * size);
    card.style.top = `${top}px`;
    floor = top + (height + 8) * size;
    const group = document.createElementNS(ns, "g");
    group.setAttribute("class", "anno-line");
    group.dataset.anno = thread.root.id;
    const path = document.createElementNS(ns, "path");
    path.setAttribute("d", `M ${anchor.x} ${anchor.y} L ${column} ${top + 13 * size}`);
    const dot = document.createElementNS(ns, "circle");
    dot.setAttribute("cx", anchor.x);
    dot.setAttribute("cy", anchor.y);
    dot.setAttribute("r", 3 * size);
    group.append(path, dot);
    lines.appendChild(group);
    if (state.annotation === thread.root.id) {
      placed.element.classList.add("anno-open");
      group.classList.add("hot");
      if (anchor.piece) highlight(placed.element.querySelector(".pins"), placed.item, [anchor.piece], "anno");
    }
  }
}

let settleTimer = 0;
let settleScale = 0;

function scheduleSettle() {
  const zoomed = settleScale !== state.scale;
  settleScale = state.scale;
  if (settleTimer && !zoomed) return;
  clearTimeout(settleTimer);
  settleTimer = setTimeout(settle, zoomed ? 180 : 120);
}

function settle() {
  settleTimer = 0;
  hideFarFrames();
  fillAnnotations();
  askForPinBoxes();
}

const hiddenFrames = new Set();

let hiddenAt = 0;

function cullFrames(size) {
  showNearFrames(size);
  if (performance.now() - hiddenAt > 150) hideFarFrames(size);
}

function hideFarFrames(size) {
  hiddenAt = performance.now();
  const far = areaAround(1.5, size);
  for (const placed of state.placed) {
    if (hiddenFrames.has(placed) || inArea(placed, far)) continue;
    hiddenFrames.add(placed);
    placed.element.classList.add("off");
  }
}

function showNearFrames(size) {
  if (!hiddenFrames.size) return;
  const near = areaAround(0.75, size);
  for (const placed of hiddenFrames) {
    if (placed.element.isConnected && !inArea(placed, near)) continue;
    hiddenFrames.delete(placed);
    placed.element.classList.remove("off");
  }
}

function viewSize() {
  return { width: viewport.clientWidth, height: viewport.clientHeight };
}

function areaAround(margin, size = viewSize()) {
  const width = size.width / state.scale;
  const height = size.height / state.scale;
  const left = -state.tx / state.scale;
  const top = -state.ty / state.scale;
  return { left: left - width * margin, right: left + width * (1 + margin), top: top - height * margin, bottom: top + height * (1 + margin) };
}

function inArea(placed, area) {
  return placed.x < area.right && placed.x + (placed.reach ?? placed.width) > area.left && placed.y < area.bottom && placed.y + placed.height > area.top;
}

let annotationGroups = new Map();

function clearAnnotations(placed) {
  const layer = annotationLayer(placed);
  layer.innerHTML = "";
  delete layer.dataset.scale;
  placed.element.classList.remove("anno-open");
  placed.element.querySelectorAll(".pins .piece-hl.anno").forEach((mark) => mark.remove());
}

function renderAnnotations() {
  for (const placed of annotationGroups.keys()) if (annotationLayer(placed).dataset.scale) clearAnnotations(placed);
  annotationGroups = new Map();
  if (!state.data || !state.showAnnotations) return;
  for (const thread of annotationThreads()) {
    const placed = placedFor(thread.root);
    if (!placed) continue;
    if (!annotationGroups.has(placed)) annotationGroups.set(placed, []);
    annotationGroups.get(placed).push(thread);
  }
  if (state.annotation && ![...annotationGroups.values()].flat().some((thread) => thread.root.id === state.annotation)) state.annotation = null;
  fillAnnotations();
}

function fillAnnotations() {
  if (!annotationGroups.size) return;
  const tiny = viewport.classList.contains("tiny");
  const near = areaAround(0.5);
  const far = areaAround(1.5);
  const missing = [];
  for (const [placed, threads] of annotationGroups) {
    const shown = Number(annotationLayer(placed).dataset.scale) || 0;
    const current = shown && Math.abs(annotationScale(placed) / shown - 1) <= 0.02;
    if (tiny || !inArea(placed, shown ? far : near)) {
      if (shown) clearAnnotations(placed);
      continue;
    }
    if (current) continue;
    if (shown) clearAnnotations(placed);
    missing.push([placed, threads]);
  }
  if (missing.length) layoutAnnotations(missing);
}

function prettyPiece(name) {
  const text = String(name).replace(/[-_]+/g, " ").trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function piecesOfRoot(root) {
  return root.els ?? (root.el ? [root.el] : []);
}

function pointFor(root, version) {
  const boxes = state.boxes[`${root.screen}/v${version}`];
  const first = piecesOfRoot(root)[0];
  if (first && !boxes) {
    if (!root.point) loadBoxes(root.screen, version);
    return root.point ?? null;
  }
  const box = first && boxes?.[first];
  if (box && !(root.point && coversScreen(box))) return { x: Math.min(0.97, box.left + box.width), y: Math.min(0.97, box.top) };
  return root.point ?? { x: 1, y: 0 };
}

function coversScreen(box) {
  return box.width >= 0.98 && box.height >= 0.98;
}

function pieceAt(item, point) {
  const boxes = state.boxes[`${item.screen.id}/v${item.version}`];
  if (!boxes) return null;
  let best = null;
  for (const [name, box] of Object.entries(boxes)) {
    const inside = point.x >= box.left && point.x <= box.left + box.width && point.y >= box.top && point.y <= box.top + box.height;
    if (inside && (!best || box.width * box.height < best.area)) best = { name, area: box.width * box.height };
  }
  return best?.name ?? null;
}

function highlight(layer, item, names, kind) {
  const boxes = state.boxes[`${item.screen.id}/v${item.version}`];
  if (!boxes) return;
  names.forEach((name, index) => {
    const box = boxes[name];
    if (!box) return;
    const mark = document.createElement("div");
    mark.className = `piece-hl ${kind}`;
    mark.style.left = `${box.left * 100}%`;
    mark.style.top = `${box.top * 100}%`;
    mark.style.width = `${box.width * 100}%`;
    mark.style.height = `${box.height * 100}%`;
    mark.innerHTML = `<span>${names.length > 1 ? `${index + 1} · ` : ""}${escapeHtml(prettyPiece(name))}</span>`;
    layer.appendChild(mark);
  });
}

function pointIn(box, event) {
  const rect = box.getBoundingClientRect();
  return { x: (event.clientX - rect.left) / rect.width, y: (event.clientY - rect.top) / rect.height };
}

function hoverPiece(item, box, event) {
  if (dev.on && state.tool === "move") {
    const still = event && state.tool === "move" && !handHeld() && !dragging;
    return dev.hover(item, still ? pointIn(box, event) : null);
  }
  const layer = box.parentElement.querySelector(".pins");
  layer.querySelectorAll(".piece-hl.hover").forEach((mark) => mark.remove());
  if (state.tool !== "comment" || !event || handHeld()) return;
  const key = `${item.screen.id}/v${item.version}`;
  if (!(key in state.boxes)) return loadBoxes(item.screen.id, item.version);
  const name = pieceAt(item, pointIn(box, event));
  const draft = state.note?.draft;
  const taken = draft && draft.item.screen.id === item.screen.id && draft.item.version === item.version ? draft.els : [];
  if (name && !taken.includes(name)) highlight(layer, item, [name], "hover");
}

async function loadBoxes(screen, version) {
  const key = `${screen}/v${version}`;
  if (key in state.boxes) return;
  state.boxes[key] = undefined;
  const answer = await askProbe(screen, version, { type: "boxes" }, BOXES_TIMEOUT_MS);
  if (!answer) {
    delete state.boxes[key];
    return;
  }
  state.boxes[key] = answer.boxes ?? {};
  arrivedBoxes.add(key);
  arrivedTimer ||= setTimeout(showArrivedBoxes, 100);
}

const arrivedBoxes = new Set();
let arrivedTimer = 0;

function showArrivedBoxes() {
  arrivedTimer = 0;
  const arrived = (placed) => arrivedBoxes.has(`${placed.item.screen.id}/v${placed.item.version}`);
  const groups = [...annotationGroups].filter(([placed]) => arrived(placed) && annotationLayer(placed).dataset.scale);
  const pins = pinned.some(({ placed }) => arrived(placed)) || state.note;
  arrivedBoxes.clear();
  if (pins) return renderPins();
  for (const [placed] of groups) clearAnnotations(placed);
  if (groups.length) layoutAnnotations(groups);
}

let pinned = [];

function askForPinBoxes() {
  if (!pinned.length || viewport.classList.contains("tiny")) return;
  const near = areaAround(0.5);
  for (const { placed, root } of pinned) {
    if (piecesOfRoot(root).length && inArea(placed, near)) loadBoxes(placed.item.screen.id, placed.item.version);
  }
}

function renderPins() {
  world.querySelectorAll(".pins").forEach((layer) => layer.firstChild && (layer.innerHTML = ""));
  pinned = [];
  if (!state.data) return;
  for (const thread of noteThreads()) {
    const placed = placedFor(thread.root);
    if (!placed) continue;
    pinned.push({ placed, root: thread.root });
    const point = pointFor(thread.root, placed.item.version);
    if (!point) continue;
    const pin = document.createElement("button");
    const photo = photoOf(thread.root.login, state.people);
    pin.className = `pin${photo ? " has-photo" : ""}${state.note?.root === thread.root.id ? " open" : ""}`;
    pin.dataset.root = thread.root.id;
    pin.style.left = `${point.x * 100}%`;
    pin.style.top = `${point.y * 100}%`;
    pin.style.setProperty("--c", thread.waiting ? PIN_COLORS.waiting : PIN_COLORS.human);
    pin.title = `${thread.root.author}: ${thread.root.text || imagesLabel(thread.root)}`;
    pin.setAttribute("aria-label", t("Comment by {author}", { author: thread.root.author }));
    pin.innerHTML = `<span>${photo ? photoHtml(photo, initials(thread.root.author)) : escapeHtml(initials(thread.root.author))}</span>${thread.messages.length > 1 ? `<em>${thread.messages.length}</em>` : ""}`;
    pin.addEventListener("pointerdown", (event) => event.stopPropagation());
    pin.addEventListener("click", (event) => {
      event.stopPropagation();
      openThread(thread.root.id);
    });
    placed.element.querySelector(".pins").appendChild(pin);
  }
  const openRoot = state.note?.root && noteThreads().find((thread) => thread.root.id === state.note.root)?.root;
  if (openRoot) {
    const placed = placedFor(openRoot);
    if (placed) highlight(placed.element.querySelector(".pins"), placed.item, piecesOfRoot(openRoot), "picked");
  }
  const draft = state.note?.draft;
  if (draft) {
    const placed = state.placed.find((entry) => entry.item.screen.id === draft.item.screen.id && entry.item.version === draft.item.version);
    if (placed) highlight(placed.element.querySelector(".pins"), placed.item, draft.els, "picked");
    if (placed) {
      const pin = document.createElement("span");
      const photo = photoOf(signedIn?.login, state.people);
      pin.className = `pin draft${photo ? " has-photo" : ""}`;
      pin.style.left = `${draft.point.x * 100}%`;
      pin.style.top = `${draft.point.y * 100}%`;
      pin.style.setProperty("--c", "var(--prop)");
      pin.innerHTML = `<span>${photo ? photoHtml(photo, initials(myName() || "?")) : escapeHtml(initials(myName() || "?"))}</span>`;
      placed.element.querySelector(".pins").appendChild(pin);
    }
  }
  renderAnnotations();
  askForPinBoxes();
  placeNote();
  renderCommentsPanel();
}

function setTool(wanted) {
  const tool = (wanted === "comment" || wanted === "sticky") && cannotComment() ? "move" : wanted === "edit" && cannotEdit() ? "move" : wanted;
  state.tool = tool;
  document.querySelectorAll("#tools [data-tool]").forEach((button) => button.classList.toggle("on", button.dataset.tool === tool));
  viewport.classList.toggle("commenting", tool === "comment");
  viewport.classList.toggle("editing", tool === "edit");
  viewport.classList.toggle("noting", tool === "sticky");
  if (tool === "comment") deselect();
  if (tool !== "move") dev.hover(null, null);
  state.commentsPanel.open = tool === "comment";
  renderCommentsPanel();
  cardFrames.update();
}

const SEARCH_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="6.5"/><path d="m16 16 4.5 4.5"/></svg>';
const IMAGE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><circle cx="9" cy="10" r="1.75"/><path d="m20.5 16-4.5-4.5-8.5 8"/></svg>';
const BUBBLE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5a8.5 8.5 0 1 1-4.2 15.9L3.5 20.5l1.1-4.3A8.5 8.5 0 0 1 12 3.5z"/></svg>';

function pageThreads() {
  return threadsOf(splitAnnotations(withPending(state.data?.notes ?? [])).comments).filter((thread) => placedFor(thread.root));
}

function lastActivity(thread) {
  return thread.messages.flatMap((message) => [message.at, message.edited]).filter(Boolean).map(String).reduce((latest, at) => (at > latest ? at : latest), "");
}

function threadMatches(thread, query) {
  const wanted = fold(query.trim());
  if (!wanted) return true;
  return thread.messages.some((message) => {
    const tagged = handlesIn(message.text).map((handle) => state.people.get(handle)?.name ?? "");
    return [message.text, message.author, ...tagged].some((text) => fold(text).includes(wanted));
  });
}

function mentionsMe(thread) {
  return Boolean(signedIn?.login) && thread.messages.some((message) => tagsLogin(message.text, signedIn.login));
}

function hasMentions(thread) {
  return thread.messages.some((message) => handlesIn(message.text).length > 0);
}

function commentItemHtml(thread) {
  const { root, messages } = thread;
  const screen = screenById(root.screen);
  const where = [screen?.number, screen?.name ?? root.screen, prettyPiece(root.el ?? t("whole screen"))].filter((part) => part !== undefined && part !== "").join(" · ");
  const replies = messages.length - 1;
  const done = root.resolved ? `<span class="cmp-done">${escapeHtml(t("✓ Resolved by {name} · {time}", { name: root.resolved.by ?? t("someone"), time: timeAgo(root.resolved.at) }))}</span>` : "";
  const replied = messages.at(-1).kind === "agent" ? `<span class="tag agent">${t("✦ chat replied")}</span>` : "";
  const count = replies ? `<span>${t(replies === 1 ? "1 reply" : "{n} replies", { n: replies })}</span>` : "";
  const foot = done || replied || count ? `<span class="cmp-foot">${done}${replied}${count}</span>` : "";
  return `<button type="button" class="cmp-item${state.note?.root === root.id ? " on" : ""}${root.resolved ? " done" : ""}" data-root="${escapeHtml(root.id)}">${avatarHtml(root)}<span class="cmp-body"><span class="cmp-top"><b>${escapeHtml(root.author)}</b><span class="cmp-t">${messageTime(root)}</span>${
    root.edited ? `<span class="cmp-t">${t("· edited")}</span>` : ""
  }</span><span class="cmp-where">${escapeHtml(where)}</span><span class="cmp-text">${root.text ? withMentions(root.text) : escapeHtml(imagesLabel(root))}</span>${foot}</span></button>`;
}

function buildCommentsPanel(panel) {
  panel.innerHTML = `<div class="cmp-head"><b>${t("Comments")}</b><span class="muted">${t("on this page")}</span><span class="grow"></span><button type="button" class="icon-btn" data-cmp="close" title="${t("Close")}" aria-label="${t("Close")}">✕</button></div>
    <div class="cmp-tools">
      <label class="ly-search">${SEARCH_ICON}<input id="cmp-search" type="search" autocomplete="off" placeholder="${t("Search the comments")}" aria-label="${t("Search the comments")}"></label>
      <div class="seg cmp-seg" role="tablist"><button type="button" role="tab" data-cmp-tab="open"></button><button type="button" role="tab" data-cmp-tab="resolved"></button></div>
      <div class="cmp-chips"><button type="button" class="cmp-chip" data-cmp-filter="all">${t("All")}</button><button type="button" class="cmp-chip" data-cmp-filter="you"></button><button type="button" class="cmp-chip" data-cmp-filter="mentions">${t("With mentions")}</button></div>
    </div>
    <div class="cmp-list" id="cmp-list"></div>`;
  const view = state.commentsPanel;
  panel.querySelector('[data-cmp="close"]').addEventListener("click", () => {
    view.open = false;
    renderCommentsPanel();
  });
  panel.querySelector("#cmp-search").addEventListener("input", (event) => {
    view.query = event.target.value;
    renderCommentsPanel();
  });
  panel.querySelectorAll("[data-cmp-tab]").forEach((button) =>
    button.addEventListener("click", () => {
      view.tab = button.dataset.cmpTab;
      renderCommentsPanel();
    }),
  );
  panel.querySelectorAll("[data-cmp-filter]").forEach((button) =>
    button.addEventListener("click", () => {
      view.filter = button.dataset.cmpFilter;
      renderCommentsPanel();
    }),
  );
  panel.querySelector("#cmp-list").addEventListener("click", (event) => {
    const item = event.target.closest("[data-root]");
    if (item) openFromCommentsPanel(item.dataset.root);
  });
}

function renderCommentsPanel() {
  const panel = $("#comments-panel");
  const view = state.commentsPanel;
  panel.hidden = !view.open || !state.data;
  if (panel.hidden) return;
  if (!panel.firstElementChild) buildCommentsPanel(panel);
  if (view.filter === "you" && !signedIn) view.filter = "all";
  const onPage = pageThreads();
  const found = onPage.filter((thread) => threadMatches(thread, view.query));
  const open = found.filter((thread) => !thread.root.resolved);
  const resolved = found.filter((thread) => thread.root.resolved);
  const tabbed = view.tab === "resolved" ? resolved : open;
  const mine = tabbed.filter(mentionsMe);
  const shown = (view.filter === "you" ? mine : view.filter === "mentions" ? tabbed.filter(hasMentions) : tabbed).sort((a, b) => lastActivity(b).localeCompare(lastActivity(a)));
  const labels = { open: t("Open {n}", { n: `<span class="n">${open.length}</span>` }), resolved: t("Resolved {n}", { n: `<span class="n">${resolved.length}</span>` }) };
  panel.querySelectorAll("[data-cmp-tab]").forEach((button) => {
    const on = button.dataset.cmpTab === view.tab;
    button.innerHTML = labels[button.dataset.cmpTab];
    button.classList.toggle("on", on);
    button.setAttribute("aria-selected", String(on));
  });
  const you = panel.querySelector('[data-cmp-filter="you"]');
  you.hidden = !signedIn;
  you.innerHTML = `${t("Mention you")}${mine.length ? ` <b>${mine.length}</b>` : ""}`;
  panel.querySelectorAll("[data-cmp-filter]").forEach((button) => {
    const on = button.dataset.cmpFilter === view.filter;
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", String(on));
  });
  const list = panel.querySelector("#cmp-list");
  if (!onPage.length) {
    list.innerHTML = `<div class="cmp-empty"><span class="cmp-empty-icon">${BUBBLE_ICON}</span><b>${t("No comments on this page")}</b><span class="muted">${t("With the comment tool on, click a piece of a screen. Type @ to tag someone.")}</span></div>`;
    return;
  }
  list.innerHTML = shown.length ? shown.map(commentItemHtml).join("") : `<p class="muted cmp-none">${t("Nothing here with these filters.")}</p>`;
}

async function openFromCommentsPanel(rootId) {
  const thread = pageThreads().find((entry) => entry.root.id === rootId);
  if (!thread) return;
  const placed = placedFor(thread.root);
  if (phone()) {
    state.commentsPanel.open = false;
    renderCommentsPanel();
  }
  if (thread.root.resolved) {
    await openOverlay(thread.root.screen, placed?.item.version ?? thread.root.version);
    if (!state.overlay) return;
    state.overlay.showResolved = true;
    setPanel("talk");
    renderSide();
    $(`#ov-side .thread[data-root="${CSS.escape(rootId)}"]`)?.scrollIntoView({ block: "nearest" });
    return;
  }
  if (placed) zoomTo({ left: placed.x - 60, top: placed.y - 110, right: placed.x + (placed.reach ?? placed.width) + 60, bottom: placed.y + placed.height + 60 });
  openThread(rootId);
}

function startDraft(item, box, event) {
  const point = pointIn(box, event);
  const piece = pieceAt(item, point);
  const current = state.note?.draft;
  const sameFrame = current && current.item.screen.id === item.screen.id && current.item.version === item.version;
  if (event.shiftKey && sameFrame && piece) {
    const text = $("#note-text")?.value ?? "";
    current.els = current.els.includes(piece) ? current.els.filter((name) => name !== piece) : [...current.els, piece];
    renderPins();
    renderNote(text);
    return;
  }
  dropAttachments("note");
  state.note = { draft: { item, point, els: piece ? [piece] : [] } };
  renderPins();
  renderNote();
  loadBoxes(item.screen.id, item.version);
}

function seenMentions() {
  try {
    return new Set(JSON.parse(storageGet(SEEN_MENTIONS_KEY) ?? "[]"));
  } catch {
    return new Set();
  }
}

function rootOfComment(id) {
  return state.data?.notes?.find((note) => note.id === id)?.replyTo ?? id;
}

function unseenMentions() {
  const seen = seenMentions();
  const me = myName();
  return (state.data?.waiting ?? []).filter((mention) => !seen.has(mention.comment) && mention.author !== me);
}

function renderWaiting() {
  const unseen = unseenMentions();
  const element = $("#waiting");
  element.hidden = !unseen.length;
  element.textContent = t(unseen.length === 1 ? "{n} mention waiting for a chat" : "{n} mentions waiting for a chat", { n: unseen.length });
}

function markMentionsSeen(rootIds) {
  const roots = new Set(rootIds);
  const seen = seenMentions();
  const fresh = (state.data?.waiting ?? []).filter((mention) => !seen.has(mention.comment) && roots.has(rootOfComment(mention.comment)));
  if (!fresh.length) return;
  storageSet(SEEN_MENTIONS_KEY, JSON.stringify([...seen, ...fresh.map((mention) => mention.comment)].slice(-SEEN_MENTIONS_KEPT)));
  renderWaiting();
}

async function openMention(mention) {
  const rootId = rootOfComment(mention.comment);
  const root = state.data.notes.find((note) => note.id === rootId);
  const screen = screenById(mention.screen);
  if (!root || !screen) return markMentionsSeen([rootId]);
  if (state.overlay) closeOverlay();
  tabs.showFor(screen.section ?? null);
  const placed = placedFor(root);
  if (placed) {
    zoomTo({ left: placed.x - 60, top: placed.y - 110, right: placed.x + (placed.reach ?? placed.width) + 60, bottom: placed.y + placed.height + 60 });
    openThread(rootId);
    return;
  }
  await openOverlay(screen.id, root.version ?? mention.version);
  if (!state.overlay) return;
  setPanel("talk");
  renderSide();
  $(`#ov-side .thread[data-root="${CSS.escape(rootId)}"]`)?.scrollIntoView({ block: "nearest" });
}

function openThread(rootId) {
  if (state.note?.root !== rootId) dropAttachments("note");
  state.note = { root: rootId };
  markMentionsSeen([rootId]);
  renderPins();
  renderNote();
}

function closeNote() {
  if (!state.note) return;
  closeMentionPicker();
  dropAttachments("note");
  state.note = null;
  if (state.editingComment?.where === "note") state.editingComment = null;
  $("#note").hidden = true;
  renderPins();
}

function noteAnchor() {
  if (!state.note) return null;
  if (state.note.root) return world.querySelector(`.pin[data-root="${CSS.escape(state.note.root)}"]`);
  return world.querySelector(".pin.draft");
}

function placeNote() {
  const note = $("#note");
  if (!state.note || note.hidden) return;
  const anchor = noteAnchor();
  if (!anchor) return;
  const rect = anchor.getBoundingClientRect();
  const width = note.offsetWidth;
  const height = note.offsetHeight;
  const right = window.innerWidth - panelInset() - 12;
  const start = document.body.classList.contains("left-closed") ? 12 : sidebarInset() + 12;
  const ceiling = viewport.getBoundingClientRect().top + ($("#topbar").offsetHeight || 0) + 12;
  let left = rect.right + 10;
  if (left + width > right) left = rect.left - width - 10;
  left = Math.max(start, Math.min(left, right - width));
  const top = Math.max(ceiling, Math.min(rect.top - 8, window.innerHeight - height - 12));
  note.style.left = `${left}px`;
  note.style.top = `${top}px`;
}

const CLOSE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="m6 6 12 12M18 6 6 18"/></svg>';
const MORE_ICON = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg>';
const RESOLVE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="m8 12.3 2.8 2.7 5.2-5.6"/></svg>';
const MENTION_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="3.8"/><path d="M15.8 8.2v5.1a2.6 2.6 0 0 0 5.2 0V12a9 9 0 1 0-3.6 7.2"/></svg>';
const SEND_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6"/></svg>';

function noteCloseHtml() {
  return `<button type="button" class="icon-btn" data-action="close" title="${t("Close")} (Esc)" aria-label="${t("Close")}">${CLOSE_ICON}</button>`;
}

function noteToolsHtml(label, extra = "") {
  const mention = shared ? "" : `<button type="button" class="icon-btn" data-action="mention" title="${t("Tag someone")}" aria-label="${t("Tag someone")}">${MENTION_ICON}</button>`;
  return `<div class="note-tools">${mention}${attachButtonHtml("note")}${extra}<button class="note-send" title="${label} (Enter)" aria-label="${label}">${SEND_ICON}</button></div>`;
}

function myAvatarHtml() {
  const name = myName();
  if (!name) return "";
  const photo = photoOf(signedIn?.login, state.people);
  return `<span class="avatar${photo ? " has-photo" : ""}">${photo ? photoHtml(photo, initials(name)) : escapeHtml(initials(name))}</span>`;
}

function syncNoteForm() {
  const text = $("#note-text");
  if (!text) return;
  $("#note-form").classList.toggle("filled", Boolean(text.value.trim() || state.attachments.note.length));
  placeNote();
}

function renderNote(keepText = "") {
  const note = $("#note");
  closeMentionPicker();
  if (!state.note) {
    note.hidden = true;
    return;
  }
  const editCaret = caretIn(note);
  if (state.note.draft) {
    const { els } = state.note.draft;
    const chips = els.length
      ? els.map((name, index) => `<span class="tag prop">${els.length > 1 ? `${index + 1} · ` : ""}${escapeHtml(prettyPiece(name))}</span>`).join("")
      : `<span class="tag plain">${t("point on screen")}</span>`;
    note.innerHTML = `<div class="note-head"><div class="note-about" title="${t("⇧ click adds another")}"><span class="muted">${t("On")}</span>${chips}</div>${noteCloseHtml()}</div>
      <form class="note-form draft" id="note-form"><div class="note-field">
        <textarea id="note-text" rows="3" placeholder="${shared ? t("Write a comment") : t("Write a comment. @ tags a person or @{handle} asks the chat", { handle: HANDLE })}"></textarea>
        ${attachSlotHtml("note")}
        ${noteToolsHtml(t("Comment"), shared ? "" : `<span class="note-actions"><button type="button" class="btn sm" data-action="ask">${t("✦ Ask @{handle}", { handle: HANDLE })}</button></span>`)}
      </div></form>`;
  } else {
    const thread = noteThreads().find((entry) => entry.root.id === state.note.root);
    if (!thread) return closeNote();
    const screen = screenById(thread.root.screen);
    const title = `${screen?.number ?? ""} · ${screen?.name ?? thread.root.screen}`;
    note.innerHTML = `<div class="note-head"><b title="${escapeHtml(title)}">${t("Comment thread")}</b><button type="button" class="icon-btn" data-action="more" title="${t("More actions")}" aria-label="${t("More actions")}">${MORE_ICON}</button>${
      shared || thread.root.pending ? "" : `<button type="button" class="icon-btn" data-action="resolve" title="${t("Resolve thread")}" aria-label="${t("Resolve thread")}">${RESOLVE_ICON}</button>`
    }${noteCloseHtml()}</div>
      <div class="note-msgs">${thread.messages.map((message) => messageHtml(message, "note")).join("")}${
        thread.waiting ? `<div class="waiting-line"><i class="dot" style="background:var(--agent)"></i>${t("waiting for a chat to reply")}</div>` : ""
      }</div>
      <form class="note-form reply-form" id="note-form">${myAvatarHtml()}<div class="note-field"><textarea id="note-text" rows="1" placeholder="${t("Reply")}"></textarea>${attachSlotHtml("note")}${noteToolsHtml(t("Reply"))}</div></form>`;
    note.querySelector('[data-action="more"]').addEventListener("click", (event) => {
      event.stopPropagation();
      openMenu({
        menu: $("#frame-menu"),
        close: closeFrameMenu,
        event,
        title,
        entries: [
          {
            label: t("Open screen at full size"),
            run: () => {
              const placed = placedFor(thread.root);
              closeNote();
              openOverlay(thread.root.screen, placed?.item.version ?? thread.root.version);
            },
          },
        ],
      });
    });
    note.querySelector('[data-action="resolve"]')?.addEventListener("click", () => resolveThread(thread.root.id));
  }
  note.hidden = false;
  const text = $("#note-text");
  if (keepText) text.value = keepText;
  note.querySelector('[data-action="close"]').addEventListener("click", closeNote);
  note.querySelector('[data-action="mention"]')?.addEventListener("click", () => {
    const caret = text.selectionStart ?? text.value.length;
    const before = text.value.slice(0, caret);
    const mark = /(^|\s)$/.test(before) ? "@" : " @";
    text.focus();
    text.setRangeText(mark, caret, text.selectionEnd ?? caret, "end");
    text.dispatchEvent(new Event("input", { bubbles: true }));
  });
  text.addEventListener("input", syncNoteForm);
  attachPicker(text);
  bindAttachments($("#note-form"), "note", text);
  const editing = bindMessages(note, "note", editCaret);
  note.querySelector('[data-action="ask"]')?.addEventListener("click", () => {
    if (!new RegExp(`@${HANDLE}\\b`, "i").test(text.value)) text.value = `@${HANDLE} ${text.value}`.trimEnd() + " ";
    text.focus();
    syncNoteForm();
  });
  text.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      $("#note-form").requestSubmit();
    }
    if (event.key === "Escape") {
      event.stopPropagation();
      closeNote();
    }
  });
  $("#note-form").addEventListener("submit", submitNote);
  syncNoteForm();
  placeNote();
  if (!editing) text.focus();
}

async function submitNote(event) {
  event.preventDefault();
  const text = $("#note-text").value.trim();
  const images = [...state.attachments.note];
  if ((!text && !images.length) || !state.note) return;
  if (state.note.draft) {
    const { item, point, els } = state.note.draft;
    const el = els.length ? els[0] : askProbe(item.screen.id, item.version, { type: "probe", ...point }, 800).then((probed) => probed?.el ?? null);
    const sent = await sendComment({ screen: item.screen.id, el, els: els.length ? els : null, point, version: item.version, text, images });
    if (!sent) return;
    state.attachments.note = [];
    state.note = { root: sent.id };
    if (chatHandlesIn(text, state.people).length) toast(t("Sent to @{handle}. It reaches whichever chat is listening.", { handle: HANDLE }));
  } else {
    const root = noteThreads().find((entry) => entry.root.id === state.note.root)?.root;
    if (!root) return;
    const sent = await sendComment({ screen: root.screen, el: root.el, els: root.els, point: root.point, version: root.version, text, replyTo: root.id, images });
    if (!sent) return;
    state.attachments.note = [];
  }
  renderPins();
  renderNote();
}

const probes = new Map();
const openingProbes = new Map();
const probeQueue = [];
const PROBE_SLOTS = 2;
const PROBE_IDLE_MS = 1500;
let probesOpen = 0;

function openProbe(screen, version) {
  const key = `${screen}/v${version}`;
  const entry = versionEntry(screenById(screen), version);
  const frame = document.createElement("iframe");
  frame.className = "probe";
  frame.tabIndex = -1;
  frame.setAttribute("aria-hidden", "true");
  frame.style.width = `${entry?.width ?? 1280}px`;
  frame.style.height = `${entry?.height ?? 800}px`;
  const probe = { key, frame, waiters: new Map(), asking: 0, idle: 0 };
  probe.ready = new Promise((resolve) => (probe.markReady = resolve));
  frame.src = frameUrl(screen, version);
  document.body.appendChild(frame);
  probes.set(key, probe);
  probesOpen++;
  return probe;
}

function probeFrame(screen, version, urgent = false) {
  const key = `${screen}/v${version}`;
  const known = probes.get(key);
  if (known) {
    clearTimeout(known.idle);
    return Promise.resolve(known);
  }
  if (!openingProbes.has(key)) {
    const opening = {};
    opening.ready = new Promise((resolve) => {
      opening.start = () => {
        openingProbes.delete(key);
        resolve(openProbe(screen, version));
      };
    });
    openingProbes.set(key, opening);
    if (probesOpen < PROBE_SLOTS) opening.start();
    else if (!urgent) probeQueue.push(opening.start);
  }
  const opening = openingProbes.get(key);
  if (opening && urgent) {
    const queued = probeQueue.indexOf(opening.start);
    if (queued >= 0) probeQueue.splice(queued, 1);
    opening.start();
  }
  return opening?.ready ?? Promise.resolve(probes.get(key));
}

function closeProbeLater(probe) {
  clearTimeout(probe.idle);
  probe.idle = setTimeout(() => {
    if (probe.asking) return;
    probe.frame.remove();
    probes.delete(probe.key);
    probesOpen--;
    probeQueue.shift()?.();
  }, probeQueue.length && !probe.urgent ? 0 : PROBE_IDLE_MS);
}

function askProbe(screen, version, message, timeout = 2500, urgent = false) {
  return cardFrames.ask(screen, version, message, timeout) ?? askMeasurer(screen, version, message, timeout, urgent);
}

async function askMeasurer(screen, version, message, timeout, urgent) {
  const probe = await probeFrame(screen, version, urgent);
  probe.urgent ||= urgent;
  const id = Math.random().toString(36).slice(2);
  probe.asking++;
  const asked = probe.ready.then(
    () =>
      new Promise((resolve) => {
        probe.waiters.set(id, resolve);
        probe.frame.contentWindow?.postMessage({ ...message, id }, "*");
      }),
  );
  const answer = await Promise.race([asked, new Promise((resolve) => setTimeout(() => resolve(null), timeout))]);
  probe.waiters.delete(id);
  probe.asking--;
  closeProbeLater(probe);
  return answer;
}

window.addEventListener("message", (event) => {
  for (const probe of probes.values()) {
    if (probe.frame.contentWindow !== event.source) continue;
    const data = event.data ?? {};
    if (data.type === "ready") probe.markReady();
    if (data.id && probe.waiters.has(data.id)) {
      probe.waiters.get(data.id)(data);
      probe.waiters.delete(data.id);
    }
  }
});

function openFrameMenu(item, event) {
  closeNote();
  const menu = $("#frame-menu");
  const base = compareBase(item.screen, item.version);
  const entries = [
    ["open", t("Open at full size")],
    ["play", t("Present from here")],
    ["comment", t("Comment on this screen")],
    ...(base ? [["compare", compareLabel(base)]] : []),
    ["history", t("Version history")],
    null,
    ["link", t("Copy screen link")],
  ];
  menu.innerHTML = `<div class="fm-title"><span class="num ${item.kind === "official" ? "live" : "prop"}">${item.screen.number}</span>${escapeHtml(item.screen.name)} · v${item.version}</div>${entries
    .map((entry) => (entry ? `<button class="fm-item" data-menu="${entry[0]}">${entry[1]}</button>` : '<div class="fm-sep"></div>'))
    .join("")}`;
  menu.hidden = false;
  const left = Math.min(event.clientX, window.innerWidth - menu.offsetWidth - 12);
  const top = Math.min(event.clientY, window.innerHeight - menu.offsetHeight - 12);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  const actions = {
    open: () => openOverlay(item.screen.id, item.version),
    play: () => startPresenting(item.screen.id, item.version),
    history: () => openOverlayOn(item, "history"),
    comment: () => setTool("comment"),
    compare: () => openCompare(item),
    link: async () => {
      const url = `${location.origin}${location.pathname}${location.search}#${item.screen.id}/v${item.version}`;
      try {
        await navigator.clipboard.writeText(url);
        toast(t("Link to screen {number} copied.", { number: item.screen.number }));
      } catch {
        prompt(t("Screen link"), url);
      }
    },
  };
  menu.querySelectorAll("[data-menu]").forEach((button) =>
    button.addEventListener("click", () => {
      closeFrameMenu();
      actions[button.dataset.menu]();
    }),
  );
}

async function openOverlayOn(item, panel) {
  await openOverlay(item.screen.id, item.version);
  if (state.overlay) setPanel(panel);
}

function closeFrameMenu() {
  $("#frame-menu").hidden = true;
}

async function duplicateScreen(item, fresh) {
  const name = await ensureName();
  if (!name) return;
  const made = await post(`${BASE}/api/screens/${item.screen.id}/duplicate`, { version: item.version, fresh, by: name });
  await refresh(true);
  focusOn(made.proposal);
  const copy = state.placed.find((entry) => entry.item.screen.id === made.screen && entry.item.version === made.version);
  if (copy) select(copy.item);
  toast(t("Screen {number} created, a copy of screen {source}.", { number: screenById(made.screen)?.number ?? "", source: item.screen.number }));
}

const colorProbe = document.createElement("canvas").getContext("2d", { willReadFrequently: true });

function toHex(color) {
  colorProbe.clearRect(0, 0, 1, 1);
  colorProbe.fillStyle = "#ffffff";
  colorProbe.fillRect(0, 0, 1, 1);
  colorProbe.fillStyle = String(color);
  colorProbe.fillRect(0, 0, 1, 1);
  const [red, green, blue] = colorProbe.getImageData(0, 0, 1, 1).data;
  return `#${[red, green, blue].map((value) => value.toString(16).padStart(2, "0")).join("")}`;
}

function editedHtml(source, changes) {
  const applyTo = (root) => {
    for (const [name, change] of Object.entries(changes)) {
      const node = root.querySelector(`[data-el="${CSS.escape(name)}"]`);
      if (!node) continue;
      if (change.text !== undefined) node.textContent = change.text;
      for (const [prop, value] of Object.entries(change.style ?? {})) node.style.setProperty(prop, value);
    }
  };
  if (/<html[\s>]/i.test(source)) {
    const doc = new DOMParser().parseFromString(source, "text/html");
    applyTo(doc);
    return `<!doctype html>\n${doc.documentElement.outerHTML}`;
  }
  const template = document.createElement("template");
  template.innerHTML = source;
  applyTo(template.content);
  return template.innerHTML;
}

function editorTarget(screen, version) {
  const entry = versionEntry(screen, version);
  const proposal = state.data.proposals.find((record) => record.id === entry?.proposal);
  if (screen.official !== version && proposal?.status === "open") return t('Saving makes it v{version} of the proposal "{title}".', { version: screen.versions.at(-1).v + 1, title: proposal.title });
  return t('Saving makes a new proposal, "Tweak to screen {number}". The official one stays the same.', { number: screen.number });
}

async function openEditor(screenId, version, els) {
  const screen = screenById(screenId);
  const entry = versionEntry(screen, version);
  if (!entry) return;
  if (closedVersion(screen, version, state.data.proposals)) {
    toast(t("This version belongs to a closed proposal and is read-only. Edit the official version."));
    return;
  }
  deselect();
  setTool("move");
  const source = await fetch(`${BASE}/api/screens/${screenId}/v${version}.source`).then((response) => response.text());
  state.editor = { screenId, version, source, changes: {}, picked: [], info: null, palette: [], preselect: els ?? [] };
  $("#editor").hidden = false;
  $("#ed-name").textContent = `${screen.number} · ${screen.name} · v${version}`;
  $("#ed-meta").textContent = editorTarget(screen, version);
  const stage = $("#ed-stage");
  const available = stage.clientWidth - 56;
  const scale = Math.min(1, available / entry.width);
  stage.innerHTML = `<div class="ov-frame editing" style="width:${Math.round(entry.width * scale)}px;height:${Math.round(entry.height * scale)}px"><iframe src="${frameUrl(screenId, version)}" style="position:absolute;left:0;top:0;width:${entry.width}px;height:${entry.height}px;transform:scale(${scale});transform-origin:0 0"></iframe></div>`;
  updateEditorCount();
  renderEditorSide();
}

function editorFrame() {
  return $("#ed-stage iframe")?.contentWindow;
}

function updateEditorCount() {
  const count = Object.keys(state.editor?.changes ?? {}).length;
  $("#ed-count").textContent = count ? t(count === 1 ? "{n} piece changed" : "{n} pieces changed", { n: count }) : "";
  $("#ed-save").disabled = !count;
}

function applyEdit(prop, value) {
  const editor = state.editor;
  if (!editor?.picked.length) return;
  for (const name of editor.picked) {
    const change = (editor.changes[name] ??= { style: {} });
    if (prop === "text") change.text = value;
    else change.style[prop] = value;
  }
  editorFrame()?.postMessage({ type: "edit-apply", els: editor.picked, prop, value }, "*");
  updateEditorCount();
}

function renderEditorSide() {
  const editor = state.editor;
  const side = $("#ed-side");
  if (!editor) return;
  if (!editor.picked.length || !editor.info) {
    side.innerHTML = `<div class="head"><b>${t("Edit")}</b></div><p class="hint">${t("Click a piece of the screen to change its text, colors, size and corners. Shift + click adds another piece and changes both together.")}</p><p class="hint">${t("Nothing changes in the official version: saving creates a new version in a proposal, which someone approves later.")}</p>`;
    return;
  }
  const info = editor.info;
  const swatches = (kind) =>
    editor.palette.map((color) => `<button class="swatch" style="background:${escapeHtml(color)}" data-swatch="${kind}" data-color="${escapeHtml(toHex(color))}" title="${escapeHtml(toHex(color))}"></button>`).join("");
  const single = editor.picked.length === 1;
  side.innerHTML = `
    <div class="head"><b>${single ? escapeHtml(prettyPiece(editor.picked[0])) : t("{n} pieces", { n: editor.picked.length })}</b>${single ? "" : `<span class="tag plain">${t("change together")}</span>`}</div>
    <div class="ed-props">
      ${single && info.text !== null ? `<label class="ed-group"><span class="ed-label">${t("Text")}</span><textarea id="ed-text" rows="2">${escapeHtml(info.text)}</textarea></label>` : ""}
      <div class="ed-group"><span class="ed-label">${t("Colors")}</span>
        <label class="ed-row"><input type="color" id="ed-bg" value="${toHex(info.background)}"><span class="mono">${toHex(info.background)}</span><span class="muted grow">${t("Background")}</span></label>
        <div class="ed-swatches">${swatches("background-color")}</div>
        <label class="ed-row"><input type="color" id="ed-color" value="${toHex(info.color)}"><span class="mono">${toHex(info.color)}</span><span class="muted grow">${t("Text")}</span></label>
        <div class="ed-swatches">${swatches("color")}</div>
        <p class="ed-note">${t("Suggested colors are the ones the screen already uses.")}</p>
      </div>
      <div class="ed-group"><span class="ed-label">${t("Size and spacing")}</span>
        <div class="ed-grid">
          <label class="ed-field">${t("Font")}<input type="number" id="ed-size" min="6" max="120" value="${Math.round(info.fontSize)}"></label>
          <label class="ed-field">${t("Weight")}<select id="ed-weight">${["400", "500", "600", "700"].map((weight) => `<option ${String(info.fontWeight) === weight ? "selected" : ""}>${weight}</option>`).join("")}</select></label>
          <label class="ed-field">${t("Spacing")}<input type="number" id="ed-padding" min="0" max="200" value="${Math.round(info.padding)}"></label>
          <label class="ed-field">${t("Corners")}<input type="number" id="ed-radius" min="0" max="999" value="${Math.round(info.radius)}"></label>
        </div>
        <label class="ed-row"><input type="checkbox" id="ed-hidden" ${info.hidden ? "checked" : ""}><span>${t("Hide")}</span></label>
      </div>
    </div>
    <form class="composer" id="ed-ask"><span class="ed-label">${t("Change too big to make here?")}</span><textarea id="ed-ask-text" placeholder="${t("Describe it and @{handle} redraws it. E.g.: swap it for a progress bar", { handle: HANDLE })}" required></textarea><div class="row end"><button class="btn primary sm">${t("Ask @{handle}", { handle: HANDLE })}</button></div></form>`;
  $("#ed-text")?.addEventListener("input", (event) => applyEdit("text", event.target.value));
  $("#ed-bg").addEventListener("input", (event) => applyEdit("background-color", event.target.value));
  $("#ed-color").addEventListener("input", (event) => applyEdit("color", event.target.value));
  $("#ed-size").addEventListener("input", (event) => applyEdit("font-size", `${event.target.value}px`));
  $("#ed-weight").addEventListener("change", (event) => applyEdit("font-weight", event.target.value));
  $("#ed-padding").addEventListener("input", (event) => applyEdit("padding", `${event.target.value}px`));
  $("#ed-radius").addEventListener("input", (event) => applyEdit("border-radius", `${event.target.value}px`));
  $("#ed-hidden").addEventListener("change", (event) => applyEdit("display", event.target.checked ? "none" : ""));
  side.querySelectorAll("[data-swatch]").forEach((button) =>
    button.addEventListener("click", () => {
      applyEdit(button.dataset.swatch, button.dataset.color);
      const input = button.dataset.swatch === "color" ? $("#ed-color") : $("#ed-bg");
      input.value = button.dataset.color;
      input.nextElementSibling.textContent = button.dataset.color;
    }),
  );
  $("#ed-ask").addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = $("#ed-ask-text").value.trim();
    if (!text) return;
    const sent = await sendComment({ screen: editor.screenId, el: editor.picked[0], els: editor.picked, version: editor.version, text: `@${HANDLE} ${text}` });
    if (!sent) return;
    $("#ed-ask-text").value = "";
    toast(t("Sent to @{handle}. It reaches whichever chat is listening.", { handle: HANDLE }));
  });
}

function closeEditor(force = false) {
  if (!state.editor) return;
  if (!force && Object.keys(state.editor.changes).length && !confirm(t("Discard your changes?"))) return;
  state.editor = null;
  $("#editor").hidden = true;
  $("#ed-stage").innerHTML = "";
}

async function saveEditor() {
  const editor = state.editor;
  if (!editor || !Object.keys(editor.changes).length) return;
  const name = await ensureName();
  if (!name) return;
  $("#ed-save").disabled = true;
  try {
    const saved = await post(`${BASE}/api/screens/${editor.screenId}/edit`, { version: editor.version, html: editedHtml(editor.source, editor.changes), by: name });
    closeEditor(true);
    await refresh(true);
    focusOn(saved.proposal);
    const placed = state.placed.find((entry) => entry.item.screen.id === saved.screen && entry.item.version === saved.version);
    if (placed) select(placed.item);
    const proposal = state.data.proposals.find((record) => record.id === saved.proposal);
    toast(t('Screen {number}, v{version}, saved in "{title}". Still needs approval.', { number: screenById(saved.screen)?.number ?? "", version: saved.version, title: proposal?.title ?? saved.proposal }));
  } finally {
    updateEditorCount();
  }
}

window.addEventListener("message", (event) => {
  const editor = state.editor;
  if (!editor || event.source !== editorFrame()) return;
  const data = event.data ?? {};
  if (data.type === "ready") {
    editorFrame().postMessage({ type: "mode", edit: true }, "*");
    if (editor.preselect.length) editorFrame().postMessage({ type: "edit-select", els: editor.preselect }, "*");
  }
  if (data.type === "edit-ready") {
    editor.palette = Array.isArray(data.palette) ? data.palette.filter((color) => typeof color === "string").slice(0, 12) : [];
    renderEditorSide();
  }
  if (data.type === "edit-pick") {
    editor.picked = Array.isArray(data.els) ? data.els.filter((name) => typeof name === "string") : [];
    editor.info = data.info ?? null;
    renderEditorSide();
  }
  if (data.type === "edit-info") editor.info = data.info ?? editor.info;
});

function renderSidebar() {
  layers.render();
  const focused = proposalById(state.focus);
  const proposals = isClosed(focused) && focused.status !== "archived" ? [...openProposals(), focused] : openProposals();
  const official = $("#view-official");
  official.classList.toggle("on", !state.focus);
  official.setAttribute("aria-checked", String(!state.focus));
  const all = $("#all-proposals");
  all.hidden = proposals.length < 2;
  all.classList.toggle("on", state.focus === "all");
  all.setAttribute("aria-checked", String(state.focus === "all"));
  $("#proposals-total").textContent = proposals.length ? String(proposals.length) : "";
  const proposalList = $("#proposal-list");
  proposalList.innerHTML = proposals.length
    ? proposals
        .map((proposal) => {
          const on = state.focus === proposal.id;
          const item = `<button class="sb-item proposal${on ? " on" : ""}" data-proposal="${escapeHtml(proposal.id)}" role="menuitemradio" aria-checked="${on}"><i class="dot prop"></i><span class="sb-text"><span class="sb-name">${escapeHtml(proposal.title)}</span><span class="sb-meta">${escapeHtml(proposalSummary(proposal))} · ${timeAgo(proposal.createdAt)}</span></span></button>`;
          const actions = on ? proposalActions(proposal) : "";
          return actions ? `${item}<div class="sb-actions">${actions}</div>` : item;
        })
        .join("")
    : `<p class="sb-empty">${t("Nothing waiting for approval.")}</p>`;
  renderReaderPill();
  wireProposalActions(proposalList);
  proposalList.querySelectorAll("[data-proposal]").forEach((button) => {
    button.addEventListener("click", () => {
      setViewMenu(false);
      collapseOnPhone();
      const id = button.dataset.proposal;
      focusOn(id);
      if (phone()) openProposalReader(id);
    });
  });
  renderArchived();
}

function archivedProposals() {
  return state.data.proposals
    .filter((proposal) => proposal.status === "archived")
    .sort((first, second) => String(second.archived?.at ?? "").localeCompare(String(first.archived?.at ?? "")));
}

function archivedMeta(stamp) {
  if (!stamp?.at) return t("archived");
  return stamp.by ? t("archived {time} by {name}", { time: timeAgo(stamp.at), name: stamp.by }) : t("archived {time}", { time: timeAgo(stamp.at) });
}

function archivedReason(stamp) {
  if (stamp?.replacedBy) return `<span class="sb-reason">${escapeHtml(t("Replaced by screen {number}", { number: screenById(stamp.replacedBy)?.number ?? "?" }))}</span>`;
  return stamp?.reason ? `<span class="sb-reason">${escapeHtml(stamp.reason)}</span>` : "";
}

function renderArchived() {
  const group = $("#archived-group");
  const proposals = shared ? [] : archivedProposals();
  const screens = shared ? [] : state.data.archived ?? [];
  const count = proposals.length + screens.length;
  group.hidden = !count;
  if (!count) return;
  if (proposalById(state.focus)?.status === "archived") state.archivedOpen = true;
  const open = Boolean(state.archivedOpen);
  $("#archived-title").textContent = t("Archived ({n})", { n: count });
  $("#archived-toggle").setAttribute("aria-expanded", String(open));
  const list = $("#archived-list");
  list.hidden = !open;
  if (!open) return;
  const proposalItems = proposals.map((proposal) => {
    const on = state.focus === proposal.id;
    return `<button class="sb-item proposal${on ? " on" : ""}" data-archived-proposal="${escapeHtml(proposal.id)}" aria-pressed="${on}"><i class="dot archived"></i><span class="sb-text"><span class="sb-name">${escapeHtml(proposal.title)}</span><span class="sb-meta">${escapeHtml(archivedMeta(proposal.archived))}</span>${archivedReason(proposal.archived)}</span></button>${cannotEdit() ? "" : `<div class="sb-row-actions"><button class="sb-link" data-restore-proposal="${escapeHtml(proposal.id)}">${t("Restore")}</button></div>`}`;
  });
  const screenItems = screens.map((screen) => {
    const link = screen.version ? `<a class="sb-link" href="${BASE}/api/screens/${encodeURIComponent(screen.id)}/v${Number(screen.version)}.html" target="_blank" rel="noopener">${t("Open screen")}</a>` : "";
    return `<div class="sb-item"><i class="dot archived"></i><span class="sb-text"><span class="sb-name">${t("Screen {number} · {name}", { number: escapeHtml(String(screen.number ?? "")), name: escapeHtml(screen.name) })}</span><span class="sb-meta">${escapeHtml(archivedMeta(screen))}</span>${archivedReason(screen)}</span></div><div class="sb-row-actions">${link}${cannotEdit() ? "" : `<button class="sb-link" data-restore-screen="${escapeHtml(screen.id)}">${t("Restore")}</button>`}</div>`;
  });
  list.innerHTML = proposalItems.join("") + screenItems.join("");
  list.querySelectorAll("[data-archived-proposal]").forEach((button) => {
    button.addEventListener("click", () => {
      const id = button.dataset.archivedProposal;
      if (!readerItemsOfProposal(proposalById(id)).length) return toast(t("This proposal has no screens here."));
      setViewMenu(false);
      collapseOnPhone();
      if (phone()) {
        focusOn(id);
        return openProposalReader(id);
      }
      if (state.focus === id) return focusOn(null);
      focusOn(id);
      toast(t("Archived: this proposal opens read-only, with the versions it pinned."));
    });
  });
  list.querySelectorAll("[data-restore-proposal]").forEach((button) => button.addEventListener("click", () => restoreProposal(button.dataset.restoreProposal)));
  list.querySelectorAll("[data-restore-screen]").forEach((button) => button.addEventListener("click", () => restoreScreen(button.dataset.restoreScreen)));
}

function confirmArchive(proposal) {
  const dialog = $("#archive-dialog");
  const reason = $("#archive-reason");
  $("#archive-title").textContent = t('Archive "{title}"?', { title: proposal.title });
  reason.value = "";
  dialog.returnValue = "";
  dialog.showModal();
  reason.focus();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "archive" ? { reason: reason.value.trim() } : null), { once: true }));
}

async function archiveProposal(id) {
  const proposal = proposalById(id);
  if (!proposal) return;
  const name = await ensureName();
  if (!name) return;
  const answer = await confirmArchive(proposal);
  if (!answer) return;
  try {
    await post(`${BASE}/api/proposals/${id}/archive`, { by: name, reason: answer.reason });
  } catch (error) {
    return toast(error.message);
  }
  if (state.focus === id) state.focus = null;
  await refresh(true);
  fit();
  toast(t('"{title}" moved to Archived.', { title: proposal.title }), { label: t("Undo"), run: () => restoreProposal(id) });
}

async function restoreProposal(id) {
  const name = await ensureName();
  if (!name) return;
  try {
    await post(`${BASE}/api/proposals/${id}/restore`, { by: name });
  } catch (error) {
    return toast(error.message);
  }
  await refresh(true);
  toast(t('"{title}" is back in open proposals.', { title: proposalById(id)?.title ?? id }));
}

async function restoreScreen(id) {
  const name = await ensureName();
  if (!name) return;
  try {
    await post(`${BASE}/api/screens/${id}/restore`, { by: name });
  } catch (error) {
    return toast(error.message);
  }
  await refresh(true);
  toast(t("Screen {number} is back on the canvas.", { number: screenById(id)?.number ?? "" }));
}

function renderReaderPill() {
  const pill = $("#reader-pill");
  const proposal = state.focus && state.focus !== "all" ? proposalById(state.focus) : null;
  const count = readerItemsOfProposal(proposal).length;
  pill.hidden = !count;
  if (count) pill.textContent = count === 1 ? t("See the proposal's screen") : t("See the proposal's {n} screens", { n: count });
}

function shareUrl(token) {
  return `${location.origin}${BASE}/s/${token}/`;
}

async function copyShare(token) {
  try {
    await navigator.clipboard.writeText(shareUrl(token));
    toast(t("Public link copied. Anyone with the link can see and comment on this proposal, no sign-in needed."));
  } catch {
    prompt(t("Public link"), shareUrl(token));
  }
}

async function shareProposal(id) {
  const name = await ensureName();
  if (!name) return;
  const entry = await post(`${BASE}/api/proposals/${id}/share`, { by: name }).catch((error) => toast(error.message));
  if (!entry?.token) return;
  await refresh(true);
  await copyShare(entry.token);
}

async function copyLink(link, message) {
  try {
    await navigator.clipboard.writeText(link);
    toast(message);
  } catch {
    prompt(t("Link"), link);
  }
}

async function shareFlow(item) {
  const hash = `#play=${item.screen.id}/v${item.version}`;
  const proposal = item.kind === "proposal" ? item.proposal : proposalById(state.focus);
  if (!proposal?.id || localMode) return copyLink(`${location.origin}${location.pathname}${location.search}${hash}`, t("Prototype link copied."));
  const name = await ensureName();
  if (!name) return;
  const entry = await post(`${BASE}/api/proposals/${proposal.id}/share`, { by: name }).catch((error) => toast(error.message));
  if (!entry?.token) return;
  await refresh(true);
  await copyLink(`${shareUrl(entry.token)}${hash}`, t("Prototype link copied. Anyone with it opens the test straight away, no sign-in needed, for 30 days."));
}

async function revokeShare(token) {
  const name = await ensureName();
  if (!name) return;
  await post(`${BASE}/api/shares/${token}/revoke`, { by: name });
  await refresh(true);
  toast(t("Link revoked. Anyone who opens it now sees it no longer works."));
}

function collapseOnPhone() {
  if (phone()) setSidebarCollapsed(true);
}

function openProposalReader(id) {
  const first = readerItemsOfProposal(state.data.proposals.find((proposal) => proposal.id === id))[0];
  if (first) openOverlay(first.screenId, first.version);
}

function focusOn(focus, reserveRight = 0) {
  if (focus !== state.focus) state.historyOpen = false;
  state.focus = focus;
  const target = proposalById(focus);
  if (target) Object.keys(target.screens).forEach((id) => layers.expandFor(id));
  if (target && !Object.keys(target.screens).some((id) => tabs.visible(screenById(id)?.section))) tabs.showFor(screenById(Object.keys(target.screens)[0])?.section);
  leaveEmptyPage();
  deselect();
  render();
  if (!focus || focus === "all") return fit();
  const proposal = proposalById(focus);
  const members = proposal ? placedOfProposal(proposal) : [];
  if (!members.length) return fit();
  const right = Math.max(...members.map((entry) => entry.x + (entry.reach ?? entry.width)));
  const room = viewport.clientWidth - 2 * canvasMargin().side - sidebarInset() - reserveRight;
  zoomTo(
    {
      left: room / right >= 0.6 ? 0 : Math.min(...members.map((entry) => entry.x)),
      top: Math.min(...members.map((entry) => entry.y)) - 160,
      right,
      bottom: Math.max(...members.map((entry) => entry.y + entry.height)),
    },
    reserveRight,
  );
}

function panelInset() {
  if (viewport.clientWidth <= 760) return 0;
  const dock = $("#rightpanel");
  if (!dock || dock.hidden) return 0;
  const { classList } = document.body;
  if (classList.contains("left-closed")) return classList.contains("right-open") ? dock.offsetWidth + 8 : 0;
  return dock.offsetWidth;
}

function sidebarInset() {
  if (viewport.clientWidth <= 760) return 0;
  const sidebar = $("#sidebar");
  return ($("#rail")?.offsetWidth ?? 0) + (sidebar.classList.contains("collapsed") ? 0 : sidebar.offsetWidth);
}

function canvasMargin() {
  return phone() ? { side: 16, top: 72, below: 72 } : { side: 48, top: 72, below: 96 };
}

function zoomTo(box, reserveRight = 0, cap = 1) {
  reserveRight = Math.max(reserveRight, panelInset());
  const inset = sidebarInset();
  const margin = canvasMargin();
  const width = viewport.clientWidth - 2 * margin.side - inset - reserveRight;
  const height = viewport.clientHeight - margin.top - margin.below;
  state.manual = true;
  state.scale = Math.min(cap, width / (box.right - box.left), height / (box.bottom - box.top));
  state.tx = inset + margin.side + (width - (box.right - box.left) * state.scale) / 2 - box.left * state.scale;
  state.ty = margin.top + (height - (box.bottom - box.top) * state.scale) / 2 - box.top * state.scale;
  applyTransform();
}

const TINY_CARD = 70;
const TINY_GAP = 22;
let typical = { placed: null, width: 1280 };

function typicalWidth() {
  if (typical.placed === state.placed) return typical.width;
  const widths = state.placed.map((entry) => entry.width).sort((a, b) => a - b);
  typical = { placed: state.placed, width: widths.length ? widths[Math.floor(widths.length / 2)] : 1280 };
  return typical.width;
}

function applyTransform() {
  const size = viewSize();
  const transform = `translate(${state.tx}px, ${state.ty}px) scale(${state.scale})`;
  world.style.transform = transform;
  world.style.setProperty("--inv", String(1 / state.scale));
  viewport.classList.toggle("tiny", state.scale * typicalWidth() < TINY_CARD || state.scale * (ROW_GAP + CAPTION_HEIGHT) < TINY_GAP);
  placeNote();
  $("#zoom-pct").textContent = `${Math.round(state.scale * 100)}%`;
  cullFrames(size);
  placeInspector();
  dev.redraw();
  live?.reposition();
  zoom.update();
  board?.onTransform();
  scheduleSharpen();
  scheduleSettle();
  cardFrames.update();
}

function fit() {
  if (board?.active()) return board.fit();
  if (!state.placed.length || viewport.clientWidth < 200) return;
  state.manual = false;
  const nodes = [...world.querySelectorAll(".frame, .section")];
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const node of nodes) {
    left = Math.min(left, node.offsetLeft);
    top = Math.min(top, node.offsetTop);
    right = Math.max(right, node.offsetLeft + node.offsetWidth + ("annos" in node.dataset ? ANNO_SPACE * Number(node.style.getPropertyValue("--unit") || 1) : 0));
    bottom = Math.max(bottom, node.offsetTop + node.offsetHeight);
  }
  const inset = sidebarInset();
  const margin = canvasMargin();
  const width = viewport.clientWidth - 2 * margin.side - inset - panelInset();
  const height = viewport.clientHeight - margin.top - margin.below;
  state.scale = Math.min(1.2, Math.max(MIN_SCALE, Math.min(width / (right - left), height / (bottom - top))));
  state.tx = inset + margin.side + Math.max(0, (width - (right - left) * state.scale) / 2) - left * state.scale;
  state.ty = margin.top + Math.max(0, (height - (bottom - top) * state.scale) / 2) - top * state.scale;
  applyTransform();
}

function clampScale(scale) {
  return Math.min(MAX_SCALE, Math.max(MIN_SCALE, scale));
}

function zoomAt(factor, cx = viewport.clientWidth / 2, cy = viewport.clientHeight / 2) {
  state.manual = true;
  const next = clampScale(state.scale * factor);
  state.tx = cx - (cx - state.tx) * (next / state.scale);
  state.ty = cy - (cy - state.ty) * (next / state.scale);
  state.scale = next;
  applyTransform();
}

let wheelZoom = null;

function wheelZoomBy(factor, x, y) {
  const glide = wheelZoom?.scale === state.scale ? wheelZoom : null;
  wheelZoom = {
    target: clampScale((glide?.target ?? state.scale) * factor),
    x,
    y,
    scale: state.scale,
    at: wheelZoom?.at ?? null,
    frame: wheelZoom?.frame ?? requestAnimationFrame(glideWheelZoom),
  };
}

function glideWheelZoom(now) {
  const glide = wheelZoom;
  if (glide.scale !== state.scale) return (wheelZoom = null);
  const rest = glide.target / state.scale;
  const settled = Math.abs(Math.log(rest)) < WHEEL_SETTLED;
  const elapsed = glide.at === null ? 1000 / 60 : now - glide.at;
  zoomAt(settled ? rest : rest ** (1 - Math.exp(-elapsed / WHEEL_GLIDE_MS)), glide.x, glide.y);
  if (settled) return (wheelZoom = null);
  glide.scale = state.scale;
  glide.at = now;
  glide.frame = requestAnimationFrame(glideWheelZoom);
}

function approvalsOf(proposal) {
  if (proposal.approved) return proposal.approved;
  if (proposal.status !== "approved") return {};
  return Object.fromEntries(Object.keys(proposal.screens).map((screenId) => [screenId, { by: proposal.approvedBy, at: proposal.approvedAt }]));
}

function liveScreens(proposal) {
  const archived = new Set((state.data.archived ?? []).map((screen) => screen.id));
  return Object.keys(proposal.screens).filter((screenId) => !archived.has(screenId));
}

function pendingScreens(proposal) {
  const approved = approvalsOf(proposal);
  return liveScreens(proposal).filter((screenId) => !approved[screenId]);
}

function decisionFor(item) {
  if (frozen(item)) return null;
  if (item.kind === "proposal") return { action: "approve", proposal: item.proposal };
  const proposal = state.data.proposals.find((record) => record.screens[item.screen.id] === item.version && approvalsOf(record)[item.screen.id]);
  return proposal ? { action: "undo", proposal, approval: approvalsOf(proposal)[item.screen.id] } : null;
}

function select(item) {
  state.selected = item;
  world.querySelectorAll(".frame.selected").forEach((node) => node.classList.remove("selected"));
  const placed = state.placed.find((entry) => entry.item.screen.id === item.screen.id && entry.item.version === item.version);
  placed?.element.classList.add("selected");
  const entry = versionEntry(item.screen, item.version);
  const decision = decisionFor(item);
  const proposal = decision?.proposal ?? proposalOfVersion(item.screen.id, item.version);
  const inspector = $("#inspector");
  const comments = state.data.comments[item.screen.id] ?? 0;
  const base = compareBase(item.screen, item.version);
  const actions = [
    !cannotEdit() && decision?.action === "approve" ? `<button type="button" class="btn block" data-act="approve">${t("Approve screen")}</button>` : "",
    !cannotEdit() && decision?.action === "undo" ? `<button type="button" class="btn block ghost" data-act="undo">${t("Undo approval")}</button>` : "",
    base ? `<button type="button" class="btn block" data-act="compare">${escapeHtml(compareLabel(base))}</button>` : "",
  ].join("");
  inspector.innerHTML = `
    <section class="sel-sec sel-head">
      <h2 class="sel-title"><span class="muted-num">${item.screen.number}</span>${escapeHtml(item.screen.name)}</h2>
      ${item.screen.route ? `<span class="route">${escapeHtml(item.screen.route)}</span>` : ""}
      <div class="sel-status">${statusOf(item)}</div>
      <div class="sel-by">${escapeHtml(entry.by)} · ${timeAgo(entry.at)}</div>
      ${proposal && state.focus !== proposal.id ? `<div class="sel-prop">${escapeHtml(proposal.title)}</div>` : ""}
      ${decision?.action === "undo" ? `<div class="sel-by">${escapeHtml(t("Approved by {who} · {when}", { who: decision.approval.by ?? t("someone"), when: timeAgo(decision.approval.at) }))}</div>` : ""}
      ${actions ? `<div class="sel-actions">${actions}</div>` : ""}
    </section>
    <nav class="sel-sec sel-open" aria-label="${t("Open the screen in")}">
      <button type="button" data-act="open"><span>${t("Open at full size")}</span></button>
      <button type="button" data-open="talk"><span>${t("Conversation")}</span><b>${comments}</b></button>
      <button type="button" data-open="history"><span>${t("History")}</span><b>${item.screen.versions?.length ?? ""}</b></button>
    </nav>${state.data.outdated?.[item.screen.id]?.length ? componentsOfScreen(item) : ""}`;
  inspector.querySelector('[data-act="open"]').addEventListener("click", () => openOverlay(item.screen.id, item.version));
  inspector.querySelector('[data-act="approve"]')?.addEventListener("click", () => approveScreen(decision.proposal, item.screen));
  inspector.querySelector('[data-act="undo"]')?.addEventListener("click", () => reopenScreen(decision.proposal, item.screen));
  inspector.querySelector('[data-act="compare"]')?.addEventListener("click", () => openCompare(item));
  inspector.querySelectorAll("[data-open]").forEach((button) => button.addEventListener("click", () => openOverlayOn(item, button.dataset.open)));
  wireComponentsOfScreen(inspector, item);
  inspector.hidden = false;
  renderFrameBar();
  placeInspector();
  layers.render();
  proto.selected();
  dev.selected();
  renderReviewCheck();
}

function statusOf(item) {
  return item.kind === "official"
    ? `<i class="dot live"></i>${t("Production · v{version}", { version: item.version })}`
    : `<i class="dot prop"></i>${frozen(item) ? t("Proposal {state}", { state: closedLabel(item.proposal).toLowerCase() }) : t("In a proposal")} · v${item.version}`;
}

function wireComponentsOfScreen(root, item) {
  root.querySelectorAll("[data-open-component]").forEach((button) => button.addEventListener("click", () => {
    setSide("components");
    components.open(button.dataset.openComponent);
  }));
  root.querySelectorAll("[data-parts]").forEach((button) => button.addEventListener("click", () => components.updateScreen(item.screen.id, button.dataset.parts)));
}

function componentsOfScreen(item) {
  const entry = versionEntry(item.screen, item.version);
  if (!entry?.parts) return "";
  const latest = Object.fromEntries((state.data.components ?? []).map((row) => [row.id, row.latest]));
  const follows = item.version === item.screen.versions.at(-1)?.v && item.screen.official !== item.version;
  const waiting = item.screen.official === item.version ? state.data.outdated?.[item.screen.id] ?? [] : [];
  const rows = Object.entries(entry.parts).map(([name, pinned]) => {
    const shown = follows ? latest[name] ?? pinned : pinned;
    const behind = waiting.find((row) => row.part === name);
    const note = behind
      ? `<p>${escapeHtml(t("This screen is official with v{shown}. v{latest} is the newest. Update once the product has it.", { shown: behind.shown, latest: behind.latest }))}</p>${cannotEdit() ? "" : `<div class="cp-part-actions"><button class="btn sm approve" data-parts="update">${t("Update to v{v}", { v: behind.latest })}</button><button class="btn sm" data-parts="keep">${t("Keep v{v}", { v: behind.shown })}</button></div>`}`
      : "";
    const status = behind ? `<span class="cp-tag warn">v${behind.shown} → v${behind.latest}</span>` : `<span class="cp-tag ${follows ? "prop" : "live"}">v${shown}${follows ? ` · ${t("follows")}` : ""}</span>`;
    return `<div class="cp-part${behind ? " outdated" : ""}"><div class="cp-part-head"><i class="cp-dia"></i><button data-open-component="${escapeHtml(name)}">${escapeHtml(name)}</button>${status}</div>${note}</div>`;
  });
  return `<div class="cp-in"><h4>${t("Components on this screen")}</h4>${rows.join("")}</div>`;
}

function setSide(side) {
  const pane = side === "components" || side === "review" ? side : "file";
  state.side = pane === "components" ? "components" : "layers";
  state.pane = pane;
  document.querySelectorAll("#left-tabs [data-tab]").forEach((button) => button.setAttribute("aria-selected", String(button.dataset.tab === pane)));
  document.querySelectorAll("#sidebar-body [data-pane]").forEach((section) => {
    section.hidden = section.dataset.pane !== pane;
  });
  const showing = pane === "components";
  $("#sidebar").classList.toggle("side-components", showing);
  $("#components-group").hidden = !showing;
  if (showing) components.render();
  else components.close();
  if (pane === "review") renderSidebar();
}

function renderFrameBar() {
  const bar = $("#frame-bar");
  const item = state.selected;
  if (!item) {
    bar.hidden = true;
    return;
  }
  const decision = cannotEdit() ? null : decisionFor(item);
  const base = compareBase(item.screen, item.version);
  bar.innerHTML = `${
    decision?.action === "approve" ? `<button class="btn sm approve" data-bar="approve">${t("✓ Approve this screen")}</button>` : ""
  }${decision?.action === "undo" ? `<button class="btn sm" data-bar="undo">${t("Undo approval")}</button>` : ""}${
    base ? `<button class="btn sm" data-bar="compare">${escapeHtml(compareLabel(base))}</button>` : ""
  }<button class="btn sm" data-bar="play" title="${t("Present from this screen")}">${t("▶ Present")}</button><button class="btn sm" data-bar="open">${t("Open")}</button>`;
  bar.querySelector('[data-bar="approve"]')?.addEventListener("click", () => approveScreen(decision.proposal, item.screen));
  bar.querySelector('[data-bar="undo"]')?.addEventListener("click", () => reopenScreen(decision.proposal, item.screen));
  bar.querySelector('[data-bar="compare"]')?.addEventListener("click", () => openCompare(item));
  bar.querySelector('[data-bar="open"]').addEventListener("click", () => openOverlay(item.screen.id, item.version));
  bar.querySelector('[data-bar="play"]').addEventListener("click", () => startPresenting(item.screen.id, item.version));
  bar.hidden = false;
  placeInspector();
}

function deselect() {
  state.selected = null;
  world.querySelectorAll(".frame.selected").forEach((node) => node.classList.remove("selected"));
  $("#inspector").hidden = true;
  $("#frame-bar").hidden = true;
  $("#askbar").hidden = true;
  proto.selected();
  dev.selected();
  renderReviewCheck();
}

function setDev(on) {
  if (on === dev.on || (on && (board.active() || phone()))) return;
  document.body.classList.toggle("dev-on", on);
  $("#dev-toggle").setAttribute("aria-pressed", String(on));
  if (on && state.tool !== "move") setTool("move");
  if (!on && state.pane === "components") setSide("file");
  dev.setOn(on);
  document.dispatchEvent(new CustomEvent("sb-dev", { detail: { on } }));
  if (state.overlay && (on || state.overlay.panel === "inspect")) setPanel(on ? "inspect" : "talk");
}

function placeInspector() {
  const bar = $("#frame-bar");
  if (!state.selected || bar.hidden) return;
  const placed = state.placed.find((entry) => entry.item.screen.id === state.selected.screen.id && entry.item.version === state.selected.version);
  const box = placed?.element.querySelector(".box");
  if (!box) return;
  const rect = box.getBoundingClientRect();
  const width = bar.offsetWidth;
  const left = Math.max(12, Math.min(rect.left + rect.width / 2 - width / 2, window.innerWidth - width - 12));
  const below = rect.bottom + 12;
  const top = below + bar.offsetHeight > window.innerHeight - 80 ? Math.max(12, rect.top - bar.offsetHeight - 12) : below;
  bar.style.left = `${left}px`;
  bar.style.top = `${top}px`;
}

function retiredBy(screenIds) {
  return screenIds
    .map((id) => screenById(id)?.replaces)
    .filter((id) => id && !screenIds.includes(id))
    .map(screenById)
    .filter(Boolean);
}

const RETIRED_NOTES = {
  before: ["Screen {numbers} goes to Archived, since a new screen replaces it.", "Screens {numbers} go to Archived, since new screens replace them."],
  after: ["Screen {numbers} moved to Archived, since a new screen replaces it.", "Screens {numbers} moved to Archived, since new screens replace them."],
};

function retiredNote(screenIds, when) {
  const retired = retiredBy(screenIds).map((screen) => screen.number);
  if (!retired.length) return "";
  return ` ${t(RETIRED_NOTES[when][retired.length === 1 ? 0 : 1], { numbers: retired.join(", ") })}`;
}

function confirmApproval(proposal, screens) {
  const names = screens.map((id) => t("screen {number} ({name})", { number: screenById(id)?.number ?? "?", name: screenById(id)?.name ?? id }));
  const dialog = $("#approve-dialog");
  $("#approve-title").textContent = t(names.length === 1 ? "Approve {n} screen as official?" : "Approve {n} screens as official?", { n: names.length });
  $("#approve-text").textContent = t('From "{title}", these become official: {names}. You can undo it later.', { title: proposal.title, names: names.join(", ") }) + retiredNote(screens, "before");
  dialog.returnValue = "";
  dialog.showModal();
  $("#approve-cancel").focus();
  return new Promise((resolve) => dialog.addEventListener("close", () => resolve(dialog.returnValue === "approve"), { once: true }));
}

async function approveScreen(proposal, screen) {
  const name = await ensureName();
  if (!name) return;
  const note = retiredNote([screen.id], "after");
  await post(`${BASE}/api/proposals/${proposal.id}/approve`, { by: name, screen: screen.id });
  await refresh(true);
  const official = state.placed.find((entry) => entry.item.screen.id === screen.id && entry.item.kind === "official");
  if (official) select(official.item);
  toast(t("Screen {number} is now official.", { number: screen.number }) + note, { label: t("Undo"), run: () => reopenScreen(proposal, screen, true) });
}

async function approveAll(proposal) {
  if (!proposal) return;
  const name = await ensureName();
  if (!name) return;
  const pending = pendingScreens(proposal);
  if (!(await confirmApproval(proposal, pending))) return;
  const note = retiredNote(pending, "after");
  await post(`${BASE}/api/proposals/${proposal.id}/approve`, { by: name });
  await refresh(true);
  toast(t(pending.length === 1 ? "{n} screen is now official." : "{n} screens are now official.", { n: pending.length }) + note, { label: t("Undo"), run: () => reopen(proposal, true) });
}

async function reopenScreen(proposal, screen, fromToast = false) {
  const name = await ensureName();
  if (!name) return;
  if (!fromToast && !confirm(t("Undo the approval of screen {number}? It goes back to being a proposal.", { number: screen.number }))) return;
  await post(`${BASE}/api/proposals/${proposal.id}/reopen`, { by: name, screen: screen.id });
  await refresh(true);
  toast(t("Screen {number} is a proposal again.", { number: screen.number }));
}

async function reopen(proposal, fromToast = false) {
  const name = await ensureName();
  if (!name) return;
  if (!fromToast && !confirm(t('Undo the approval of "{title}"? Its screens go back to being a proposal.', { title: proposal.title }))) return;
  await post(`${BASE}/api/proposals/${proposal.id}/reopen`, { by: name });
  await refresh(true);
  toast(t('Approval of "{title}" undone.', { title: proposal.title }));
}

const pendingComments = new Map();
const SETTLED_KEEP_MS = 30000;

function withPending(list = [], screen = null) {
  const known = new Set(list.map((entry) => entry.id));
  for (const [id, entry] of pendingComments) if (entry.settledAt && (known.has(id) || Date.now() - entry.settledAt > SETTLED_KEEP_MS)) pendingComments.delete(id);
  const all = [...list, ...[...pendingComments.values()].filter((entry) => (!screen || entry.screen === screen) && !known.has(entry.id))].filter((entry) => !deleting.has(entry.id) && !deleting.has(entry.replyTo));
  return resolving.size ? all.map((entry) => (resolving.has(entry.id) ? { ...entry, resolved: resolving.get(entry.id) } : entry)) : all;
}

const resolving = new Map();
const deleting = new Set();

async function resolveThread(root, reopen = false) {
  const name = await ensureName();
  if (!name) return;
  resolving.set(root, reopen ? null : { by: name, at: new Date().toISOString() });
  if (!reopen && state.note?.root === root) closeNote();
  rerenderComments();
  try {
    await post(`${BASE}/api/comments/${root}/resolve`, { by: name, reopen });
    await refresh(true).catch(() => {});
  } catch (error) {
    toast(t(reopen ? "Couldn't reopen the thread: {error}" : "Couldn't resolve the thread: {error}", { error: error.message }), { label: t("Try again"), run: () => resolveThread(root, reopen) });
  } finally {
    resolving.delete(root);
    rerenderComments();
  }
}

function rerenderComments() {
  if (!state.data) return;
  renderPins();
  if (state.note?.root && !$("#note-text")?.value && state.editingComment?.where !== "note") renderNote();
  if (state.overlay) renderSide();
}

function settleComment(entry, saved, images) {
  pendingComments.delete(entry.id);
  pendingComments.set(saved.id, { ...saved, settledAt: Date.now() });
  for (const child of pendingComments.values()) if (child.replyTo === entry.id) child.replyTo = saved.id;
  if (state.note?.root === entry.id) state.note.root = saved.id;
  rerenderComments();
  images.forEach((image) => URL.revokeObjectURL(image.url));
}

function dropComment(entry, retry) {
  const lost = [entry.id];
  for (const child of pendingComments.values()) if (lost.includes(child.replyTo)) lost.push(child.id);
  lost.forEach((id) => pendingComments.delete(id));
  if (lost.includes(state.note?.root)) closeNote();
  rerenderComments();
  if (retry) toast(t("Couldn't send the comment."), { label: t("Try again"), run: retry });
}

async function sendComment({ screen, el, els, point, version, text, replyTo, images = [] }) {
  const name = await ensureName();
  if (!name) return null;
  const entry = {
    id: `pending-${Math.random().toString(36).slice(2)}`,
    screen,
    el: (el instanceof Promise ? null : el) ?? els?.[0] ?? null,
    els: els ?? null,
    point: point ?? null,
    version: version ?? null,
    author: name,
    ...(myLogin() ? { login: myLogin() } : {}),
    kind: "human",
    text,
    ...(images.length ? { images: images.map((image) => ({ preview: image.url })) } : {}),
    replyTo: replyTo ?? null,
    at: new Date().toISOString(),
    pending: true,
  };
  const parent = pendingComments.get(replyTo)?.saved ? pendingComments.get(replyTo) : null;
  pendingComments.set(entry.id, entry);
  entry.saved = (async () => {
    const root = parent ? (await parent.saved).id : replyTo;
    const encoded = await Promise.all(images.map((image) => base64Of(image.blob)));
    return post(`${BASE}/api/comments`, { screen, el: await el, els, point, version, text, author: name, replyTo: root ?? null, ...(encoded.length ? { images: encoded } : {}) });
  })();
  entry.saved.then(
    (saved) => settleComment(entry, saved, images),
    () => dropComment(entry, parent ? null : () => sendComment({ screen, el, els, point, version, text, replyTo, images })),
  );
  return entry;
}

function messageTime(message) {
  return message.pending ? t("sending…") : timeAgo(message.at);
}

function threadsOf(comments) {
  const roots = comments.filter((entry) => !entry.replyTo);
  const replies = groupBy(comments, (entry) => entry.replyTo);
  return roots.map((root) => {
    const messages = [root, ...(replies.get(root.id) ?? [])];
    const lastHuman = messages.findLastIndex((entry) => entry.kind === "human" && chatHandlesIn(entry.text, state.people).length > 0);
    const lastAgent = messages.findLastIndex((entry) => entry.kind === "agent");
    return { root, messages, waiting: lastHuman > lastAgent ? messages[lastHuman] : null };
  });
}

function isRootOfThread(message) {
  return !message.replyTo;
}

function canEditComment(message) {
  const login = myLogin();
  return !shared && Boolean(login) && message.kind === "human" && !message.pending && typeof message.login === "string" && message.login.toLowerCase() === login.toLowerCase();
}

function messageHtml(message, where, extra = "") {
  const editing = state.editingComment?.id === message.id && state.editingComment.where === where;
  const more = canEditComment(message) && !editing
    ? `<button type="button" class="icon-btn msg-more" data-more="${escapeHtml(message.id)}" title="${t("More actions")}" aria-label="${t("More actions")}">⋯</button>`
    : "";
  const body = editing
    ? `<div class="msg-edit"><textarea class="edit-text" rows="2" aria-label="${t("Edit")}">${escapeHtml(state.editingComment.text)}</textarea><div class="msg-edit-row"><button type="button" class="btn sm" data-edit="cancel">${t("Cancel")}</button><button type="button" class="btn primary sm" data-edit="save">${t("Save")}</button></div></div>`
    : withMentions(message.text);
  return `<div class="msg${message.pending ? " pending" : ""}">${avatarHtml(message)}<div class="bd"><div class="nm">${escapeHtml(message.author)}${authorTag(message)}<span class="t">${messageTime(message)}${extra}</span>${
    message.edited ? `<span class="t">${t("· edited")}</span>` : ""
  }${more}</div>${body}${messageImagesHtml(message)}</div></div>`;
}

function imagesLabel(message) {
  const count = message.images?.length ?? 0;
  return t(count === 1 ? "1 image" : "{n} images", { n: count });
}

function attachmentUrl(screen, file) {
  return `${BASE}/api/attachments/${encodeURIComponent(screen)}/${encodeURIComponent(file)}`;
}

function messageImagesHtml(message) {
  if (!message.images?.length) return "";
  const alt = escapeHtml(t("Image attached by {author}", { author: message.author }));
  return `<div class="msg-images">${message.images
    .map((image) => {
      const src = escapeHtml(image.preview ?? attachmentUrl(message.screen, image.file));
      return `<a class="msg-image" href="${src}" target="_blank" rel="noopener"><img src="${src}" alt="${alt}" loading="lazy"></a>`;
    })
    .join("")}</div>`;
}

function attachButtonHtml(where) {
  if (shared) return "";
  return `<button type="button" class="icon-btn attach-btn" data-attach="${where}" title="${t("Attach an image")}" aria-label="${t("Attach an image")}">${IMAGE_ICON}</button><input type="file" accept="${Object.values(IMAGE_TYPES).join(",")}" multiple hidden data-attach-input="${where}">`;
}

function attachSlotHtml(where) {
  return shared ? "" : `<div class="att-slot" data-att-slot="${where}">${attachStripHtml(where)}</div>`;
}

function attachStripHtml(where) {
  const list = state.attachments[where];
  if (!list.length) return "";
  return `<div class="att-strip">${list
    .map((image, index) => `<span class="att-item"><img src="${escapeHtml(image.url)}" alt=""><button type="button" class="att-remove" data-detach="${index}" title="${t("Remove image")}" aria-label="${t("Remove image")}">✕</button></span>`)
    .join("")}</div>`;
}

function renderAttachments(where) {
  const slot = document.querySelector(`[data-att-slot="${where}"]`);
  if (!slot) return;
  slot.innerHTML = attachStripHtml(where);
  slot.querySelectorAll("[data-detach]").forEach((button) =>
    button.addEventListener("click", () => {
      const [removed] = state.attachments[where].splice(Number(button.dataset.detach), 1);
      if (removed) URL.revokeObjectURL(removed.url);
      renderAttachments(where);
    }),
  );
  if (where === "note") syncNoteForm();
  placeNote();
}

function dropAttachments(where) {
  state.attachments[where].forEach((image) => URL.revokeObjectURL(image.url));
  state.attachments[where] = [];
}

async function addAttachments(where, files) {
  if (!files.length) return;
  const room = IMAGES_PER_COMMENT - state.attachments[where].length;
  if (files.length > room) toast(t("A comment takes at most {n} images.", { n: IMAGES_PER_COMMENT }));
  for (const file of files.slice(0, Math.max(0, room))) {
    try {
      const blob = await fitImage(file);
      state.attachments[where].push({ blob, url: URL.createObjectURL(blob) });
    } catch {
      toast(t("Couldn't read this image."));
    }
  }
  renderAttachments(where);
}

function bindAttachments(container, where, field) {
  if (shared) return;
  renderAttachments(where);
  const input = container.querySelector(`[data-attach-input="${where}"]`);
  container.querySelector(`[data-attach="${where}"]`)?.addEventListener("click", () => input?.click());
  input?.addEventListener("change", () => {
    addAttachments(where, imagesFrom(input));
    input.value = "";
    field.focus();
  });
  field.addEventListener("paste", (event) => {
    const files = imagesFrom(event.clipboardData);
    if (!files.length) return;
    event.preventDefault();
    addAttachments(where, files);
  });
  container.addEventListener("dragover", (event) => {
    if (![...(event.dataTransfer?.types ?? [])].includes("Files")) return;
    event.preventDefault();
    container.classList.add("dropping");
  });
  container.addEventListener("dragleave", (event) => {
    if (!container.contains(event.relatedTarget)) container.classList.remove("dropping");
  });
  container.addEventListener("drop", (event) => {
    const files = imagesFrom(event.dataTransfer);
    container.classList.remove("dropping");
    if (!files.length) return;
    event.preventDefault();
    addAttachments(where, files);
    field.focus();
  });
}

function caretIn(container) {
  const field = container.querySelector(".edit-text");
  return field && document.activeElement === field ? field.selectionStart : null;
}

function bindMessages(container, where, caret = null) {
  container.querySelectorAll("[data-more]").forEach((button) =>
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const id = button.dataset.more;
      const message = findMessage(id);
      const remove = message && isRootOfThread(message) ? t("Delete thread") : t("Delete comment");
      openMenu({
        menu: $("#frame-menu"),
        close: closeFrameMenu,
        event,
        entries: [
          { label: t("Edit"), run: () => startCommentEdit(id, where) },
          null,
          { label: remove, danger: true, run: () => deleteComment(id) },
        ],
      });
    }),
  );
  const field = state.editingComment?.where === where ? container.querySelector(".edit-text") : null;
  if (!field) return false;
  attachPicker(field);
  field.addEventListener("input", () => {
    if (state.editingComment) state.editingComment.text = field.value;
  });
  field.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      saveCommentEdit();
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelCommentEdit();
    }
  });
  container.querySelector('[data-edit="cancel"]').addEventListener("click", cancelCommentEdit);
  container.querySelector('[data-edit="save"]').addEventListener("click", () => saveCommentEdit());
  if (caret !== null || state.editingComment.focus) {
    const at = caret ?? field.value.length;
    state.editingComment.focus = false;
    field.focus();
    field.setSelectionRange(at, at);
  }
  return true;
}

function findMessage(id) {
  return withPending(state.data?.notes ?? []).find((entry) => entry.id === id) ?? state.overlay?.comments.find((entry) => entry.id === id) ?? null;
}

function rerenderMessages(where) {
  if (where === "note" && state.note?.root) renderNote($("#note-text")?.value ?? "");
  if (where === "side" && state.overlay) renderSide();
}

function startCommentEdit(id, where) {
  const message = findMessage(id);
  if (!message || !canEditComment(message)) return;
  const before = state.editingComment?.where;
  state.editingComment = { id, where, text: message.text, focus: true };
  if (before && before !== where) rerenderMessages(before);
  rerenderMessages(where);
}

function cancelCommentEdit() {
  const where = state.editingComment?.where;
  state.editingComment = null;
  rerenderMessages(where);
}

function applyCommentEdit(id, { text, edited }) {
  const lists = [state.data?.notes, state.overlay?.comments, [...pendingComments.values()]];
  for (const entry of lists.flatMap((list) => (list ?? []).filter((item) => item.id === id))) {
    entry.text = text;
    if (edited) entry.edited = edited;
    else delete entry.edited;
  }
}

async function deleteComment(id) {
  const message = findMessage(id);
  if (!message || !canEditComment(message)) return;
  const replies = isRootOfThread(message) ? withPending(state.data?.notes ?? []).filter((entry) => entry.replyTo === id).length : 0;
  const question = replies
    ? t(replies === 1 ? "Delete this thread and its reply? This cannot be undone." : "Delete this thread and its {n} replies? This cannot be undone.", { n: replies })
    : t("Delete this comment? This cannot be undone.");
  if (!confirm(question)) return;
  if (state.editingComment?.id === id) state.editingComment = null;
  deleting.add(id);
  if (isRootOfThread(message) && state.note?.root === id) closeNote();
  rerenderComments();
  try {
    const { removed } = await post(`${BASE}/api/comments/${encodeURIComponent(id)}/delete`, {});
    const gone = new Set(removed);
    if (state.data) state.data.notes = state.data.notes.filter((entry) => !gone.has(entry.id));
    if (state.overlay) state.overlay.comments = state.overlay.comments.filter((entry) => !gone.has(entry.id));
    await refresh(true).catch(() => {});
  } catch (error) {
    toast(t("Couldn't delete the comment: {error}", { error: error.message }), { label: t("Try again"), run: () => deleteComment(id) });
  } finally {
    deleting.delete(id);
    rerenderComments();
  }
}

async function saveCommentEdit(id = state.editingComment?.id, text = state.editingComment?.text) {
  const where = state.editingComment?.id === id ? state.editingComment.where : null;
  const message = id ? findMessage(id) : null;
  const next = String(text ?? "").trim();
  if (!next && message) return;
  if (where) state.editingComment = null;
  if (!message || next === message.text) return rerenderMessages(where);
  const before = { text: message.text, edited: message.edited };
  applyCommentEdit(id, { text: next, edited: new Date().toISOString() });
  rerenderMessages(where);
  rerenderComments();
  try {
    const saved = await patch(`${BASE}/api/comments/${encodeURIComponent(id)}`, { text: next });
    applyCommentEdit(id, { text: saved.text, edited: saved.edited });
  } catch (error) {
    applyCommentEdit(id, before);
    toast(t("Couldn't save the edit: {error}", { error: error.message }), { label: t("Try again"), run: () => saveCommentEdit(id, next) });
  }
  rerenderComments();
}

async function openOverlay(screenId, version) {
  if (state.overlay && (state.overlay.screenId !== screenId || state.overlay.version !== version) && !editing.leave()) return;
  const screen = screenById(screenId);
  const keep = state.overlay ?? {};
  state.overlay = { screenId, version, compare: false, commenting: false, focusEl: null, comments: [], split: 50, zoom: 1, panel: keep.panel ?? (dev.on ? "inspect" : "talk"), compareMode: keep.compareMode ?? "slide", compareWith: null };
  const opened = state.overlay;
  $("#overlay").hidden = false;
  document.body.style.overflow = "hidden";
  history.replaceState(null, "", `#${screen.id}/v${version}`);
  await loadOverlayComments();
  if (state.overlay !== opened) return;
  renderOverlay();
  live?.look(screenId, version);
}

function closeOverlay() {
  if (!editing.leave()) return;
  inspector.setOn(false);
  closeExportMenu();
  closeMentionPicker();
  if (state.editingComment?.where === "side") state.editingComment = null;
  dropAttachments("side");
  state.overlay = null;
  $("#overlay").hidden = true;
  editing.renderBar();
  live?.look(null);
  history.replaceState(null, "", location.pathname + location.search);
}

async function loadOverlayComments() {
  const overlay = state.overlay;
  if (!overlay) return;
  overlay.comments = await api(`${BASE}/api/comments/${overlay.screenId}`);
}

function readerItemsOfProposal(proposal) {
  return pinnedVersions(proposal, state.data.screens);
}

function readerItems() {
  const { screenId, version } = state.overlay;
  const proposal = proposalOfVersion(screenId, version);
  const focused = proposalById(state.focus);
  const ofProposal = readerItemsOfProposal(focused?.screens[screenId] === version ? focused : proposal?.status === "open" ? proposal : null);
  if (ofProposal.some((item) => item.screenId === screenId && item.version === version)) return ofProposal;
  return state.placed.map((entry) => ({ screenId: entry.item.screen.id, version: entry.item.version }));
}

function stepReader(delta) {
  if (!state.overlay) return;
  const items = readerItems();
  const index = items.findIndex((item) => item.screenId === state.overlay.screenId && item.version === state.overlay.version);
  const next = items[index + delta];
  if (index >= 0 && next) openOverlay(next.screenId, next.version);
}

function renderReaderNav() {
  const items = readerItems();
  const index = items.findIndex((item) => item.screenId === state.overlay.screenId && item.version === state.overlay.version);
  const nav = $("#ov-nav");
  nav.hidden = items.length < 2 || index < 0;
  $("#ov-pos").textContent = t("{n} of {total}", { n: index + 1, total: items.length });
  $("#ov-prev").disabled = index <= 0;
  $("#ov-next").disabled = index >= items.length - 1;
}

function overlayFit(entry) {
  const stage = $("#ov-stage");
  return Math.min(1, (stage.clientWidth - (phone() ? 24 : 56)) / entry.width);
}

function sizeOverlayFrame() {
  const overlay = state.overlay;
  const entry = versionEntry(screenById(overlay.screenId), overlay.version);
  const scale = overlayFit(entry) * overlay.zoom;
  const frame = $("#ov-stage .ov-frame");
  if (!frame) return scale;
  frame.style.width = `${Math.round(entry.width * scale)}px`;
  frame.style.height = `${Math.round(entry.height * scale)}px`;
  frame.querySelectorAll("iframe").forEach((iframe) => (iframe.style.transform = `scale(${scale})`));
  frame.classList.toggle("zoomed", overlay.zoom > 1);
  syncZoomButtons();
  return scale;
}

function syncZoomButtons() {
  const overlay = state.overlay;
  const zoomable = Boolean(overlay) && !overlay.compare && !overlay.commenting;
  $("#ov-zoom").hidden = !zoomable;
  if (!zoomable) return;
  const fit = overlayFit(versionEntry(screenById(overlay.screenId), overlay.version));
  $("#ov-zoom-out").disabled = overlay.zoom <= 1;
  $("#ov-zoom-fit").disabled = overlay.zoom <= 1;
  $("#ov-zoom-in").disabled = overlay.zoom >= 1.5 / fit - 0.01;
}

function fitStageToPhone() {
  const stage = $("#ov-stage");
  if (!phone()) {
    stage.style.maxHeight = "";
    return;
  }
  stage.style.maxHeight = `${Math.max(240, window.innerHeight - $("#overlay .ov-top").offsetHeight - 72)}px`;
}

function zoomOverlay(zoom, clientX, clientY) {
  const overlay = state.overlay;
  const stage = $("#ov-stage");
  const frame = stage.querySelector(".ov-frame");
  if (!frame) return;
  const entry = versionEntry(screenById(overlay.screenId), overlay.version);
  const fit = overlayFit(entry);
  const next = Math.max(1, Math.min(1.5 / fit, zoom));
  const rect = stage.getBoundingClientRect();
  const before = fit * overlay.zoom;
  const pointX = (stage.scrollLeft + clientX - rect.left - frame.offsetLeft) / before;
  const pointY = (stage.scrollTop + clientY - rect.top - frame.offsetTop) / before;
  overlay.zoom = next;
  const after = sizeOverlayFrame();
  stage.scrollLeft = pointX * after + frame.offsetLeft - (clientX - rect.left);
  stage.scrollTop = pointY * after + frame.offsetTop - (clientY - rect.top);
}

function watchReaderGestures(surface) {
  const overlay = state.overlay;
  let pinch = null;
  let swipe = null;
  let lastTap = 0;
  const spread = (touches) => Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
  const middle = (touches) => ({ x: (touches[0].clientX + touches[1].clientX) / 2, y: (touches[0].clientY + touches[1].clientY) / 2 });
  surface.addEventListener(
    "touchstart",
    (event) => {
      if (event.touches.length === 2) {
        event.preventDefault();
        swipe = null;
        pinch = { distance: spread(event.touches), zoom: overlay.zoom };
      } else if (event.touches.length === 1) {
        swipe = { x: event.touches[0].clientX, y: event.touches[0].clientY, at: Date.now() };
      }
    },
    { passive: false },
  );
  surface.addEventListener(
    "touchmove",
    (event) => {
      if (!pinch || event.touches.length !== 2) return;
      event.preventDefault();
      const center = middle(event.touches);
      zoomOverlay(pinch.zoom * (spread(event.touches) / pinch.distance), center.x, center.y);
    },
    { passive: false },
  );
  surface.addEventListener("touchend", (event) => {
    if (pinch) {
      if (event.touches.length < 2) pinch = null;
      return;
    }
    if (!swipe || event.changedTouches.length !== 1) return;
    const touch = event.changedTouches[0];
    const dx = touch.clientX - swipe.x;
    const dy = touch.clientY - swipe.y;
    const quick = Date.now() - swipe.at < 600;
    swipe = null;
    if (overlay.zoom === 1 && quick && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.5) {
      lastTap = 0;
      return stepReader(dx < 0 ? 1 : -1);
    }
    if (Math.abs(dx) + Math.abs(dy) > 10) return;
    const now = Date.now();
    if (now - lastTap < 320) {
      lastTap = 0;
      event.preventDefault();
      zoomOverlay(overlay.zoom > 1 ? 1 : 3, touch.clientX, touch.clientY);
      return;
    }
    lastTap = now;
  });
}

function frameUrl(screenId, version) {
  return `${BASE}/api/screens/${screenId}/v${version}.html`;
}

function renderOverlay() {
  const overlay = state.overlay;
  const screen = screenById(overlay.screenId);
  const entry = versionEntry(screen, overlay.version);
  const proposal = proposalOfVersion(screen.id, overlay.version);
  const overlayName = $("#ov-name");
  overlayName.textContent = `${screen.number} · ${screen.name}`;
  overlayName.title = overlayName.textContent;
  const overlayMeta = $("#ov-meta");
  overlayMeta.textContent = `${screen.route ?? ""}${screen.route ? " · " : ""}v${overlay.version} · ${entry.by} · ${timeAgo(entry.at)}${
    screen.official === overlay.version ? ` · ${t("Production")}` : proposal ? ` · ${t("proposal {title}", { title: proposal.title })}` : ""
  }`;
  overlayMeta.title = overlayMeta.textContent;
  const versions = $("#ov-versions");
  versions.classList.toggle("single", screen.versions.length < 2);
  versions.innerHTML = screen.versions
    .slice(-6)
    .map(
      (item) =>
        `<button data-v="${item.v}" class="${item.v === overlay.version ? "on" : ""}">${
          item.v === screen.official ? '<i class="dot live"></i>' : ""
        }v${item.v}</button>`,
    )
    .join("");
  versions.querySelectorAll("button").forEach((button) =>
    button.addEventListener("click", () => {
      if (Number(button.dataset.v) !== overlay.version && !editing.leave()) return;
      overlay.version = Number(button.dataset.v);
      overlay.compare = false;
      overlay.compareWith = null;
      renderOverlay();
    }),
  );
  const base = overlayCompareBase(screen, overlay);
  const compareButton = $("#ov-compare");
  compareButton.hidden = !base;
  if (base) compareButton.textContent = compareLabel(base);
  compareButton.classList.toggle("on", overlay.compare);
  $("#ov-comment").classList.toggle("on", overlay.commenting);
  $("#ov-comment").textContent = overlay.commenting ? t("Commenting: click a piece") : t("Comment");
  const approveButton = $("#ov-approve");
  approveButton.hidden = cannotEdit() || !(proposal && !isClosed(proposal) && pendingScreens(proposal).includes(screen.id) && screen.official !== overlay.version);
  approveButton.onclick = async () => {
    await approveScreen(proposal, screen);
    renderOverlay();
  };

  renderReaderNav();
  const stage = $("#ov-stage");
  fitStageToPhone();
  if (overlay.compare || overlay.commenting) overlay.zoom = 1;
  const scale = overlayFit(entry) * overlay.zoom;
  const width = Math.round(entry.width * scale);
  const height = Math.round(entry.height * scale);
  const sized = (src, extra = "") =>
    `<iframe src="${src}" style="width:${entry.width}px;height:${entry.height}px;transform:scale(${scale});transform-origin:0 0;${extra}"></iframe>`;
  if (overlay.compare && base) {
    const sideFit = Math.min(1, (stage.clientWidth - (phone() ? 24 : 76)) / (phone() ? 1 : 2) / entry.width);
    versionHistory.renderCompare(stage, { screen, entry, before: base, overlay, fit: scale, sideFit }).forEach((button) =>
      button.addEventListener("click", () => {
        overlay.compareMode = button.dataset.mode;
        renderOverlay();
      }),
    );
  } else {
    const touch = phone() && !overlay.commenting;
    stage.innerHTML = `<div class="ov-frame ${overlay.commenting ? "commenting" : ""}${overlay.zoom > 1 ? " zoomed" : ""}" style="width:${width}px;height:${height}px">${sized(
      frameUrl(screen.id, overlay.version),
      "position:absolute;left:0;top:0",
    )}${touch ? '<div class="ov-touch"></div>' : ""}</div>`;
    if (touch) watchReaderGestures(stage.querySelector(".ov-touch"));
  }
  syncZoomButtons();
  renderSide();
  renderPanel();
  editing.renderBar();
}

function overlayCompareBase(screen, overlay) {
  if (overlay.compareWith && overlay.compareWith !== overlay.version && versionEntry(screen, overlay.compareWith)) {
    return { version: overlay.compareWith, official: screen.official === overlay.compareWith };
  }
  return compareBase(screen, overlay.version);
}

const editing = createEditing({
  base: BASE,
  frames: () => [...document.querySelectorAll("#ov-stage iframe")],
  current: () => (state.overlay && !state.overlay.compare ? { screenId: state.overlay.screenId, version: state.overlay.version } : null),
  canEdit: () => {
    const overlay = state.overlay;
    const screen = overlay && screenById(overlay.screenId);
    return Boolean(screen && !cannotEdit() && !overlay.compare && !closedVersion(screen, overlay.version, state.data.proposals));
  },
  lockedReason: () => {
    const overlay = state.overlay;
    const screen = overlay && screenById(overlay.screenId);
    if (!screen || cannotEdit() || !closedVersion(screen, overlay.version, state.data.proposals)) return null;
    return t("This version belongs to a closed proposal and is read-only. To change it, open the official version.");
  },
  escapeHtml,
  toast,
  post,
  ensureName,
  targetText: (screenId, version) => editorTarget(screenById(screenId), version),
  onSaved: async (saved) => {
    await refresh(true);
    focusOn(saved.proposal);
    await openOverlay(saved.screen, saved.version);
    const proposal = state.data.proposals.find((record) => record.id === saved.proposal);
    toast(t('Screen {number}, v{version}, saved in "{title}". Still needs approval.', { number: screenById(saved.screen)?.number ?? "", version: saved.version, title: proposal?.title ?? saved.proposal }));
  },
  onAskAi: (info) => askAiAbout(info),
  rerender: () => {
    if (state.overlay?.panel === "inspect") inspector.render();
  },
});

function askAiAbout(info) {
  const overlay = state.overlay;
  if (!overlay) return;
  overlay.focusEl = info?.piece ?? null;
  if (editing.dirty) toast(t("The AI starts from the saved version. Save first if you want it to see your changes."));
  if (aiPanel) {
    aiPanel.toggle(true);
    return;
  }
  setPanel("talk");
  renderSide();
  const text = $("#composer-text");
  if (!text) return;
  text.value = `@${HANDLE} `;
  text.focus();
}

const inspector = createInspector({
  frames: () => [...document.querySelectorAll("#ov-stage iframe")],
  current: () => (state.overlay && !state.overlay.compare ? { screenId: state.overlay.screenId, version: state.overlay.version, width: versionEntry(screenById(state.overlay.screenId), state.overlay.version)?.width } : null),
  base: BASE,
  escapeHtml,
  toast,
  onEscape: () => closeOverlay(),
});

const versionHistory = createHistory({ base: BASE, escapeHtml, timeAgo, frameUrl, shared: cannotEdit });

const presenter = createPresenter({
  data: () => state.data,
  frameUrl,
  escapeHtml,
  onShare: (screenId, version, proposal) => {
    const screen = screenById(screenId);
    if (!screen) return;
    if (shared) return copyLink(`${location.origin}${location.pathname}${location.search}#play=${screenId}/v${version}`, t("Prototype link copied."));
    shareFlow({ screen, version, kind: proposal ? "proposal" : "official", proposal });
  },
});

function startPresenting(screenId, version) {
  const proposal = proposalOfVersion(screenId, version) ?? proposalById(state.focus);
  presenter.start(screenId, { proposal: proposal && playVersion(screenById(screenId), proposal) === version ? proposal : null });
}

function inspectOverlay() {
  if (!dev.on) return setDev(true);
  setPanel("inspect", true);
}

function setPanel(panel, toggle = false) {
  const overlay = state.overlay;
  if (!overlay) return;
  overlay.panel = toggle && overlay.panel === panel ? "talk" : panel;
  const stageChanges = overlay.panel === "inspect" && (overlay.commenting || overlay.compare);
  if (overlay.panel === "inspect") {
    overlay.commenting = false;
    overlay.compare = false;
  }
  if (overlay.panel !== "history") overlay.compareWith = null;
  if (stageChanges) return renderOverlay();
  renderPanel();
}

function renderPanel() {
  const overlay = state.overlay;
  if (!overlay) return;
  const panel = overlay.panel ?? "talk";
  document.querySelectorAll("#ov-tabs [data-panel]").forEach((button) => {
    button.classList.toggle("on", button.dataset.panel === panel);
    button.setAttribute("aria-selected", String(button.dataset.panel === panel));
  });
  $("#ov-side").hidden = panel !== "talk";
  $("#ov-dev").hidden = panel === "talk";
  inspector.setOn(panel === "inspect" && !overlay.compare);
  if (panel === "inspect") inspector.render($("#ov-dev"));
  if (panel === "history") {
    versionHistory.render($("#ov-dev"), {
      screen: screenById(overlay.screenId),
      proposals: state.data.proposals,
      version: overlay.version,
      compareWith: overlay.compare ? overlayCompareBase(screenById(overlay.screenId), overlay)?.version : null,
      onOpen: (version) => {
        if (version !== overlay.version && !editing.leave()) return;
        overlay.version = version;
        overlay.compare = false;
        overlay.compareWith = null;
        renderOverlay();
      },
      onCompare: (version) => {
        overlay.compareWith = version;
        overlay.compare = Boolean(version);
        overlay.commenting = false;
        renderOverlay();
      },
      onRestore: restoreVersion,
    });
  }
}

async function restoreVersion(version) {
  const overlay = state.overlay;
  const name = await ensureName();
  if (!name || !overlay) return renderPanel();
  try {
    const restored = await post(`${BASE}/api/screens/${overlay.screenId}/revert`, { version, by: name });
    await refresh(true);
    await openOverlay(restored.screen, restored.version);
    toast(t("v{version} is back as v{restored}, in a new proposal. Still needs approval.", { version, restored: restored.version }));
  } catch (error) {
    toast(t("Couldn't restore: {error}", { error: error.message }));
    renderPanel();
  }
}

function closeExportMenu() {
  document.querySelector(".export-menu")?.remove();
}

function openExportMenu(button = $("#ov-export"), screenId = state.overlay?.screenId, version = state.overlay?.version) {
  if (document.querySelector(".export-menu")) return closeExportMenu();
  const screen = screenById(screenId);
  const menu = document.createElement("div");
  menu.className = "fl frame-menu export-menu";
  menu.setAttribute("role", "menu");
  menu.innerHTML = `<div class="fm-title">${t("Export v{version}", { version })}</div><button class="fm-item" data-export="png" role="menuitem">${t("Screen PNG")}</button><button class="fm-item" data-export="html" role="menuitem">${t("Screen HTML")}</button>${
    shared || !state.overlay ? "" : `<button class="fm-item" data-export="piece" role="menuitem">${t("PNG of a piece…")}</button>`
  }`;
  document.body.appendChild(menu);
  const anchor = button.getBoundingClientRect();
  menu.style.top = `${anchor.bottom + 6}px`;
  menu.style.left = `${Math.max(12, Math.min(anchor.left, window.innerWidth - menu.offsetWidth - 12))}px`;
  menu.style.zIndex = 70;
  const actions = {
    png: async () => {
      const blob = await fetchBlob(`${BASE}/api/screens/${screen.id}/v${version}.png`);
      if (!blob) return toast(t("This version has no image yet. Ask the chat to take a screenshot of the screen."));
      saveBlob(blob, fileName(screen.id, version));
    },
    html: async () => {
      const blob = await fetchBlob(`${BASE}/api/screens/${screen.id}/v${version}.export.html`);
      if (!blob) return toast(t("Couldn't download the HTML."));
      saveBlob(blob, fileName(screen.id, version, "", "html"));
    },
    piece: () => {
      setPanel("inspect");
      toast(t("Click the piece and use the piece PNG in the panel."));
    },
  };
  menu.querySelectorAll("[data-export]").forEach((button) =>
    button.addEventListener("click", () => {
      closeExportMenu();
      actions[button.dataset.export]();
    }),
  );
  setTimeout(() => document.addEventListener("pointerdown", (event) => !event.target.closest(".export-menu, #ov-export, [data-dev='export']") && closeExportMenu(), { once: true }));
}

function pinsFor(comments) {
  return threadsOf(splitAnnotations(comments).comments)
    .filter((thread) => thread.root.el && !thread.root.resolved)
    .reduce((pins, thread) => {
      const existing = pins.find((pin) => pin.el === thread.root.el);
      if (existing) existing.count += thread.messages.length;
      else pins.push({ el: thread.root.el, count: thread.messages.length, color: thread.waiting ? "#FF6363" : "#8728E6" });
      return pins;
    }, []);
}

function postToFrames(message) {
  document.querySelectorAll("#ov-stage iframe").forEach((frame) => frame.contentWindow?.postMessage(message, "*"));
}

function renderSide() {
  const overlay = state.overlay;
  const side = $("#ov-side");
  closeMentionPicker();
  const editCaret = caretIn(side);
  const all = threadsOf(splitAnnotations(withPending(overlay.comments, overlay.screenId)).comments);
  const threads = all.filter((thread) => !thread.root.resolved);
  const closed = all.filter((thread) => thread.root.resolved);
  if (overlay.panel === "talk") markMentionsSeen(threads.map((thread) => thread.root.id));
  const notes = state.showAnnotations ? annotationThreads(overlay.comments) : [];
  side.innerHTML = `
    <div class="head"><b>${t("Conversation")}</b><span class="tag plain">${threads.length}</span></div>
    <div class="threads">${
      notes.length
        ? `<div class="ov-annos">${notes
            .map(
              ({ root }) => `<div class="anno open static"><div class="anno-head"><span class="anno-chip">${escapeHtml(root.category || t("AI note"))}</span>${
                root.el ? `<span class="anno-piece">${escapeHtml(prettyPiece(root.el))}</span>` : ""
              }</div><div class="anno-text">${formatAnnotation(root.text)}</div></div>`,
            )
            .join("")}</div>`
        : ""
    }${
      threads.length
        ? threads
            .map(
              (thread) => `<div class="thread ${overlay.focusEl && thread.root.el === overlay.focusEl ? "focus" : ""}" data-root="${thread.root.id}" data-el="${escapeHtml(thread.root.el ?? "")}">
          <div class="thread-head">${thread.root.el ? `<span class="anchor">${escapeHtml(thread.root.el)}</span>` : `<span class="anchor">${t("whole screen")}</span>`}${
            shared || thread.root.pending ? "" : `<button type="button" class="icon-btn" data-action="resolve" title="${t("Resolve thread")}" aria-label="${t("Resolve thread")}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg></button>`
          }</div>
          ${thread.messages.map((message) => messageHtml(message, "side", message.version ? ` · v${message.version}` : "")).join("")}
          ${thread.waiting ? `<div class="waiting-line"><i class="dot" style="background:var(--agent)"></i>${t("waiting for a chat to reply")}</div>` : ""}
          <form class="reply"><input placeholder="${t("Reply")}" required><button class="btn sm">${t("Send")}</button></form>
        </div>`,
            )
            .join("")
        : `<p class="muted">${closed.length ? t("No open threads.") : t("No comments yet. Click Comment, then a piece of the screen.")}</p>`
    }${
      closed.length
        ? `<details class="resolved-group"${overlay.showResolved ? " open" : ""}><summary>${t("Resolved ({n})", { n: closed.length })}</summary>${closed
            .map(
              (thread) => `<div class="thread resolved" data-root="${thread.root.id}">
          <div class="thread-head">${thread.root.el ? `<span class="anchor">${escapeHtml(thread.root.el)}</span>` : `<span class="anchor">${t("whole screen")}</span>`}<span class="muted resolved-by">${t("resolved by {name}", { name: escapeHtml(thread.root.resolved.by ?? t("someone")) })}</span>${shared ? "" : `<button type="button" class="btn sm" data-action="reopen">${t("Reopen")}</button>`}</div>
          ${thread.messages.map((message) => messageHtml(message, "side")).join("")}
        </div>`,
            )
            .join("")}</details>`
        : ""
    }</div>
    <form class="composer" id="composer">
      <div class="row"><label class="anchor-pick"><span class="muted">${t("On")}</span><select id="composer-el" aria-label="${t("Screen piece")}">
        <option value="">${t("whole screen")}</option>
        ${[...new Set([...(overlay.els ?? []), ...(overlay.focusEl ? [overlay.focusEl] : [])])]
          .map((name) => `<option value="${escapeHtml(name)}" ${name === overlay.focusEl ? "selected" : ""}>${escapeHtml(name)}</option>`)
          .join("")}
      </select></label><div class="grow"></div></div>
      <textarea id="composer-text" placeholder="${shared ? t("Write a comment") : t("Write a comment. @ tags a person or @{handle} asks the chat", { handle: HANDLE })}"></textarea>
      ${attachSlotHtml("side")}
      <div class="row end">${attachButtonHtml("side")}<button class="btn primary sm">${t("Comment")}</button></div>
    </form>`;
  side.querySelectorAll('.thread [data-action="resolve"]').forEach((button) => button.addEventListener("click", () => resolveThread(button.closest(".thread").dataset.root)));
  side.querySelectorAll('.thread [data-action="reopen"]').forEach((button) => button.addEventListener("click", () => resolveThread(button.closest(".thread").dataset.root, true)));
  side.querySelector(".resolved-group")?.addEventListener("toggle", (event) => (overlay.showResolved = event.target.open));
  side.querySelectorAll(".thread form.reply input").forEach(attachPicker);
  attachPicker($("#composer-text"));
  bindAttachments($("#composer"), "side", $("#composer-text"));
  bindMessages(side, "side", editCaret);
  side.querySelectorAll(".thread form.reply").forEach((form) =>
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const root = form.closest(".thread").dataset.root;
      const text = form.querySelector("input").value.trim();
      const original = withPending(overlay.comments, overlay.screenId).find((entry) => entry.id === root);
      if (!text) return;
      const sent = await sendComment({ screen: overlay.screenId, el: original.el, version: overlay.version, text, replyTo: root });
      if (sent) renderSide();
    }),
  );
  $("#composer-el").addEventListener("change", (event) => {
    overlay.focusEl = event.target.value || null;
    side.querySelectorAll(".thread").forEach((thread) => thread.classList.toggle("focus", Boolean(overlay.focusEl) && thread.dataset.el === overlay.focusEl));
    $("#composer-text").focus();
  });
  $("#composer").addEventListener("submit", async (event) => {
    event.preventDefault();
    const text = $("#composer-text").value.trim();
    const images = [...state.attachments.side];
    if (!text && !images.length) return;
    const sent = await sendComment({ screen: overlay.screenId, el: overlay.focusEl, version: overlay.version, text, images });
    if (!sent) return;
    state.attachments.side = [];
    if (chatHandlesIn(text, state.people).length) toast(t("Sent. It reaches whichever chat is listening."));
    overlay.commenting = false;
    $("#ov-comment").classList.remove("on");
    $("#ov-comment").textContent = t("Comment");
    document.querySelector("#ov-stage .ov-frame")?.classList.remove("commenting");
    if (phone()) return renderOverlay();
    renderSide();
  });
  postToFrames({ type: "pins", pins: pinsFor(withPending(overlay.comments, overlay.screenId)) });
  postToFrames({ type: "mode", comment: overlay.commenting });
}

window.addEventListener("message", (event) => {
  const data = event.data ?? {};
  if (!state.overlay) return;
  const fromScreen = [...document.querySelectorAll("#ov-stage iframe")].some((frame) => frame.contentWindow === event.source);
  if (!fromScreen) return;
  if (data.type === "ready") {
    const names = Array.isArray(data.els) ? data.els.filter((name) => typeof name === "string").slice(0, 300) : [];
    if (names.join("|") !== (state.overlay.els ?? []).join("|")) {
      state.overlay.els = names;
      renderSide();
    }
    postToFrames({ type: "pins", pins: pinsFor(withPending(state.overlay.comments, state.overlay.screenId)) });
    postToFrames({ type: "mode", comment: state.overlay.commenting });
  }
  if (data.type === "pick") {
    state.overlay.focusEl = data.el;
    state.overlay.commenting = false;
    renderSide();
    $("#ov-comment").classList.remove("on");
    $("#ov-comment").textContent = t("Comment");
    $("#composer-text")?.focus();
    if (phone()) $("#composer")?.scrollIntoView({ block: "end", behavior: "smooth" });
  }
  if (data.type === "open") {
    state.overlay.focusEl = data.el;
    renderSide();
    document.querySelector(".thread.focus")?.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
});

let overviewTag = "";

async function fetchOverview(force) {
  const response = await fetch(`${BASE}/api/overview?handle=${encodeURIComponent(HANDLE)}`, { headers: overviewTag && !force ? { "If-None-Match": overviewTag } : {} });
  if (response.status === 304) return null;
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error ?? t("error {status}", { status: response.status }));
  overviewTag = response.headers.get("ETag") ?? "";
  return body;
}

async function refresh(force = false, fetched = null) {
  const data = fetched ?? (await fetchOverview(force));
  if (!data) return;
  const signature = JSON.stringify(data);
  if (!force && signature === state.signature) return;
  const kit = JSON.stringify([data.components, data.outdated, data.parts]);
  const kitChanged = state.kit !== undefined && state.kit !== kit;
  state.kit = kit;
  state.signature = signature;
  state.data = data;
  render();
  if (kitChanged && state.side === "components") components.invalidate();
  if (state.note?.root && !$("#note-text")?.value && state.editingComment?.where !== "note") renderNote();
  if (state.overlay) {
    await loadOverlayComments();
    renderSide();
  }
}

let live = null;

const cardBoxes = new WeakMap();

function cardBoxOf(element) {
  if (!cardBoxes.has(element)) cardBoxes.set(element, element.querySelector(".box"));
  return cardBoxes.get(element);
}

function cardFrameCards() {
  return state.placed.map((placed) => {
    const { item } = placed;
    const entry = versionEntry(item.screen, item.version);
    const stamp = shotStamp(state, item.screen, item.version);
    return {
      key: `${item.screen.id}/v${item.version}${stamp ? `@${stamp}` : ""}`,
      screen: item.screen.id,
      version: item.version,
      box: cardBoxOf(placed.element),
      left: state.tx + placed.x * state.scale,
      top: state.ty + placed.y * state.scale,
      width: placed.width * state.scale,
      height: placed.height * state.scale,
      scale: (placed.width * state.scale) / CARD_REFERENCE_WIDTH,
      boxWidth: placed.width,
      screenWidth: entry.width,
      screenHeight: entry.height,
    };
  });
}

const cardFrames = createCardFrames({
  frameUrl,
  cards: cardFrameCards,
  view: () => ({ width: viewport.clientWidth, height: viewport.clientHeight }),
  scale: () => state.scale,
  translation: () => ({ x: state.tx, y: state.ty }),
  commenting: () => (state.tool === "comment" || dev.on) && !handHeld(),
  still: () => true,
});

const proto = createProto({
  root: $("#proto-panel"),
  state,
  escapeHtml,
  thumb: (id, version) => {
    const stamp = shotStamp(state, screenById(id), version);
    return `${BASE}/api/screens/${id}/v${version}.thumb.webp${stamp ? `?p=${stamp}` : ""}`;
  },
  onPlay: (id, version) => startPresenting(id, version),
  onShare: (item) => shareFlow(item),
  onArrange: () => document.querySelector(`#views [data-view="${state.view === "flow" ? "canvas" : "flow"}"]`)?.click(),
  onOpenTab: (item) => {
    if (document.body.classList.contains("left-closed") && item) select(item);
    document.querySelector('#rp-tabs [data-rp="proto"]')?.click();
  },
  canShare: () => !cannotEdit(),
  linesOn: () => document.body.classList.contains("proto-on"),
});
document.addEventListener("sb-right", () => proto.repaint());

const dev = createDev({
  state,
  viewport,
  panel: $("#dev-panel"),
  base: BASE,
  ask: (screen, version, message, timeout) => askProbe(screen, version, message, timeout, true),
  escapeHtml,
  toast,
  versionEntry,
  screenHead: (item) => {
    const { width, height } = frameSize(item);
    return `<section class="rp-sec dev-screen"><div class="rp-page-name"><span class="muted-num">${item.screen.number}</span>${escapeHtml(item.screen.name)}</div><div class="sel-status">${statusOf(item)}<span class="muted">· ${width} × ${height}</span></div><button type="button" class="btn block" data-dev="export" aria-haspopup="menu">${t("Export")}</button></section>${componentsOfScreen(item)}`;
  },
  wireHead: (root, item) => {
    const button = root.querySelector('[data-dev="export"]');
    button.addEventListener("click", () => openExportMenu(button, item.screen.id, item.version));
    wireComponentsOfScreen(root, item);
  },
});
$("#dev-toggle").addEventListener("click", () => setDev(!dev.on));

function syncFlowCount() {
  const count = proto.count();
  const badge = $("#flow-count");
  if (!badge) return;
  badge.hidden = !count;
  badge.textContent = String(count);
}

const tabs = createTabs({
  base: BASE,
  state,
  bar: $("#tabbar"),
  menu: $("#frame-menu"),
  closeMenu: closeFrameMenu,
  api,
  post,
  ensureName,
  refresh,
  toast,
  readOnly: cannotEdit,
  shownBySection,
  showEverything,
  onChange: ({ fit: refit }) => {
    deselect();
    if (isBoard(tabs.current())) setDev(false);
    render();
    if (refit) fit();
  },
});
const components = createComponents({
  base: BASE,
  state,
  readOnly: cannotEdit,
  list: $("#components-group"),
  api,
  post,
  ensureName,
  toast,
  refresh,
  openScreen: (screenId, version) => {
    components.close();
    openOverlay(screenId, version);
  },
  askAi: (text) => {
    if (!aiPanel) {
      toast(t("Ask the chat you work with: {text}", { text }));
      return;
    }
    aiPanel.toggle(true);
    aiPanel.ask(text);
  },
});

$("#left-tabs").addEventListener("click", (event) => {
  const button = event.target.closest("[data-tab]");
  if (!button) return;
  const collapsed = $("#sidebar").classList.contains("collapsed");
  if (phone() && !collapsed && button.getAttribute("aria-selected") === "true") return setSidebarCollapsed(true);
  if (collapsed) setSidebarCollapsed(false);
  setSide(button.dataset.tab);
});

const layers = createLayers({
  state,
  list: $("#section-list"),
  search: $("#layer-search"),
  statusFilter: $("#status-filter"),
  filter: { status: currentStatus, set: setStatus, counts: statusCounts, passes: passesFilter },
  tabs,
  focusSection: (section) => zoomTo(section.box),
  focusPlaced: (placed) => {
    zoomTo({ left: placed.x - 60, top: placed.y - 110, right: placed.x + (placed.reach ?? placed.width) + 60, bottom: placed.y + placed.height + 60 });
    select(placed.item);
  },
  focusProposal: (id) => focusOn(id),
  showAllDevices: () => {
    state.device = "all";
    render();
  },
  onPick: collapseOnPhone,
  board: () => {
    try {
      return board;
    } catch {
      return null;
    }
  },
});
const zoom = createZoom({ state, viewport, menu: $("#frame-menu"), closeMenu: closeFrameMenu, pct: $("#zoom-pct"), fit, zoomAt, zoomTo, applyTransform });
const palette = createPalette({
  state,
  tabs,
  layers,
  zoom,
  fit,
  zoomAt,
  focusProposal: (id) => focusOn(id),
  commands: () => [
    { label: t("Fit all"), keys: "Shift+1", run: fit },
    { label: t("Fit selection"), keys: "Shift+2", run: zoom.fitSelection },
    { label: t("Zoom to 100%"), keys: "Shift+0", run: zoom.zoomTo100 },
    { label: zoom.minimapOn() ? t("Hide minimap") : t("Show minimap"), run: zoom.toggleMinimap },
    {
      label: state.view === "flow" ? t("View as canvas") : t("View as flow"),
      run: () => {
        if (state.view !== "flow") document.querySelector('#rp-tabs [data-rp="proto"]')?.click();
        document.querySelector(`#views [data-view="${state.view === "flow" ? "canvas" : "flow"}"]`)?.click();
      },
    },
    ...(cannotEdit() ? [] : [{ label: t("New page"), run: () => tabs.createPage("screens") }, { label: t("New board"), run: () => tabs.createPage("board") }, { label: t("Rename this page"), run: tabs.renameCurrent }]),
    ...(cannotComment() ? [] : [{ label: t("Comment"), keys: "C", run: () => setTool("comment") }]),
    ...(cannotComment() ? [] : [{ label: t("Sticky note"), keys: "N", run: () => setTool("sticky") }]),
    ...(board.active() || phone() ? [] : [{ label: t(dev.on ? "Leave Dev Mode" : "Dev Mode"), keys: "Shift+D", run: () => setDev(!dev.on) }]),
    { label: state.showAnnotations ? t("Hide AI notes") : t("Show AI notes"), run: () => setAnnotationsShown(!state.showAnnotations) },
    ...(state.selected ? [{ label: t("Present from {name}", { name: state.selected.screen.name }), run: () => startPresenting(state.selected.screen.id, state.selected.version) }] : []),
    ...(state.overlay ? [{ label: t("Inspect the screen"), keys: "I", run: () => inspectOverlay() }, { label: t("Version history"), keys: "H", run: () => setPanel("history") }] : []),
    { label: t("Toggle light or dark theme"), run: () => $("#theme").click() },
    { label: t("Show or hide the list"), run: () => $("#sidebar-toggle").click() },
    { label: t("Keyboard shortcuts"), keys: "?", run: () => palette.shortcuts() },
  ],
});
const board = createBoard({
  state,
  viewport,
  world,
  base: BASE,
  api,
  post,
  ensureName,
  myName,
  toast,
  liveId: clientId(),
  openScreen: (screenId, version) => openOverlay(screenId, version),
  zoomTo,
  applyTransform: () => applyTransform(),
  readOnly: cannotEdit,
  menu: $("#frame-menu"),
  closeMenu: closeFrameMenu,
  onChange: () => layers.render(),
  onSelect: (ids) => {
    state.boardSelection = ids;
    aiPanel?.refreshContext?.();
  },
});
document.addEventListener(
  "keydown",
  (event) => {
    if (state.overlay || state.editor || presenter.playing) return;
    if (board.handleKey(event)) event.stopImmediatePropagation();
  },
  true,
);
const stickies = createStickies({
  state,
  world,
  viewport,
  tabs,
  base: BASE,
  post,
  ensureName,
  refresh,
  toast,
  readOnly: cannotComment,
  canChange: (sticky) => !shared && mayChangeSticky(sticky, { access: hostAccess, login: myLogin() }),
  setTool,
  menu: $("#frame-menu"),
  closeMenu: closeFrameMenu,
});
world.addEventListener("contextmenu", (event) => {
  const head = event.target.closest(".section-head");
  if (head) tabs.sectionMenu(event, head.parentElement.dataset.section);
});

let followingAgent = false;

function stopFollowingAgent() {
  followingAgent = false;
}

function followAgent(activity) {
  if (!followingAgent || state.overlay || state.focus !== focusProposal) return;
  if (proposalById(focusProposal)?.screens[activity.screen] === undefined) return;
  focusOn(focusProposal, viewport.clientWidth > 900 ? 320 : 0);
}

async function agentDrew(activity) {
  await refresh(true).catch(() => {});
  followAgent(activity);
  const placed = state.placed.find((entry) => entry.item.screen.id === activity.screen && entry.item.version === activity.version);
  if (!placed) return;
  placed.element.classList.remove("arrived");
  void placed.element.offsetWidth;
  placed.element.classList.add("arrived");
}

let pointers = new Map();
let dragging = false;
let lastX = 0;
let lastY = 0;
let moved = false;
let pinch = null;

function pinchOf() {
  const [first, second] = [...pointers.values()];
  return { distance: Math.hypot(first.x - second.x, first.y - second.y), x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 };
}

let spaceHeld = false;
let middleHeld = false;
let handPanned = false;

function handHeld() {
  return spaceHeld || middleHeld;
}

function showHand() {
  viewport.classList.toggle("hand-pan", handHeld());
  if (handHeld()) world.querySelectorAll(".piece-hl.hover").forEach((mark) => mark.remove());
}

function holdSpace(held) {
  spaceHeld = held;
  showHand();
}

function holdMiddle(held) {
  middleHeld = held;
  showHand();
}

function typingIn(target) {
  return Boolean(target.closest?.("input, textarea, select, [contenteditable='true'], [contenteditable='plaintext-only']"));
}

document.addEventListener("keydown", (event) => {
  if (event.code !== "Space" || event.metaKey || event.ctrlKey || event.altKey) return;
  if (state.overlay || state.editor || presenter.playing || typingIn(event.target)) return;
  event.preventDefault();
  if (!spaceHeld) holdSpace(true);
});
document.addEventListener("keyup", (event) => {
  if (event.code !== "Space" || !spaceHeld) return;
  if (!typingIn(event.target)) event.preventDefault();
  holdSpace(false);
});
window.addEventListener("blur", () => {
  if (spaceHeld) holdSpace(false);
  if (middleHeld) holdMiddle(false);
});

viewport.addEventListener(
  "pointerdown",
  (event) => {
    handPanned = false;
    moved = false;
    const middle = event.button === 1;
    if (!middle && !(spaceHeld && event.button === 0)) return;
    event.stopPropagation();
    event.preventDefault();
    handPanned = true;
    if (middle) holdMiddle(true);
    startDrag(event);
  },
  true,
);
for (const type of ["click", "dblclick", "auxclick"]) {
  viewport.addEventListener(
    type,
    (event) => {
      if (!spaceHeld && !handPanned) return;
      event.stopPropagation();
      event.preventDefault();
    },
    true,
  );
}

viewport.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 || spaceHeld) return;
  startDrag(event);
});

function startDrag(event) {
  pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pointers.size === 2) {
    pinch = pinchOf();
    moved = true;
  }
  if (pointers.size > 1) return;
  dragging = true;
  moved = false;
  lastX = event.clientX;
  lastY = event.clientY;
  viewport.classList.add("dragging");
}
window.addEventListener("pointermove", (event) => {
  if (!dragging) return;
  if (pointers.has(event.pointerId)) pointers.set(event.pointerId, { x: event.clientX, y: event.clientY });
  if (pinch && pointers.size === 2) {
    const next = pinchOf();
    zoomAt(next.distance / pinch.distance, next.x, next.y);
    state.tx += next.x - pinch.x;
    state.ty += next.y - pinch.y;
    applyTransform();
    pinch = next;
    return;
  }
  if (!pointers.has(event.pointerId) && pointers.size) return;
  const dx = event.clientX - lastX;
  const dy = event.clientY - lastY;
  if (Math.abs(dx) + Math.abs(dy) > 2) moved = true;
  state.tx += dx;
  state.ty += dy;
  state.manual = true;
  lastX = event.clientX;
  lastY = event.clientY;
  applyTransform();
});
function releasePointer(event) {
  pointers.delete(event.pointerId);
  if (pointers.size < 2) pinch = null;
  if (pointers.size === 1) {
    const [rest] = pointers.values();
    lastX = rest.x;
    lastY = rest.y;
    return true;
  }
  return false;
}
window.addEventListener("pointercancel", (event) => {
  if (middleHeld) holdMiddle(false);
  if (releasePointer(event)) return;
  dragging = false;
  viewport.classList.remove("dragging");
});
window.addEventListener("pointerup", (event) => {
  if (event.button === 1 && middleHeld) holdMiddle(false);
  if (releasePointer(event)) return;
  if (event.button === 0 && !event.target.closest?.("#frame-menu")) closeFrameMenu();
  if (dragging && !moved && !handPanned && event.target === viewport) {
    deselect();
    closeNote();
    if (state.annotation) {
      state.annotation = null;
      renderAnnotations();
    }
  }
  dragging = false;
  viewport.classList.remove("dragging");
});
viewport.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();
    if (event.ctrlKey || event.metaKey) wheelZoomBy(wheelZoomFactor(event, viewport.clientHeight), event.clientX, event.clientY);
    else {
      state.tx -= event.deltaX;
      state.ty -= event.deltaY;
      state.manual = true;
      applyTransform();
    }
  },
  { passive: false },
);

viewport.addEventListener(
  "pointermove",
  (event) => {
    if (state.tool !== "comment") return;
    const area = viewport.getBoundingClientRect();
    cardFrames.point({ x: event.clientX - area.left, y: event.clientY - area.top });
  },
  { passive: true },
);
viewport.addEventListener("pointerleave", () => cardFrames.point(null));

$("#zoom-in").addEventListener("click", () => zoomAt(1.25));
$("#zoom-out").addEventListener("click", () => zoomAt(0.8));
$("#zoom-fit").addEventListener("click", fit);
$("#shortcuts-open").addEventListener("click", () => palette.shortcuts());
$("#present-btn").addEventListener("click", () => {
  const item = state.selected ?? (state.focus ? state.placed.find((entry) => entry.item.kind === "proposal")?.item : null) ?? state.placed[0]?.item;
  if (!item) return toast(t("Nothing to present on this page."));
  startPresenting(item.screen.id, item.version);
});
$("#share-btn").addEventListener("click", async () => {
  if (state.focus && state.focus !== "all" && !cannotEdit()) return shareProposal(state.focus);
  try {
    await navigator.clipboard.writeText(location.href);
    toast(t("Link to this page copied."));
  } catch {
    prompt(t("Link"), location.href);
  }
});
$("#scope-close").addEventListener("click", () => focusOn(null));
$("#file-menu").addEventListener("click", (event) => {
  openMenu({
    menu: $("#frame-menu"),
    close: closeFrameMenu,
    event,
    anchor: $("#file-menu").getBoundingClientRect(),
    entries: [
      { label: t("Actions…"), keys: "Mod+K", run: () => palette.open() },
      null,
      { label: t("All products"), run: goHome },
      ...(cannotEdit() ? [] : [{ label: t("Rename page"), run: () => tabs.renameCurrent() }]),
      null,
      { label: t("Keyboard shortcuts"), keys: "?", run: () => palette.shortcuts() },
      { label: document.documentElement.dataset.theme === "dark" ? t("Light theme") : t("Dark theme"), run: () => $("#theme").click() },
      null,
      { label: t("Go back to the old version"), run: leaveBeta },
    ],
  });
});
$("#annotations-toggle").addEventListener("click", () => setAnnotationsShown(!state.showAnnotations));
state.showAnnotations = storageGet("screenbook.annotations") !== "hidden";
$("#theme").addEventListener("click", () => applyTheme(document.documentElement.dataset.theme === "dark" ? "light" : "dark"));
$("#me").addEventListener("click", askName);
$("#ov-close").addEventListener("click", closeOverlay);
$("#reader-pill").addEventListener("click", () => openProposalReader(state.focus));
function zoomOverlayStep(factor) {
  if (!state.overlay || state.overlay.compare || state.overlay.commenting) return;
  const rect = $("#ov-stage").getBoundingClientRect();
  zoomOverlay(factor ? state.overlay.zoom * factor : 1, rect.left + rect.width / 2, rect.top + Math.min(rect.height, window.innerHeight - rect.top) / 2);
}
$("#ov-zoom-in").addEventListener("click", () => zoomOverlayStep(1.6));
$("#ov-zoom-out").addEventListener("click", () => zoomOverlayStep(1 / 1.6));
$("#ov-zoom-fit").addEventListener("click", () => zoomOverlayStep(0));
$("#ov-prev").addEventListener("click", () => stepReader(-1));
$("#ov-next").addEventListener("click", () => stepReader(1));
$("#ed-close").addEventListener("click", () => closeEditor());
$("#ed-discard").addEventListener("click", () => closeEditor());
$("#ed-save").addEventListener("click", saveEditor);
$("#ov-compare").addEventListener("click", () => {
  state.overlay.compare = !state.overlay.compare;
  if (!state.overlay.compare) state.overlay.compareWith = null;
  state.overlay.commenting = false;
  renderOverlay();
});
$("#ov-comment").addEventListener("click", () => {
  state.overlay.commenting = !state.overlay.commenting;
  if (state.overlay.commenting) {
    state.overlay.compare = false;
    state.overlay.panel = "talk";
  }
  renderOverlay();
});
document.querySelectorAll("#ov-tabs [data-panel]").forEach((button) => button.addEventListener("click", () => setPanel(button.dataset.panel)));
$("#ov-play").addEventListener("click", () => startPresenting(state.overlay.screenId, state.overlay.version));
$("#ov-export").addEventListener("click", () => openExportMenu());

document.querySelectorAll("#tools [data-tool]").forEach((button) => button.addEventListener("click", () => setTool(button.dataset.tool)));
document.querySelectorAll("#device-filter [data-device]").forEach((button) => button.addEventListener("click", () => setDevice(button.dataset.device)));
document.querySelectorAll("#scope-filter [data-scope]").forEach((button) => button.addEventListener("click", () => setScope(button.dataset.scope)));

$("#all-proposals").addEventListener("click", () => {
  setViewMenu(false);
  focusOn("all");
});
$("#view-official").addEventListener("click", () => {
  setViewMenu(false);
  focusOn(null);
});
$("#archived-toggle").addEventListener("click", () => {
  state.archivedOpen = !state.archivedOpen;
  renderArchived();
});
$("#archive-reason").addEventListener("keydown", (event) => {
  if (event.key !== "Enter") return;
  event.preventDefault();
  $("#archive-dialog").close("archive");
});

function setSidebarCollapsed(collapsed, remember = true) {
  $("#sidebar").classList.toggle("collapsed", collapsed);
  $("#sidebar-toggle").setAttribute("aria-expanded", String(!collapsed));
  $("#sidebar-toggle").title = t(collapsed ? "Show the panels (Ctrl+\\)" : "Minimize the interface (Ctrl+\\)");
  if (remember && !matchMedia("(max-width: 760px)").matches) storageSet("screenbook.sidebar", collapsed ? "collapsed" : "open");
  if (!state.manual) fit();
}
$("#sidebar-toggle").addEventListener("click", () => setSidebarCollapsed(!$("#sidebar").classList.contains("collapsed")));
setSidebarCollapsed(matchMedia("(max-width: 760px)").matches || storageGet("screenbook.sidebar") === "collapsed", false);
for (const button of document.querySelectorAll("#views button")) {
  button.addEventListener("click", () => {
    state.view = button.dataset.view;
    document.querySelectorAll("#views button").forEach((other) => other.classList.toggle("on", other === button));
    deselect();
    render();
    fit();
  });
}

$("#askbar").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = $("#ask-input");
  const text = input.value.trim();
  if (!text || !state.selected) return;
  if (aiPanel) {
    input.value = "";
    aiPanel.toggle(true);
    aiPanel.ask(text);
    return;
  }
  const body = new RegExp(`@${HANDLE}\\b`, "i").test(text) ? text : `@${HANDLE} ${text}`;
  const sent = await sendComment({ screen: state.selected.screen.id, el: null, version: state.selected.version, text: body });
  if (!sent) return;
  input.value = "";
  toast(t("Sent to @{handle}. It reaches whichever chat is listening.", { handle: HANDLE }));
  renderPins();
});

document.addEventListener("keydown", (event) => {
  if (event.target.closest("input, textarea") || presenter.playing) return;
  if (event.key === "Escape") {
    if (!$("#frame-menu").hidden) closeFrameMenu();
    else if (document.querySelector(".export-menu")) closeExportMenu();
    else if (state.editor) closeEditor();
    else if (state.overlay && inspector.on && inspector.selected) inspector.clear();
    else if (state.overlay) closeOverlay();
    else if (state.note) closeNote();
    else if (state.annotation) {
      state.annotation = null;
      renderAnnotations();
    }
    else if (state.tool === "comment") setTool("move");
    else if (dev.picked) dev.clear();
    else deselect();
  }
  if (state.overlay && !state.editor && !event.metaKey && !event.ctrlKey && !event.altKey && (event.key === "i" || event.key === "I")) inspectOverlay();
  if (state.overlay && !state.editor && !event.metaKey && !event.ctrlKey && !event.altKey && (event.key === "h" || event.key === "H")) setPanel("history", true);
  if (board.active() && !state.overlay) return;
  if (event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && (event.key === "D" || event.key === "d")) setDev(!dev.on);
  if (!state.overlay && !state.editor && (event.key === "c" || event.key === "C")) setTool("comment");
  if (!state.overlay && !state.editor && (event.key === "v" || event.key === "V")) setTool("move");
});

document.addEventListener("screenbook-shot", (event) => {
  const box = event.detail;
  const width = viewport.clientWidth;
  const height = viewport.clientHeight;
  state.manual = true;
  state.scale = Math.min(SHOT_ZOOM_CAP, width / (box.right - box.left), height / (box.bottom - box.top));
  state.tx = (width - (box.right - box.left) * state.scale) / 2 - box.left * state.scale;
  state.ty = (height - (box.bottom - box.top) * state.scale) / 2 - box.top * state.scale;
  applyTransform();
  requestAnimationFrame(() => requestAnimationFrame(() => document.dispatchEvent(new Event("screenbook-shot-ready"))));
});

for (const type of ["gesturestart", "gesturechange", "gestureend"]) {
  document.addEventListener(type, (event) => event.preventDefault(), { passive: false });
}

new ResizeObserver(() => {
  if (!state.manual) fit();
}).observe(viewport);

window.addEventListener("resize", () => {
  placeInspector();
  if (state.overlay) renderOverlay();
});

applyTheme(storageGet("screenbook.theme") ?? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"));
watchPhotos(document);
const firstOverview = fetchOverview(true).catch(() => null);
const me = await api(`${BASE}/api/me`).catch(() => ({}));
signedIn = me.user ?? null;
shared = me.share ?? null;
localMode = !me.auth && !shared;
document.body.classList.toggle("shared", Boolean(shared));
document.body.classList.toggle("no-edit", !hostAccess.edit);
document.body.classList.toggle("no-comment", !hostAccess.comment);
renderMe();
loadPeople();
tabs.start();
await refresh(true, await firstOverview);
const focusProposal = shared?.proposal ?? new URLSearchParams(location.search).get("proposal");
const focusComponent = shared ? null : new URLSearchParams(location.search).get("component");
if (focusComponent) {
  setSide("components");
  components.open(focusComponent).catch(() => toast(t("No component called {name}.", { name: focusComponent })));
}
const nothingOfficial = !state.data.screens.some((screen) => screen.official);
if (!focusProposal && nothingOfficial && openProposals().length) focusOn("all");
else if (!focusProposal && tabs.firstShown()) {
  if (new URLSearchParams(location.search).get("page")) {
    tabs.fillEmptyPage();
    render();
    fit();
  } else leaveEmptyPage();
}
if (focusProposal) {
  const linked = proposalById(focusProposal);
  if (linked && readerItemsOfProposal(linked).length) {
    focusOn(focusProposal, viewport.clientWidth > 900 ? 320 : 0);
    const first = placedOfProposal(linked).find((entry) => entry.item.kind === "proposal") ?? placedOfProposal(linked)[0];
    if (phone() && !location.hash) openProposalReader(focusProposal);
    else if (first) select(first.item);
    if (isClosed(linked)) toast(t("{label}: this proposal opens read-only, with the versions it pinned.", { label: closedLabel(linked) }));
  } else if (linked && !shared && !isClosed(linked)) {
    state.focus = focusProposal;
    render();
  } else if (!shared) {
    toast(linked ? t("This proposal has no screens here.") : t("This proposal doesn't exist here."));
  }
  followingAgent = !shared && Boolean(proposalById(focusProposal)) && !isClosed(proposalById(focusProposal));
  viewport.addEventListener("pointerdown", stopFollowingAgent, { capture: true });
  viewport.addEventListener("wheel", stopFollowingAgent, { capture: true, passive: true });
}
live = shared ? null : startLive({
  base: BASE,
  state,
  viewport,
  people: $("#people"),
  myName,
  screenName: (id, fallback) => screenById(id)?.name ?? fallback ?? id,
  onAgentDrew: agentDrew,
  pieceBox: (screen, version, el) => {
    const key = `${screen}/v${version}`;
    if (!(key in state.boxes)) {
      loadBoxes(screen, version);
      return null;
    }
    return state.boxes[key]?.[el] ?? null;
  },
  applyView: () => {
    applyTransform();
  },
  frame: (box) => zoomTo(box),
  onFollowLook: (screenId, version) => {
    if (!screenId) return state.overlay && closeOverlay();
    if (state.overlay?.screenId === screenId && state.overlay.version === version) return;
    const screen = screenById(screenId);
    if (screen && versionEntry(screen, version)) openOverlay(screenId, version);
  },
});
if (live) {
  live.listen("board", board.received);
  live.listen("board-preview", board.previewed);
  live.listen("snapshot", board.reconnected);
}
if (me.ai && !cannotEdit()) {
  aiPanel = startAi({
    base: BASE,
    state,
    refresh,
    toast,
    showProposal: (id) => {
      if (!id || state.focus === id || state.focus === "all" || state.overlay) return;
      state.focus = id;
      render();
    },
  });
}
if (aiPanel && state.selected) $("#ask-input").placeholder = t("Ask the AI about screen {number}…", { number: state.selected.screen.number });
async function openFromHash() {
  const hash = location.hash;
  const deep = hash.match(/^#([\w-]+)\/v(\d+)$/);
  if (deep && !screenById(deep[1])) {
    await refresh(true).catch(() => {});
    if (location.hash !== hash) return;
  }
  if (!deep || !screenById(deep[1])) {
    if (state.overlay) closeOverlay();
    return;
  }
  const screen = screenById(deep[1]);
  const inProposal = focusProposal ? state.data.proposals.find((proposal) => proposal.id === focusProposal)?.screens[screen.id] : null;
  const version = inProposal && proposalOfVersion(screen.id, Number(deep[2]))?.id !== focusProposal ? inProposal : Number(deep[2]);
  if (!versionEntry(screen, version)) return;
  if (state.overlay?.screenId === screen.id && state.overlay.version === version) return;
  openOverlay(screen.id, version);
}
window.addEventListener("hashchange", openFromHash);
const playLink = location.hash.match(/^#play=([\w-]+)\/v(\d+)$/);
if (playLink && screenById(playLink[1]) && versionEntry(screenById(playLink[1]), Number(playLink[2]))) startPresenting(playLink[1], Number(playLink[2]));
document.addEventListener(
  "keydown",
  (event) => {
    if (event.key !== "Escape" || state.view !== "flow" || state.selected || state.overlay) return;
    if (event.target.closest?.("input, textarea, [contenteditable], dialog, .menu, .play")) return;
    if (document.querySelector(".play, dialog[open], .menu:not([hidden]), .pop:not([hidden])")) return;
    document.querySelector('#views [data-view="canvas"]')?.click();
  },
  true,
);
$("#waiting").addEventListener("click", () => {
  const next = unseenMentions()[0];
  if (next) openMention(next);
});
openFromHash();
setInterval(() => {
  if (!document.hidden) refresh().catch(() => {});
}, POLL_MS);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refresh().catch(() => {});
});
