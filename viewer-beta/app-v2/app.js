const $ = (selector, root = document) => root.querySelector(selector);
const esc = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

const ICONS = {
  back: '<path d="M15 6l-6 6 6 6"/>',
  fold: '<path d="m7 10 5 5 5-5"/>',
  close: '<path d="M7 7l10 10M17 7 7 17"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  more: '<circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/>',
  prev: '<path d="M14.5 6.5 9 12l5.5 5.5"/>',
  next: '<path d="M9.5 6.5 15 12l-5.5 5.5"/>',
  part: '<path d="M12 3.5 15.5 7 12 10.5 8.5 7zM12 13.5l3.5 3.5-3.5 3.5L8.5 17zM7 8.5l3.5 3.5L7 15.5 3.5 12zM17 8.5l3.5 3.5-3.5 3.5-3.5-3.5z"/>',
  section: '<rect x="3.5" y="7.5" width="17" height="12.5" rx="1.5"/><path d="M3.5 7.5v-2a1 1 0 0 1 1-1h5a1 1 0 0 1 1 1v2"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  board: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M7.5 9h5M7.5 12.5h9M7.5 16h6"/>',
  play: '<path d="M8 5.5v13l10.5-6.5z"/>',
  restart: '<path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3L4.5 9"/><path d="M4.5 4.5V9H9"/>',
  expand: '<path d="M4.5 9V4.5H9M15 4.5h4.5V9M19.5 15v4.5H15M9 19.5H4.5V15"/>',
  arrow: '<path d="M5 12h13M13 7l5 5-5 5"/>',
};
const icon = (name, cls = "") => `<svg${cls ? ` class="${cls}"` : ""} viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

const STATUS_LABEL = { live: "Oficial", prop: "Em proposta", draft: "Rascunho", done: "Aprovada" };
const TAGS = { new: ["new", "Nova"], change: ["change", "Mudança"], approved: ["done", "Aprovada"], live: ["live", "Oficial"] };
const PAGE_NAMES = { Screens: "Telas" };
const PEOPLE = { claude: "Claude", you: "Você" };
const ZOOM_STEPS = [0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];
const ZOOM_MIN = 0.1;
const ZOOM_MAX = 4;
const DRAG_SLOP = 4;
const LABEL_MIN_SCALE = 0.32;
const HEAD_SPACE = 44;
const DEVICE_LABEL = { phone: "Celular", tablet: "Tablet", desktop: "Computador" };
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");
const phoneQuery = matchMedia("(max-width: 760px)");

const el = {
  left: $("#left"),
  right: $("#right"),
  productBtn: $("#product-btn"),
  productName: $("#product-name"),
  tabs: [...document.querySelectorAll(".left-tabs [role=tab]")],
  badge: $("#review-badge"),
  tabScreens: $("#tab-screens"),
  tabReview: $("#tab-review"),
  tabParts: $("#tab-parts"),
  pageList: $("#page-list"),
  pageCount: $("#page-count"),
  search: $("#search"),
  filterBtn: $("#filter-btn"),
  filterOn: $("#filter-on"),
  chips: $("#chips"),
  layers: $("#layers"),
  reviewBar: $("#review-bar"),
  canvas: $("#canvas"),
  tools: [...document.querySelectorAll(".tool[data-tool]")],
  links: $("#links"),
  zoomFit: $("#zoom-fit"),
  sideTabs: [...document.querySelectorAll(".side-tabs [role=tab]")],
  flowCount: $("#flow-count"),
  player: $("#player"),
  present: $("#present-btn"),
  share: $("#share-btn"),
  rightClose: $("#right-close"),
  rightBody: $("#right-body"),
  menu: $("#menu"),
  pop: $("#filter-pop"),
  lightbox: $("#lightbox"),
  toast: $("#toast"),
};

const state = {
  product: "",
  products: [],
  data: null,
  tab: "screens",
  page: null,
  query: "",
  status: "all",
  device: "all",
  review: null,
  showOfficial: false,
  selected: null,
  part: null,
  panel: null,
  approvals: new Map(),
  archivedLocal: new Map(),
  restored: new Set(),
  comments: new Map(),
  folded: new Set(),
  groupsOpen: new Set(),
  historyAll: false,
  view: { x: 32, y: 28, scale: 1 },
  worldWidth: 0,
  tool: "move",
  lightbox: null,
  side: "details",
  flow: null,
  play: null,
};

let pendingPlay = null;

let index = { screens: new Map(), sections: new Map(), proposals: new Map(), notes: new Map(), order: new Map() };

function buildIndex(data) {
  const order = new Map();
  let position = 0;
  for (const section of data.project.sections) for (const id of section.screens) order.set(id, position++);
  const notes = new Map();
  for (const note of data.notes ?? []) {
    if (!notes.has(note.screen)) notes.set(note.screen, []);
    notes.get(note.screen).push(note);
  }
  index = {
    screens: new Map(data.screens.map((screen) => [screen.id, screen])),
    sections: new Map(data.project.sections.map((section) => [section.id, section])),
    proposals: new Map(data.proposals.map((proposal) => [proposal.id, proposal])),
    notes,
    order,
  };
}

function person(login) {
  return PEOPLE[login] ?? login ?? "Alguém";
}

function ago(iso) {
  const time = Date.parse(iso);
  if (!time) return "";
  const minutes = Math.round((Date.now() - time) / 60000);
  if (minutes < 1) return "agora";
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.round(hours / 24);
  if (days === 1) return "ontem";
  if (days < 7) return `há ${days} dias`;
  return new Date(time).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
}

function plural(count, one, many) {
  if (count === 0) return `nenhuma ${one}`;
  if (count === 1) return `1 ${one}`;
  return `${count} ${many}`;
}

function bar(done, total) {
  const width = total ? Math.round((done / total) * 100) : 0;
  return `<span class="bar" aria-hidden="true"><i style="width:${width}%"></i></span>`;
}

function tagHtml(kind) {
  if (kind === "new") return "";
  const [cls, label] = TAGS[kind];
  return `<span class="tag ${cls}">${label}</span>`;
}

function humanize(id) {
  const words = String(id).split("-").map((word) => (word === state.product ? word.toUpperCase() : word));
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const thumbUrl = (id, version) => `/${state.product}/api/screens/${encodeURIComponent(id)}/v${version}.thumb.webp`;
const imageUrl = (id, version) => `/${state.product}/api/screens/${encodeURIComponent(id)}/v${version}.png`;
const liveUrl = (id, version) => `/${state.product}/api/screens/${encodeURIComponent(id)}/v${version}.html`;

function pages() {
  const list = state.data.project.pages;
  if (list?.length) return list;
  return [{ id: "telas", name: "Telas", sections: state.data.project.sections.map((section) => section.id) }];
}

function currentPage() {
  const list = pages();
  return list.find((page) => page.id === state.page) ?? list.find((page) => page.kind !== "board") ?? list[0];
}

const pageLabel = (page) => PAGE_NAMES[page.name] ?? page.name;

function sectionScreens(section) {
  return section.screens.map((id) => index.screens.get(id)).filter(Boolean);
}

function pageScreens(page) {
  return (page.sections ?? []).flatMap((id) => {
    const section = index.sections.get(id);
    return section ? sectionScreens(section) : [];
  });
}

const approvalKey = (proposalId, screenId) => `${proposalId}:${screenId}`;

function approvedIn(proposal, screenId) {
  return Boolean(proposal.approved?.[screenId]) || state.approvals.has(approvalKey(proposal.id, screenId));
}

function officialOf(screen) {
  for (const approval of state.approvals.values()) if (approval.screen === screen.id) return approval.version;
  return screen.official ?? null;
}

function proposalState(proposal) {
  if (state.archivedLocal.has(proposal.id)) return "archived";
  if (state.restored.has(proposal.id)) return "open";
  return proposal.status;
}

const canAct = (proposal) => proposalState(proposal) === "open";

function itemsOf(proposal) {
  return Object.entries(proposal.screens ?? {})
    .map(([id, version]) => ({ screen: index.screens.get(id), version }))
    .filter((item) => item.screen)
    .map((item) => {
      let kind = "new";
      if (approvedIn(proposal, item.screen.id) || item.screen.official === item.version) kind = "approved";
      else if (item.screen.official) kind = "change";
      return { ...item, kind };
    })
    .sort((a, b) => (index.order.get(a.screen.id) ?? 0) - (index.order.get(b.screen.id) ?? 0));
}

const pendingItems = (proposal) => itemsOf(proposal).filter((item) => item.kind !== "approved");

function proposalEvents(proposal) {
  const events = [{ kind: "opened", at: proposal.createdAt, by: proposal.createdBy }];
  for (const id of Object.keys(proposal.screens ?? {})) {
    const screen = index.screens.get(id);
    for (const version of screen?.versions ?? []) {
      if (version.proposal === proposal.id) events.push({ kind: "drawn", at: version.at, by: version.by, screen: id });
    }
  }
  for (const [id, approval] of Object.entries(proposal.approved ?? {})) events.push({ kind: "approved", at: approval.at, by: approval.by, screen: id });
  for (const approval of state.approvals.values()) {
    if (approval.proposal === proposal.id) events.push({ kind: "approved", at: approval.at, by: "you", screen: approval.screen });
  }
  if (proposal.archived && typeof proposal.archived === "object" && proposal.archived.at) events.push({ kind: "archived", at: proposal.archived.at, by: proposal.archived.by });
  if (state.archivedLocal.has(proposal.id)) events.push({ kind: "archived", at: state.archivedLocal.get(proposal.id), by: "you" });
  return events.filter((event) => event.at).sort((a, b) => b.at.localeCompare(a.at));
}

function groupEvents(events) {
  const groups = [];
  for (const event of events) {
    const last = groups.at(-1);
    const joinable = last && last.kind === event.kind && last.by === event.by && (event.kind === "drawn" || event.kind === "approved");
    if (joinable && Date.parse(last.first) - Date.parse(event.at) < 12 * 3600e3) {
      if (!last.screens.includes(event.screen)) last.screens.push(event.screen);
      last.first = event.at;
      continue;
    }
    groups.push({ ...event, screens: event.screen ? [event.screen] : [], first: event.at });
  }
  return groups;
}

function eventText(event) {
  const count = event.screens.length;
  const single = count === 1 ? index.screens.get(event.screens[0])?.name : null;
  if (event.kind === "opened") return "Abriu a proposta";
  if (event.kind === "archived") return "Arquivou a proposta";
  if (event.kind === "drawn") return single ? `Desenhou ${single}` : `Desenhou ${count} telas`;
  return single ? `Aprovou ${single}` : `Aprovou ${count} telas`;
}

function latestAt(proposal) {
  return proposalEvents(proposal)[0]?.at ?? proposal.createdAt ?? "";
}

function openProposals() {
  return state.data.proposals.filter(canAct).sort((a, b) => latestAt(b).localeCompare(latestAt(a)));
}

function pendingProposal(screen) {
  for (const proposal of openProposals()) {
    const version = proposal.screens?.[screen.id];
    if (version && !approvedIn(proposal, screen.id) && version !== officialOf(screen)) return { proposal, version };
  }
  return null;
}

function statusOf(screen) {
  if (pendingProposal(screen)) return "prop";
  return officialOf(screen) ? "live" : "draft";
}

function versionMeta(screen, version) {
  return screen.versions.find((entry) => entry.v === version) ?? screen.versions.at(-1) ?? { width: 1280, height: 800 };
}

function shownVersion(screen) {
  return officialOf(screen) ?? screen.versions.at(-1)?.v ?? 1;
}

function filtering() {
  return Boolean(state.query.trim()) || state.status !== "all" || state.device !== "all";
}

function matches(screen) {
  const query = state.query.trim().toLowerCase();
  if (query && !`${screen.number ?? ""} ${screen.name} ${screen.route ?? ""}`.toLowerCase().includes(query)) return false;
  if (state.status !== "all" && statusOf(screen) !== state.status) return false;
  if (state.device !== "all") {
    const phone = versionMeta(screen, shownVersion(screen)).width < 600;
    if ((state.device === "phone") !== phone) return false;
  }
  return true;
}

function renderHead() {
  const product = state.products.find((entry) => entry.id === state.product);
  const name = product?.name ?? state.product;
  el.productName.textContent = name;
  document.title = `${name} · Screenbook`;
}

function renderTabs() {
  for (const tab of el.tabs) tab.setAttribute("aria-selected", String(tab.dataset.tab === state.tab));
  el.tabScreens.hidden = state.tab !== "screens";
  el.tabReview.hidden = state.tab !== "review";
  el.tabParts.hidden = state.tab !== "parts";
  const waiting = openProposals().filter((proposal) => pendingItems(proposal).length).length;
  el.badge.hidden = !waiting;
  el.badge.textContent = String(waiting);
  el.badge.setAttribute("aria-label", `${waiting} esperando decisão`);
}

function rowHtml(screen) {
  const status = statusOf(screen);
  const on = state.selected === screen.id ? " on" : "";
  return `<button type="button" class="row${on}" data-id="${esc(screen.id)}" title="${esc(STATUS_LABEL[status])}"><i class="dot ${status}"></i><span class="sr">${esc(STATUS_LABEL[status])}: </span><span class="name">${esc(screen.name)}</span><span class="num">${esc(screen.number ?? "")}</span></button>`;
}

function renderPages() {
  const current = currentPage();
  el.pageList.innerHTML = pages()
    .map((page) => {
      const board = page.kind === "board";
      const on = page.id === current.id;
      return `<button type="button" class="page-row${on ? " on" : ""}" data-page="${esc(page.id)}"${on ? ' aria-current="page"' : ""}>${icon(board ? "board" : "grid")}<span class="name">${esc(pageLabel(page))}</span><span class="count">${board ? "" : pageScreens(page).length}</span></button>`;
    })
    .join("");
}

function renderLayers() {
  const page = currentPage();
  const all = pageScreens(page);
  el.pageCount.textContent = page.kind === "board" ? "" : String(all.length);
  el.search.disabled = page.kind === "board";
  if (page.kind === "board") {
    el.layers.innerHTML = `<p class="empty"><b>Página de quadro</b>Quadros abrem na versão atual. Este protótipo cobre as telas e a revisão.</p>`;
    return;
  }
  const active = filtering();
  let html = "";
  let shown = 0;
  for (const id of page.sections) {
    const section = index.sections.get(id);
    if (!section) continue;
    const screens = sectionScreens(section);
    const visible = screens.filter(matches);
    if (active && !visible.length) continue;
    shown += visible.length;
    const open = active || !state.folded.has(id);
    html += `<div class="sec"><button type="button" class="sec-row" data-section="${esc(id)}" aria-expanded="${open}">${icon("fold", "fold")}${icon("section", "sec-icon")}<span class="name">${esc(section.name)}</span><span class="count">${active ? visible.length : screens.length}</span></button>${open ? visible.map(rowHtml).join("") : ""}</div>`;
  }
  if (active && !shown) {
    html = `<div class="empty"><b>Nenhuma tela com esse filtro</b>Tente outra palavra ou limpe os filtros.<br><button type="button" class="btn" data-clear>Limpar filtros</button></div>`;
  }
  el.layers.innerHTML = html;
}

function renderChips() {
  const chips = [];
  if (state.status !== "all") chips.push(["status", STATUS_LABEL[state.status], state.status]);
  if (state.device !== "all") chips.push(["device", state.device === "phone" ? "Celular" : "Computador", null]);
  el.chips.hidden = !chips.length;
  el.filterOn.hidden = !chips.length;
  el.chips.innerHTML = chips
    .map(([key, label, dot]) => `<span class="chip">${dot ? `<i class="dot ${dot}"></i>` : ""}${esc(label)}<button type="button" data-unchip="${key}" aria-label="Tirar o filtro ${esc(label)}">${icon("close")}</button></span>`)
    .join("");
}

function inboxItem(proposal) {
  const items = itemsOf(proposal);
  const done = items.filter((item) => item.kind === "approved").length;
  const status = proposalState(proposal);
  const dot = status === "archived" ? "" : done < items.length && status === "open" ? "prop" : "done";
  const progress = status === "archived" ? "Arquivada" : `${bar(done, items.length)}${done} de ${items.length}`;
  return `<button type="button" class="item" data-proposal="${esc(proposal.id)}"><i class="dot ${dot}"></i><span class="title">${esc(proposal.title)}</span><span class="meta">${progress} · ${esc(ago(latestAt(proposal)))}</span></button>`;
}

function foldGroup(key, title, list) {
  if (!list.length) return "";
  const open = state.groupsOpen.has(key);
  return `<button type="button" class="group-title fold-title" data-group="${key}" aria-expanded="${open}">${icon("fold", "fold")}${title}<span class="count">${list.length}</span></button>${open ? `<div class="inbox">${list.map(inboxItem).join("")}</div>` : ""}`;
}

function renderReviewTab() {
  if (state.review) return renderChecklist();
  const byLatest = (a, b) => latestAt(b).localeCompare(latestAt(a));
  const waiting = [];
  const finished = [];
  const archived = [];
  for (const proposal of state.data.proposals) {
    const status = proposalState(proposal);
    if (status === "archived") archived.push(proposal);
    else if (status === "open" && pendingItems(proposal).length) waiting.push(proposal);
    else finished.push(proposal);
  }
  waiting.sort(byLatest);
  finished.sort(byLatest);
  archived.sort(byLatest);
  el.tabReview.innerHTML = `
    <div class="group-title">Menções<span class="count">0</span></div>
    <p class="empty compact">Ninguém marcou você.</p>
    <div class="group-title">Esperando decisão<span class="count">${waiting.length}</span></div>
    ${waiting.length ? `<div class="inbox">${waiting.map(inboxItem).join("")}</div>` : `<p class="empty compact">Nenhuma proposta esperando.</p>`}
    ${foldGroup("finished", "Concluídas", finished)}
    ${foldGroup("archived", "Arquivadas", archived)}`;
}

function checkHtml(item) {
  const done = item.kind === "approved";
  const on = state.selected === item.screen.id ? " on" : "";
  return `<button type="button" class="check${done ? " done" : ""}${on}" data-id="${esc(item.screen.id)}"><span class="state${done ? " done" : ""}">${done ? icon("check") : ""}</span><span class="num">${esc(item.screen.number ?? "")}</span><span class="name">${esc(item.screen.name)}</span>${done ? "" : tagHtml(item.kind)}</button>`;
}

function renderChecklist() {
  const proposal = index.proposals.get(state.review);
  const items = itemsOf(proposal);
  const waiting = items.filter((item) => item.kind !== "approved");
  const done = items.filter((item) => item.kind === "approved");
  el.tabReview.innerHTML = `
    <button type="button" class="back" data-action="exit-review">${icon("back")}Todas as propostas</button>
    <div class="group-title">Esperando<span class="count">${waiting.length}</span></div>
    ${waiting.length ? `<div class="inbox">${waiting.map(checkHtml).join("")}</div>` : `<p class="empty compact">Tudo aprovado.</p>`}
    ${done.length ? `<div class="group-title">Aprovadas<span class="count">${done.length}</span></div><div class="inbox">${done.map(checkHtml).join("")}</div>` : ""}`;
}

function renderPartsTab() {
  const parts = state.data.components ?? [];
  if (!parts.length) {
    el.tabParts.innerHTML = `<p class="empty"><b>Nenhuma peça</b>Peças são pedaços de tela que se repetem, como um menu.</p>`;
    return;
  }
  el.tabParts.innerHTML = `<div class="group-title">Peças<span class="count">${parts.length}</span></div><div class="inbox">${parts
    .map((part) => {
      const on = state.part === part.id ? " on" : "";
      const outdated = part.outdated ? ` · ${part.outdated} desatualizadas` : "";
      return `<button type="button" class="item part${on}" data-part="${esc(part.id)}">${icon("part")}<span class="title">${esc(humanize(part.id))}</span><span class="meta">v${part.latest} · usada em ${plural(part.screens, "tela", "telas")}${outdated}</span></button>`;
    })
    .join("")}</div>`;
}

function renderLeft() {
  renderTabs();
  if (state.tab === "screens") {
    renderPages();
    renderLayers();
    renderChips();
  }
  if (state.tab === "review") renderReviewTab();
  if (state.tab === "parts") renderPartsTab();
}

function cardHtml(screen, version, { status, tag, dim } = {}) {
  const meta = versionMeta(screen, version);
  const classes = ["card", meta.width < 600 && "phone", dim && "dim", state.selected === screen.id && "on"].filter(Boolean).join(" ");
  const label = `${status ? `<i class="dot ${status}"></i><span class="sr">${STATUS_LABEL[status]}: </span>` : ""}<span class="num">${esc(screen.number ?? "")}</span><span class="name">${esc(screen.name)}</span>`;
  const flow = dim ? null : flowIndex.starts.get(screen.id);
  const pill = flow ? `<span class="flow-pill" data-play-flow="${esc(flow.id)}" title="${esc(flow.name)} começa aqui. Clique para testar.">${icon("play")}<span>${esc(flow.name)}</span></span>` : "";
  return `<button type="button" class="${classes}" data-id="${esc(screen.id)}" title="${esc(screen.name)}" style="--ratio:${meta.width}/${meta.height}"><span class="label">${label}</span><span class="frame"><img src="${thumbUrl(screen.id, version)}" data-full="${imageUrl(screen.id, version)}" alt="" loading="lazy" decoding="async" draggable="false" width="${meta.width}" height="${meta.height}">${tag ? tagHtml(tag) : ""}${pill}</span></button>`;
}

function sectionHtml(section, cards, count) {
  return `<section class="section" data-section="${esc(section.id)}"><h3 class="section-head">${esc(section.name)}<span class="count">${count}</span></h3><div class="cards">${cards.join("")}</div></section>`;
}

function paintCanvas(html) {
  el.canvas.innerHTML = `<div class="world"${state.worldWidth ? ` style="width:${state.worldWidth}px"` : ""}>${html}</div>`;
  applyView();
}

function renderCanvas() {
  el.canvas.classList.toggle("commenting", state.tool === "comment");
  if (state.review) renderReviewCanvas();
  else renderPageCanvas();
  measureFlow();
}

function renderPageCanvas() {
  const page = currentPage();
  if (page.kind === "board") {
    el.canvas.innerHTML = `<div class="canvas-empty"><b>${esc(page.name)}</b><p>Quadros ainda abrem só na versão atual.</p><a class="btn" href="/${esc(state.product)}/">Abrir na versão atual</a></div>`;
    return;
  }
  paintCanvas(page.sections
    .map((id) => {
      const section = index.sections.get(id);
      const screens = section ? sectionScreens(section) : [];
      if (!screens.length) return "";
      return sectionHtml(section, screens.map((screen) => cardHtml(screen, shownVersion(screen), { status: statusOf(screen) })), screens.length);
    })
    .join(""));
}

function renderReviewCanvas() {
  const proposal = index.proposals.get(state.review);
  const items = itemsOf(proposal);
  const bySection = new Map();
  for (const item of items) {
    if (!bySection.has(item.screen.section)) bySection.set(item.screen.section, []);
    bySection.get(item.screen.section).push(item);
  }
  const html = state.data.project.sections
    .filter((section) => bySection.has(section.id))
    .map((section) => {
      const own = bySection.get(section.id);
      const cards = own.map((item) => cardHtml(item.screen, item.version, { tag: item.kind }));
      if (state.showOfficial) {
        const ids = new Set(own.map((item) => item.screen.id));
        for (const screen of sectionScreens(section)) {
          const official = officialOf(screen);
          if (official && !ids.has(screen.id)) cards.push(cardHtml(screen, official, { dim: true, tag: "live" }));
        }
      }
      return sectionHtml(section, cards, own.length);
    })
    .join("");
  if (html) paintCanvas(html);
  else el.canvas.innerHTML = `<div class="canvas-empty"><b>Proposta sem telas</b><p>Ninguém desenhou uma tela nesta proposta ainda.</p></div>`;
}

function renderReviewBar() {
  if (!state.review) {
    el.reviewBar.hidden = true;
    el.share.classList.add("primary");
    return;
  }
  const proposal = index.proposals.get(state.review);
  const items = itemsOf(proposal);
  const done = items.filter((item) => item.kind === "approved").length;
  const left = items.length - done;
  const status = proposalState(proposal);
  let action = `<button type="button" class="btn rb-approve" disabled>Tudo aprovado</button>`;
  if (status === "archived") action = `<button type="button" class="btn rb-approve" data-action="restore">Restaurar proposta</button>`;
  else if (status === "open" && left) action = `<button type="button" class="btn primary rb-approve" data-action="approve-all">Aprovar ${plural(left, "tela", "telas")}</button>`;
  el.share.classList.toggle("primary", !(status === "open" && left));
  el.reviewBar.hidden = false;
  el.reviewBar.innerHTML = `
    <button type="button" class="icon back-btn" data-action="exit-review" aria-label="Voltar para as propostas">${icon("back")}</button>
    <div class="rb-title"><i class="dot ${status === "archived" ? "" : left ? "prop" : "done"}"></i><b title="${esc(proposal.title)}">${esc(proposal.title)}</b></div>
    <div class="rb-progress">${bar(done, items.length)}${done} de ${items.length} ${items.length === 1 ? "aprovada" : "aprovadas"}</div>
    <button type="button" class="switch" role="switch" aria-checked="${state.showOfficial}" data-action="toggle-official"><i></i>Mostrar oficiais</button>
    <button type="button" class="icon rb-more" data-action="review-more" aria-haspopup="menu" aria-expanded="false" aria-label="Mais ações da proposta">${icon("more")}</button>
    ${action}`;
}

function timelineHtml(groups, { withTitle = false } = {}) {
  return `<ol class="timeline">${groups
    .map((group) => {
      const title = withTitle ? `<span class="w">${esc(group.proposal.title)}</span>` : "";
      const text = `<span class="${withTitle ? "s" : "t"}">${esc(eventText(group))}</span>`;
      const meta = `<span class="m">${esc(person(group.by))} · ${esc(ago(group.at))}</span>`;
      if (withTitle) return `<li><button type="button" class="ev" data-proposal="${esc(group.proposal.id)}">${title}${text}${meta}</button></li>`;
      if (group.screens.length === 1 && index.screens.has(group.screens[0])) return `<li><button type="button" class="ev" data-id="${esc(group.screens[0])}">${text}${meta}</button></li>`;
      return `<li><div class="ev">${text}${meta}</div></li>`;
    })
    .join("")}</ol>`;
}

function overviewPanel() {
  const page = currentPage();
  if (page.kind === "board") return `<div class="panel"><h2>${esc(page.name)}</h2><p class="muted">Página de quadro.</p></div>`;
  const counts = { live: 0, prop: 0, draft: 0 };
  for (const screen of pageScreens(page)) counts[statusOf(screen)]++;
  const stat = (key) => `<button type="button" class="stat${state.status === key ? " on" : ""}" data-status-pick="${key}"><i class="dot ${key}"></i><span>${STATUS_LABEL[key]}</span><span class="count">${counts[key]}</span></button>`;
  const recent = state.data.proposals
    .filter((proposal) => proposalState(proposal) !== "archived")
    .map((proposal) => ({ proposal, group: groupEvents(proposalEvents(proposal))[0] }))
    .filter((entry) => entry.group)
    .sort((a, b) => b.group.at.localeCompare(a.group.at))
    .slice(0, 6)
    .map((entry) => ({ ...entry.group, proposal: entry.proposal }));
  const stats = `<div class="panel"><div class="panel-title">${esc(pageLabel(page))}</div><div class="stats">${stat("live")}${stat("prop")}${counts.draft ? stat("draft") : ""}</div></div>`;
  if (state.tab === "review") return stats;
  return `
    ${stats}
    <div class="panel"><div class="panel-title">Atividade recente</div>${recent.length ? timelineHtml(recent, { withTitle: true }) : `<p class="muted">Nada aconteceu ainda.</p>`}<button type="button" class="link" data-action="go-review">Ver todas as propostas</button></div>`;
}

function proposalPanel(proposal) {
  const items = itemsOf(proposal);
  const count = (kind) => items.filter((item) => item.kind === kind).length;
  const groups = groupEvents(proposalEvents(proposal));
  const visible = state.historyAll ? groups : groups.slice(0, 6);
  const status = proposalState(proposal);
  const statusText = status === "archived" ? "Arquivada" : status === "open" ? "Aberta" : "Concluída";
  return `
    <div class="panel"><h2>${esc(proposal.title)}</h2><p class="muted">${statusText} por ${esc(person(proposal.createdBy))} · ${esc(ago(proposal.createdAt))}</p>
      <dl class="kv">${["new", "change", "approved"].filter((kind) => count(kind)).map((kind) => `<dt>${kindLabel(kind)}</dt><dd>${count(kind)}</dd>`).join("")}</dl></div>
    <div class="panel"><div class="panel-title">Histórico<span class="count">${groups.length}</span></div>${timelineHtml(visible)}${groups.length > visible.length ? `<button type="button" class="link" data-action="history-all">Ver tudo</button>` : ""}</div>`;
}

function kindLabel(kind) {
  if (kind === "new") return "Telas novas";
  if (kind === "change") return `${tagHtml("change")} mexem numa oficial`;
  return `${tagHtml("approved")}`;
}

function partPanel(part) {
  return `
    <div class="panel"><h2>${esc(humanize(part.id))}</h2><p class="muted">Peça · v${part.latest}</p>
      <dl class="kv"><dt>Telas que usam</dt><dd>${part.screens}</dd><dt>Na versão atual</dt><dd>${part.following}</dd><dt>Desatualizadas</dt><dd>${part.outdated}</dd></dl>
      <a class="link" href="/${esc(state.product)}/">Abrir na versão atual</a></div>`;
}

function shortcutsPanel() {
  const rows = [
    ["/", "Buscar tela"],
    ["J", "Próxima tela"],
    ["K", "Tela anterior"],
    ["Ctrl roda", "Zoom no ponto do mouse (ou pinça no trackpad)"],
    ["Arrastar", "Mover o canvas (ou roda do mouse)"],
    ["+  −", "Ampliar e reduzir"],
    ["Shift 1", "Ver tudo"],
    ["Shift 2", "Ver a tela escolhida"],
    ["Shift 0", "Zoom em 100%"],
    ["R", "Recomeçar, dentro do protótipo"],
    ["F", "Tela cheia, dentro do protótipo"],
    ["Esc", "Fechar ou desmarcar"],
    ["?", "Mostrar estes atalhos"],
  ];
  return `<div class="panel"><div class="panel-title">Atalhos de teclado<button type="button" class="icon small" data-action="close-panel" aria-label="Fechar atalhos">${icon("close")}</button></div><div class="shortcuts">${rows.map(([key, text]) => `<kbd>${key}</kbd><span>${text}</span>`).join("")}</div></div>`;
}

function screenContext(screen) {
  const proposal = state.review ? index.proposals.get(state.review) : null;
  if (proposal?.screens?.[screen.id]) {
    const item = itemsOf(proposal).find((entry) => entry.screen.id === screen.id);
    return { proposal, item, version: item.version };
  }
  return { proposal: null, item: null, version: shownVersion(screen) };
}

function screenPanel(screen) {
  const { proposal, item, version } = screenContext(screen);
  const official = officialOf(screen);
  const pending = item ? null : pendingProposal(screen);
  let status;
  if (item?.kind === "approved") status = `<i class="dot done"></i>Aprovada · v${version}`;
  else if (item?.kind === "change") status = `<i class="dot prop"></i>Mudança · v${screen.official} vira v${version}`;
  else if (item) status = `<i class="dot prop"></i>Nova · v${version}`;
  else if (pending && official) status = `<i class="dot prop"></i>Oficial v${official} · v${pending.version} em proposta`;
  else if (pending) status = `<i class="dot prop"></i>Em proposta · v${pending.version}`;
  else if (official) status = `<i class="dot live"></i>Oficial · v${official}`;
  else status = `<i class="dot draft"></i>Rascunho · v${version}`;

  const actions = [];
  if (item && item.kind !== "approved" && canAct(proposal)) actions.push(`<button type="button" class="btn block" data-action="approve-one">Aprovar tela</button>`);
  if (item && item.kind === "approved" && state.approvals.has(approvalKey(proposal.id, screen.id))) actions.push(`<button type="button" class="btn block ghost" data-action="undo-one">Desfazer aprovação</button>`);
  if (item?.kind === "change") actions.push(`<button type="button" class="btn block" data-action="compare">Comparar com a oficial</button>`);
  if (pending) actions.push(`<button type="button" class="btn block" data-action="go-proposal" data-proposal="${esc(pending.proposal.id)}">Ver mudança proposta</button>`);

  const notes = (index.notes.get(screen.id) ?? []).filter((note) => note.version == null || note.version === version);
  const notesHtml = notes
    .map((note) => {
      const [first, ...rest] = String(note.text ?? "").replace(/\*\*/g, "").split("\n");
      return `<div class="note">${note.category ? `<span class="cat">${esc(note.category)}</span>` : ""}<p><b>${esc(first)}</b>${rest.length ? `\n${esc(rest.join("\n"))}` : ""}</p></div>`;
    })
    .join("");
  let previous = proposal?.id ?? null;
  const versions = screen.versions
    .slice()
    .reverse()
    .map((entry) => {
      const title = entry.proposal !== previous ? index.proposals.get(entry.proposal)?.title ?? "Fora de proposta" : "";
      previous = entry.proposal;
      return `<li class="${entry.v === version ? "cur" : ""}"><span class="v">v${entry.v}</span><span class="d">${esc(person(entry.by))} · ${esc(ago(entry.at))}</span>${title ? `<span class="p">${esc(title)}</span>` : ""}</li>`;
    })
    .join("");
  const comments = (state.comments.get(screen.id) ?? []).map((comment) => `<div class="comment"><b>Você</b><span>${esc(ago(comment.at))}</span>${esc(comment.text)}</div>`).join("");
  const meta = versionMeta(screen, version);

  return `
    <div class="panel">
      <h2><span class="muted-num">${esc(screen.number ?? "")}</span>${esc(screen.name)}</h2>
      ${screen.route ? `<span class="route">${esc(screen.route)}</span>` : ""}
      <div class="status">${status}</div>
      <button type="button" class="preview" data-action="open-image" aria-label="Ver ${esc(screen.name)} em tamanho real"><img src="${thumbUrl(screen.id, version)}" alt="" width="${meta.width}" height="${meta.height}"></button>
      ${actions.length ? `<div class="actions">${actions.join("")}</div>` : ""}
    </div>
    ${notes.length ? `<div class="panel"><div class="panel-title">Notas<span class="count">${notes.length}</span></div>${notesHtml}</div>` : ""}
    <div class="panel"><div class="panel-title">Comentários<span class="count">${state.comments.get(screen.id)?.length ?? 0}</span></div>${comments}
      <form class="composer" data-screen="${esc(screen.id)}"><input name="text" autocomplete="off" placeholder="Comentar nesta tela" aria-label="Comentar nesta tela"><button type="submit" class="btn">Enviar</button></form></div>
    <div class="panel"><div class="panel-title">Versões<span class="count">${screen.versions.length}</span></div><ul class="versions">${versions}</ul></div>`;
}

function renderRight() {
  const screen = state.selected ? index.screens.get(state.selected) : null;
  const part = state.part ? (state.data.components ?? []).find((entry) => entry.id === state.part) : null;
  renderSideTabs();
  let html;
  if (state.panel === "shortcuts") html = shortcutsPanel();
  else if (state.side === "proto") html = protoPanel();
  else if (screen) html = screenPanel(screen);
  else if (state.tab === "parts" && part) html = partPanel(part);
  else if (state.review) html = proposalPanel(index.proposals.get(state.review));
  else html = overviewPanel();
  el.rightBody.innerHTML = html;
  el.right.classList.toggle("open", phoneQuery.matches && Boolean(screen || part || state.panel || (state.side === "proto" && state.flow)));
}

function markSelection() {
  for (const node of document.querySelectorAll(".card.on, .row.on, .check.on")) node.classList.remove("on");
  if (!state.selected) return;
  for (const node of document.querySelectorAll(`[data-id="${CSS.escape(state.selected)}"]`)) {
    if (node.matches(".card, .row, .check")) node.classList.add("on");
  }
}

function writeHash() {
  const params = new URLSearchParams();
  if (state.tab !== "screens") params.set("tab", state.tab);
  const firstPage = pages().find((page) => page.kind !== "board");
  if (state.page && state.page !== firstPage?.id) params.set("page", state.page);
  if (state.review) params.set("p", state.review);
  if (state.selected) params.set("s", state.selected);
  if (state.side === "proto") params.set("side", "proto");
  if (state.flow) params.set("flow", state.flow);
  if (state.play) {
    params.set("play", state.play.flow);
    if (state.play.at && state.play.at !== state.play.flow) params.set("at", state.play.at);
  }
  const hash = params.toString();
  history.replaceState(null, "", `${location.pathname}${hash ? `#${hash}` : ""}`);
}

function readHash() {
  const params = new URLSearchParams(location.hash.slice(1));
  const tab = params.get("tab");
  if (["screens", "review", "parts"].includes(tab)) state.tab = tab;
  const page = params.get("page");
  if (page && pages().some((entry) => entry.id === page)) state.page = page;
  const proposal = params.get("p");
  if (proposal && index.proposals.has(proposal)) {
    state.review = proposal;
    state.tab = "review";
  }
  const screen = params.get("s");
  if (screen && index.screens.has(screen)) state.selected = screen;
  if (params.get("side") === "proto") state.side = "proto";
  state.flow = params.get("flow");
  pendingPlay = params.get("play") ? { flow: params.get("play"), at: params.get("at") } : null;
}

let flowIndex = { list: [], byScreen: new Map(), starts: new Map(), links: [] };

function deviceOf(width) {
  if (width <= 520) return "phone";
  if (width <= 1024) return "tablet";
  return "desktop";
}

function viewportOf(meta) {
  const device = deviceOf(meta.width);
  const ratio = device === "phone" ? 2.165 : device === "tablet" ? 1.33 : 0.625;
  return { device, width: meta.width, height: Math.round(meta.width * ratio) };
}

function contextVersion(screen) {
  const proposal = state.review ? index.proposals.get(state.review) : null;
  return proposal?.screens?.[screen.id] ?? shownVersion(screen);
}

function contextIds() {
  if (state.review) return itemsOf(index.proposals.get(state.review)).map((item) => item.screen.id);
  const page = currentPage();
  return page.kind === "board" ? [] : pageScreens(page).map((screen) => screen.id);
}

function buildFlows() {
  const known = new Set(contextIds());
  const links = (state.data.flows ?? []).filter((link) => known.has(link.from) && known.has(link.to) && link.from !== link.to);
  const out = new Map();
  const incoming = new Set();
  for (const link of links) {
    if (!out.has(link.from)) out.set(link.from, []);
    out.get(link.from).push(link);
    incoming.add(link.to);
  }
  const rank = (id) => index.order.get(id) ?? 0;
  const covered = new Set();
  const list = [];
  const add = (start) => {
    const screens = [start];
    for (let at = 0; at < screens.length; at++) {
      for (const link of out.get(screens[at]) ?? []) if (!screens.includes(link.to)) screens.push(link.to);
    }
    for (const id of screens) covered.add(id);
    list.push({ id: start, start, screens });
  };
  const sources = [...out.keys()].sort((a, b) => rank(a) - rank(b));
  for (const id of sources) if (!incoming.has(id)) add(id);
  for (const id of sources) if (!covered.has(id)) add(id);
  const byScreen = new Map();
  list.forEach((flow, position) => {
    flow.name = `Fluxo ${position + 1}`;
    flow.links = links.filter((link) => flow.screens.includes(link.from));
    flow.devices = [...new Set(flow.screens.map((id) => deviceOf(versionMeta(index.screens.get(id), contextVersion(index.screens.get(id))).width)))];
    for (const id of flow.screens) {
      if (!byScreen.has(id)) byScreen.set(id, []);
      byScreen.get(id).push(flow);
    }
  });
  flowIndex = { list, byScreen, starts: new Map(list.map((flow) => [flow.start, flow])), links };
}

const flowById = (id) => flowIndex.list.find((flow) => flow.id === id) ?? null;

function activeFlow() {
  const chosen = flowById(state.flow);
  if (chosen && (!state.selected || chosen.screens.includes(state.selected))) return chosen;
  if (state.selected) return flowIndex.byScreen.get(state.selected)?.[0] ?? null;
  return chosen;
}

let linkBoxes = new Map();

function frameBox(frame) {
  const area = el.canvas.getBoundingClientRect();
  const box = frame.getBoundingClientRect();
  const { x, y, scale } = state.view;
  return { left: (box.left - area.left - x) / scale, top: (box.top - area.top - y) / scale, width: box.width / scale, height: box.height / scale };
}

function measureFlow() {
  linkBoxes = new Map();
  const flow = state.side === "proto" ? activeFlow() : null;
  for (const card of el.canvas.querySelectorAll(".card")) card.classList.toggle("out", Boolean(flow) && !flow.screens.includes(card.dataset.id));
  if (flow) {
    for (const id of flow.screens) {
      const frame = cardOf(id)?.querySelector(".frame");
      if (frame) linkBoxes.set(id, frameBox(frame));
    }
  }
  drawLinks();
}

function connector(from, to) {
  const right = to.left >= from.left + from.width;
  const left = to.left + to.width <= from.left;
  if (right || left) {
    const start = { x: right ? from.left + from.width : from.left, y: from.top + Math.min(from.height / 2, 120) };
    const end = { x: right ? to.left : to.left + to.width, y: to.top + Math.min(to.height / 2, 120) };
    const bend = Math.max(36, Math.abs(end.x - start.x) / 2) * (right ? 1 : -1);
    return { start, end, d: `M${start.x} ${start.y}C${start.x + bend} ${start.y} ${end.x - bend} ${end.y} ${end.x} ${end.y}`, dir: { x: right ? 1 : -1, y: 0 } };
  }
  const down = to.top >= from.top + from.height;
  const start = { x: from.left + from.width / 2, y: down ? from.top + from.height : from.top };
  const end = { x: to.left + to.width / 2, y: down ? to.top : to.top + to.height };
  const bend = Math.max(36, Math.abs(end.y - start.y) / 2) * (down ? 1 : -1);
  return { start, end, d: `M${start.x} ${start.y}C${start.x} ${start.y + bend} ${end.x} ${end.y - bend} ${end.x} ${end.y}`, dir: { x: 0, y: down ? 1 : -1 } };
}

function drawLinks() {
  const flow = linkBoxes.size ? activeFlow() : null;
  el.links.style.top = `${el.canvas.offsetTop}px`;
  el.links.style.height = `${el.canvas.clientHeight}px`;
  if (!flow) {
    if (el.links.firstChild) el.links.innerHTML = "";
    return;
  }
  const { x, y, scale } = state.view;
  const screenBox = (box) => ({ left: box.left * scale + x, top: box.top * scale + y, width: box.width * scale, height: box.height * scale });
  let html = "";
  for (const link of flow.links) {
    const a = linkBoxes.get(link.from);
    const b = linkBoxes.get(link.to);
    if (!a || !b) continue;
    const line = connector(screenBox(a), screenBox(b));
    const strong = link.from === state.selected || link.to === state.selected;
    const tip = line.end;
    const side = { x: -line.dir.y, y: line.dir.x };
    const head = `${tip.x},${tip.y} ${tip.x - line.dir.x * 8 + side.x * 4.5},${tip.y - line.dir.y * 8 + side.y * 4.5} ${tip.x - line.dir.x * 8 - side.x * 4.5},${tip.y - line.dir.y * 8 - side.y * 4.5}`;
    html += `<g class="${strong ? "strong" : ""}"><path d="${line.d}"/><circle cx="${line.start.x}" cy="${line.start.y}" r="3.5"/><polygon points="${head}"/></g>`;
  }
  el.links.innerHTML = html;
}

function renderSideTabs() {
  for (const tab of el.sideTabs) tab.setAttribute("aria-selected", String(tab.dataset.side === state.side));
  const count = flowIndex.list.length;
  el.flowCount.hidden = !count;
  el.flowCount.textContent = String(count);
}

function setSide(side) {
  closeMenus();
  state.side = side;
  state.panel = null;
  renderRight();
  measureFlow();
  writeHash();
}

function chooseFlow(id) {
  state.flow = id;
  if (id) {
    const flow = flowById(id);
    if (state.selected && !flow?.screens.includes(state.selected)) state.selected = null;
  } else state.selected = null;
  renderRight();
  markSelection();
  measureFlow();
  writeHash();
  if (id) scrollToCard(flowById(id)?.start);
}

function flowLink(flow) {
  const params = new URLSearchParams();
  if (state.review) params.set("p", state.review);
  params.set("play", flow.id);
  return `${location.origin}/app-v2/${state.product}/#${params}`;
}

function shareFlow(id) {
  const flow = flowById(id);
  if (flow) copyLink(flowLink(flow), "Link do protótipo copiado. Quem abrir já cai no protótipo.");
}

function deviceList(flow) {
  return flow.devices
    .map((device) => {
      const id = flow.screens.find((screenId) => {
        const screen = index.screens.get(screenId);
        return deviceOf(versionMeta(screen, contextVersion(screen)).width) === device;
      });
      const screen = index.screens.get(id);
      const version = contextVersion(screen);
      const view = viewportOf(versionMeta(screen, version));
      return `<div class="device-pick"><span class="mini ${device}"><span class="mini-screen"><img src="${thumbUrl(id, version)}" alt=""></span></span><span class="dp-text"><b>${DEVICE_LABEL[device]}</b><span class="muted">${view.width} × ${view.height}</span></span></div>`;
    })
    .join("");
}

function flowRow(flow) {
  const start = index.screens.get(flow.start);
  const on = activeFlow()?.id === flow.id ? " on" : "";
  return `<div class="flow-row${on}"><button type="button" class="flow-main" data-flow-pick="${esc(flow.id)}"><span class="flow-name">${esc(flow.name)}<span class="count">${flow.screens.length}</span></span><span class="flow-meta">${esc(start?.name ?? "")}</span><span class="flow-meta">${flow.devices.map((device) => DEVICE_LABEL[device]).join(" e ")}</span></button><button type="button" class="icon" data-play="${esc(flow.id)}" aria-label="Testar ${esc(flow.name)}" title="Testar">${icon("play")}</button></div>`;
}

function protoPanel() {
  const flows = flowIndex.list;
  const screen = state.selected ? index.screens.get(state.selected) : null;
  if (!flows.length) return `<div class="panel"><div class="panel-title">Fluxos</div><p class="muted">Nenhuma tela ${state.review ? "desta proposta" : "desta página"} está ligada a outra ainda.</p></div>`;
  const flow = activeFlow();
  if (!flow) {
    const lonely = screen ? `<div class="panel"><h2>${esc(screen.name)}</h2><p class="muted">Esta tela não está ligada a nenhuma outra.</p></div>` : "";
    return `${lonely}<div class="panel"><div class="panel-title">Fluxos<span class="count">${flows.length}</span></div><div class="flow-list">${flows.map(flowRow).join("")}</div></div>`;
  }
  const start = index.screens.get(flow.start);
  const from = screen && flow.screens.includes(screen.id) ? screen.id : flow.start;
  let html = `<div class="panel">
      <button type="button" class="back inline" data-action="all-flows">${icon("back")}Todos os fluxos</button>
      <h2>${esc(flow.name)}</h2><p class="muted">Começa em ${esc(start?.name ?? "")}</p>
      <div class="actions"><button type="button" class="btn primary block" data-play="${esc(flow.id)}"${from !== flow.start ? ` data-at="${esc(from)}"` : ""}>${icon("play")}${from !== flow.start ? "Testar a partir desta tela" : "Testar protótipo"}</button><button type="button" class="btn block" data-action="share-flow" data-flow="${esc(flow.id)}">Compartilhar protótipo</button></div>
    </div>
    <div class="panel"><div class="panel-title">Dispositivo</div>${deviceList(flow)}</div>`;
  return html;
}

function playFlow(id, at = null) {
  const flow = flowById(id);
  if (!flow) return toast("Este fluxo não existe nesta página.");
  closeMenus();
  if (!state.play) lastFocus = document.activeElement;
  state.play = { flow: flow.id, at: null, trail: [], flashed: false, hotspots: new Map(), frame: null, timer: 0, chrome: state.play?.chrome ?? "auto" };
  el.player.hidden = false;
  el.player.innerHTML = `<header class="pl-head">
      <button type="button" class="icon" data-pl="close" aria-label="Fechar o protótipo" title="Fechar (Esc)">${icon("close")}</button>
      <div class="pl-title"><b>${esc(flow.name)}</b><span class="pl-screen"></span></div>
      <span class="pl-paths"></span>
      <button type="button" class="icon" data-pl="back" aria-label="Voltar uma tela" title="Voltar (←)">${icon("back")}</button>
      <button type="button" class="icon" data-pl="restart" aria-label="Recomeçar o fluxo" title="Recomeçar (R)">${icon("restart")}</button>
      <span class="seg dark" role="radiogroup" aria-label="Moldura"><button type="button" role="radio" data-pl="chrome-auto" aria-checked="true">Moldura</button><button type="button" role="radio" data-pl="chrome-none" aria-checked="false">Sem</button></span>
      <button type="button" class="icon" data-pl="full" aria-label="Tela cheia" title="Tela cheia (F)">${icon("expand")}</button>
      <button type="button" class="btn primary" data-pl="share">Compartilhar</button>
    </header>
    <div class="pl-stage"><div class="device"><div class="device-bar"><i></i><i></i><i></i><span class="device-url"></span></div><div class="device-screen"></div></div></div>
    <footer class="pl-foot"><span class="pl-device"></span><span class="pl-loose"></span></footer>`;
  playerGo(at && flow.screens.includes(at) ? at : flow.start, false);
  $("[data-pl=close]", el.player).focus();
}

function playerGo(id, record = true) {
  const play = state.play;
  const screen = index.screens.get(id);
  if (!play || !screen) return;
  if (record && play.at) play.trail.push(play.at);
  play.at = id;
  const version = contextVersion(screen);
  const view = viewportOf(versionMeta(screen, version));
  const outs = flowIndex.links.filter((link) => link.from === id);
  play.hotspots = new Map();
  for (const link of outs) if (link.el && !play.hotspots.has(link.el)) play.hotspots.set(link.el, link);
  const loose = outs.filter((link) => !link.el);
  $(".pl-screen", el.player).textContent = screen.name;
  $(".pl-paths", el.player).textContent = outs.length ? plural(outs.length, "caminho", "caminhos") : "Fim do fluxo";
  $("[data-pl=back]", el.player).disabled = !play.trail.length;
  $(".pl-device", el.player).textContent = `${DEVICE_LABEL[view.device]} · ${view.width} × ${view.height}`;
  $(".pl-loose", el.player).innerHTML = loose.map((link) => `<button type="button" class="btn" data-pl-to="${esc(link.to)}">${esc(link.label || index.screens.get(link.to)?.name || link.to)}${icon("arrow")}</button>`).join("");
  const device = $(".device", el.player);
  device.className = `device ${play.chrome === "none" ? "bare" : view.device}`;
  for (const button of el.player.querySelectorAll("[data-pl^=chrome-]")) button.setAttribute("aria-checked", String(button.dataset.pl === `chrome-${play.chrome}`));
  device.style.setProperty("--vw", `${view.width}px`);
  device.style.setProperty("--vh", `${view.height}px`);
  $(".device-url", el.player).textContent = screen.route ?? "";
  const holder = $(".device-screen", el.player);
  const frame = document.createElement("iframe");
  frame.title = screen.name;
  frame.src = liveUrl(id, version);
  holder.append(frame);
  play.frame = frame;
  clearTimeout(play.timer);
  play.timer = setTimeout(() => revealFrame(frame), 1200);
  fitDevice();
  writeHash();
}

function revealFrame(frame) {
  const play = state.play;
  if (!play || play.frame !== frame || frame.classList.contains("in")) return;
  frame.classList.add("in");
  for (const old of frame.parentNode.querySelectorAll("iframe")) if (old !== frame) setTimeout(() => old.remove(), reduceMotion.matches ? 0 : 180);
}

function fitDevice() {
  const stage = $(".pl-stage", el.player);
  const device = $(".device", el.player);
  if (!stage || !device) return;
  device.style.transform = "none";
  const scale = Math.min(1, (stage.clientWidth - 48) / device.offsetWidth, (stage.clientHeight - 24) / device.offsetHeight);
  device.style.transform = `scale(${scale})`;
}

function closePlayer({ keepHash = false } = {}) {
  if (!state.play) return;
  clearTimeout(state.play.timer);
  state.play = null;
  if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
  el.player.hidden = true;
  el.player.innerHTML = "";
  if (!keepHash) writeHash();
  lastFocus?.focus?.();
}

function playerKey(key) {
  const play = state.play;
  if (!play) return;
  if (key === "Escape") return closePlayer();
  if ((key === "ArrowLeft" || key === "Backspace") && play.trail.length) return playerGo(play.trail.pop(), false);
  if (key === "r" || key === "R") {
    play.trail = [];
    return playerGo(play.flow, false);
  }
  if (key === "f" || key === "F") {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else el.player.requestFullscreen?.().catch(() => {});
  }
}

function openPendingPlay() {
  if (!pendingPlay) return;
  const { flow, at } = pendingPlay;
  pendingPlay = null;
  if (flowById(flow)) playFlow(flow, at);
}

function renderAll() {
  buildFlows();
  renderHead();
  renderLeft();
  renderReviewBar();
  renderCanvas();
  renderRight();
  markSelection();
  writeHash();
}

function worldNode() {
  return el.canvas.querySelector(".world");
}

function canvasPad() {
  return phoneQuery.matches ? { x: 16, y: 16 } : { x: 32, y: 28 };
}

function clampScale(scale) {
  return Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, scale));
}

let sharpenTimer = 0;
let viewFrame = 0;
let movingTimer = 0;

function applyView() {
  cancelAnimationFrame(viewFrame);
  viewFrame = 0;
  const { x, y, scale } = state.view;
  const world = worldNode();
  if (world) {
    world.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
    world.style.setProperty("--s", String(scale));
    world.style.setProperty("--inv", String(1 / scale));
  }
  el.canvas.classList.toggle("tiny", scale < LABEL_MIN_SCALE);
  let dot = 20 * scale;
  while (dot < 10) dot *= 2;
  while (dot > 40) dot /= 2;
  el.canvas.style.backgroundSize = `${dot}px ${dot}px`;
  el.canvas.style.backgroundPosition = `${x}px ${y}px`;
  el.zoomFit.firstChild.nodeValue = `${Math.round(scale * 100)}%`;
  drawLinks();
  clearTimeout(sharpenTimer);
  sharpenTimer = setTimeout(sharpen, 160);
}

function scheduleView() {
  el.canvas.classList.add("moving");
  clearTimeout(movingTimer);
  movingTimer = setTimeout(() => el.canvas.classList.remove("moving"), 160);
  if (!viewFrame) viewFrame = requestAnimationFrame(applyView);
}

function sharpen() {
  const area = el.canvas.getBoundingClientRect();
  for (const img of el.canvas.querySelectorAll(".card img[data-full]")) {
    const box = img.getBoundingClientRect();
    if (box.right < area.left || box.left > area.right || box.bottom < area.top || box.top > area.bottom) continue;
    if (box.width * devicePixelRatio <= img.naturalWidth * 1.1 || !img.naturalWidth) continue;
    img.src = img.dataset.full;
    img.removeAttribute("data-full");
  }
}

function resetView() {
  const pad = canvasPad();
  state.worldWidth = Math.max(330, el.canvas.clientWidth - pad.x * 2);
  const world = worldNode();
  if (world) world.style.width = `${state.worldWidth}px`;
  state.view = { x: pad.x, y: pad.y + HEAD_SPACE, scale: 1 };
  applyView();
}

function zoomAt(factor, cx = el.canvas.clientWidth / 2, cy = el.canvas.clientHeight / 2) {
  const view = state.view;
  const next = clampScale(view.scale * factor);
  view.x = cx - (cx - view.x) * (next / view.scale);
  view.y = cy - (cy - view.y) * (next / view.scale);
  view.scale = next;
  scheduleView();
}

function zoomTo(scale) {
  zoomAt(scale / state.view.scale);
}

function stepZoom(direction) {
  const scale = state.view.scale;
  const steps = direction > 0 ? ZOOM_STEPS.filter((value) => value > scale + 0.001) : ZOOM_STEPS.filter((value) => value < scale - 0.001).reverse();
  if (steps.length) zoomTo(steps[0]);
}

function fitBox(box, cap) {
  const pad = canvasPad();
  const room = { width: el.canvas.clientWidth - pad.x * 2, height: el.canvas.clientHeight - pad.y * 2 - 64 };
  if (room.width <= 0 || room.height <= 0 || !box.width || !box.height) return;
  const scale = clampScale(Math.min(cap, room.width / box.width, room.height / box.height));
  state.view = { scale, x: pad.x + (room.width - box.width * scale) / 2 - box.left * scale, y: pad.y + (room.height - box.height * scale) / 2 - box.top * scale };
  applyView();
}

function fitAll() {
  const world = worldNode();
  if (world) fitBox({ left: 0, top: -HEAD_SPACE, width: world.offsetWidth, height: world.offsetHeight + HEAD_SPACE }, 1);
}

function cardBox(card) {
  const area = el.canvas.getBoundingClientRect();
  const box = card.getBoundingClientRect();
  const { x, y, scale } = state.view;
  return { left: (box.left - area.left - x) / scale, top: (box.top - area.top - y) / scale, width: box.width / scale, height: box.height / scale };
}

function cardOf(id) {
  return id ? el.canvas.querySelector(`.card[data-id="${CSS.escape(id)}"]`) : null;
}

function fitSelected() {
  const card = cardOf(state.selected);
  if (!card) return fitAll();
  const box = cardBox(card);
  fitBox({ left: box.left - 24, top: box.top - 24, width: box.width + 48, height: box.height + 48 }, 2);
}

let glide = 0;

function glideTo(x, y) {
  cancelAnimationFrame(glide);
  const from = { x: state.view.x, y: state.view.y };
  if (reduceMotion.matches) {
    Object.assign(state.view, { x, y });
    return applyView();
  }
  const start = performance.now();
  const frame = (now) => {
    const t = Math.min(1, (now - start) / 220);
    const ease = 1 - (1 - t) ** 3;
    state.view.x = from.x + (x - from.x) * ease;
    state.view.y = from.y + (y - from.y) * ease;
    applyView();
    if (t < 1) glide = requestAnimationFrame(frame);
  };
  glide = requestAnimationFrame(frame);
}

function scrollToCard(id) {
  const card = cardOf(id);
  if (!card) return;
  const area = el.canvas.getBoundingClientRect();
  const box = card.getBoundingClientRect();
  const margin = 24;
  const inside = box.left >= area.left + margin && box.right <= area.right - margin && box.top >= area.top + margin && box.bottom <= area.bottom - 72;
  if (inside) return;
  const dx = area.left + area.width / 2 - (box.left + box.width / 2);
  const dy = area.top + (area.height - 48) / 2 - (box.top + box.height / 2);
  glideTo(state.view.x + dx, state.view.y + dy);
}

function select(id, { scroll = false, focusComposer = false } = {}) {
  state.selected = id;
  state.panel = null;
  if (id) state.part = null;
  if (id && !state.review) {
    const screen = index.screens.get(id);
    if (screen) state.folded.delete(screen.section);
    const page = pages().find((entry) => entry.sections?.includes(screen?.section));
    if (page && page.id !== currentPage().id) {
      state.page = page.id;
      buildFlows();
      renderLeft();
      renderCanvas();
    }
  }
  if (state.tab === "screens" && id && !el.layers.querySelector(`[data-id="${CSS.escape(id)}"]`)) renderLayers();
  renderRight();
  markSelection();
  measureFlow();
  writeHash();
  if (id && scroll) scrollToCard(id);
  if (focusComposer) $(".composer input", el.rightBody)?.focus();
}

function closeLeftSheet() {
  el.left.classList.remove("open");
}

function enterReview(proposalId, screenId = null) {
  closeMenus();
  state.review = proposalId;
  state.tab = "review";
  state.selected = screenId;
  state.showOfficial = false;
  state.historyAll = false;
  state.panel = null;
  closeLeftSheet();
  renderAll();
  resetView();
  if (screenId) scrollToCard(screenId);
}

function exitReview() {
  closeMenus();
  state.review = null;
  state.selected = null;
  state.showOfficial = false;
  renderAll();
}

function setTab(tab) {
  closeMenus();
  if (state.tab === tab && !state.review) return;
  state.tab = tab;
  state.review = null;
  state.selected = null;
  state.part = null;
  state.showOfficial = false;
  renderAll();
}

function approve(proposal, ids) {
  const at = new Date().toISOString();
  const added = [];
  for (const id of ids) {
    const key = approvalKey(proposal.id, id);
    if (state.approvals.has(key) || approvedIn(proposal, id)) continue;
    state.approvals.set(key, { proposal: proposal.id, screen: id, version: proposal.screens[id], at });
    added.push(key);
  }
  if (!added.length) return;
  if (ids.length === 1) {
    const next = pendingItems(proposal)[0]?.screen.id ?? null;
    state.selected = next ?? state.selected;
  }
  renderAll();
  if (ids.length === 1 && state.selected) scrollToCard(state.selected);
  toast(added.length === 1 ? "Tela aprovada" : `${added.length} telas aprovadas`, () => {
    for (const key of added) state.approvals.delete(key);
    renderAll();
  });
}

function archiveProposal(proposal) {
  state.archivedLocal.set(proposal.id, new Date().toISOString());
  state.restored.delete(proposal.id);
  exitReview();
  toast("Proposta arquivada", () => {
    state.archivedLocal.delete(proposal.id);
    renderAll();
  });
}

let toastTimer = null;
function hideToast() {
  el.toast.hidden = true;
  clearTimeout(toastTimer);
}

function toast(text, undo) {
  el.toast.innerHTML = `<span>${esc(text)}</span>${undo ? `<button type="button">Desfazer</button>` : ""}`;
  el.toast.hidden = false;
  if (undo) {
    $("button", el.toast).addEventListener("click", () => {
      undo();
      hideToast();
    });
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, 5000);
}

async function copyLink(url, text) {
  try {
    await navigator.clipboard.writeText(url);
    toast(text);
  } catch {
    toast("Não consegui copiar. Copie o endereço da barra do navegador.");
  }
}

let menuAnchor = null;
let menuItems = [];

function closeMenus() {
  if (menuAnchor) menuAnchor.setAttribute("aria-expanded", "false");
  menuAnchor = null;
  el.menu.hidden = true;
  el.pop.hidden = true;
  el.filterBtn.setAttribute("aria-expanded", "false");
}

function place(node, anchor) {
  const rect = anchor.getBoundingClientRect();
  node.style.left = "0px";
  node.style.top = "0px";
  const width = node.offsetWidth;
  const height = node.offsetHeight;
  let left = Math.min(rect.left, window.innerWidth - width - 8);
  let top = rect.bottom + 4;
  if (top + height > window.innerHeight - 8) top = Math.max(8, rect.top - height - 4);
  left = Math.max(8, left);
  node.style.left = `${left}px`;
  node.style.top = `${top}px`;
}

function openMenu(anchor, items) {
  const reopen = menuAnchor === anchor;
  closeMenus();
  if (reopen) return;
  menuAnchor = anchor;
  menuItems = items;
  anchor.setAttribute("aria-expanded", "true");
  el.menu.innerHTML = items
    .map((item, position) => {
      if (item === "-") return "<hr>";
      const checked = item.check !== undefined;
      const classes = [checked && item.check && "on", item.danger && "danger"].filter(Boolean).join(" ");
      const inner = `${checked ? icon("check", "mi-check") : ""}<span class="mi-name">${esc(item.label)}</span>${item.hint !== undefined ? `<span class="mi-hint">${esc(item.hint)}</span>` : ""}`;
      if (item.href) return `<a role="menuitem" href="${esc(item.href)}" data-i="${position}">${inner}</a>`;
      return `<button type="button" role="${checked ? "menuitemradio" : "menuitem"}"${checked ? ` aria-checked="${Boolean(item.check)}"` : ""} class="${classes}" data-i="${position}">${inner}</button>`;
    })
    .join("");
  el.menu.hidden = false;
  place(el.menu, anchor);
  $("button, a", el.menu)?.focus();
}

function productMenu() {
  const dark = document.documentElement.dataset.theme === "dark";
  const items = state.products.map((product) => ({ label: product.name, check: product.id === state.product, run: () => (location.href = `/app-v2/${product.id}/`) }));
  items.push("-");
  items.push({ label: dark ? "Tema claro" : "Tema escuro", run: () => setTheme(dark ? "light" : "dark") });
  items.push({ label: "Atalhos de teclado", hint: "?", run: () => showShortcuts() });
  items.push({ label: "Abrir na versão atual", href: `/${state.product}/` });
  openMenu(el.productBtn, items);
}

function reviewMenu(anchor) {
  const proposal = index.proposals.get(state.review);
  const link = `${location.origin}/app-v2/${state.product}/#tab=review&p=${encodeURIComponent(proposal.id)}`;
  const items = [
    { label: "Copiar link da proposta", run: () => copyLink(link, "Link copiado") },
    { label: "Abrir na versão atual", href: `/${state.product}/?proposal=${encodeURIComponent(proposal.id)}` },
  ];
  if (proposalState(proposal) !== "archived") items.push("-", { label: "Arquivar proposta", danger: true, run: () => archiveProposal(proposal) });
  openMenu(anchor, items);
}

function segHtml(key, options) {
  return options
    .map(([value, label, dot]) => `<button type="button" role="radio" aria-checked="${state[key] === value}" data-seg="${key}" data-value="${value}">${dot ? `<i class="dot ${dot}"></i>` : ""}${label}</button>`)
    .join("");
}

function renderFilterPop() {
  el.pop.innerHTML = `
    <fieldset><legend>Estado</legend><div class="seg" role="radiogroup" aria-label="Estado">${segHtml("status", [["all", "Todos"], ["live", "Oficial", "live"], ["prop", "Em proposta", "prop"]])}</div></fieldset>
    <fieldset><legend>Dispositivo</legend><div class="seg" role="radiogroup" aria-label="Dispositivo">${segHtml("device", [["all", "Todos"], ["desktop", "Computador"], ["phone", "Celular"]])}</div></fieldset>`;
}

function toggleFilterPop() {
  const open = el.pop.hidden;
  closeMenus();
  if (!open) return;
  renderFilterPop();
  el.pop.hidden = false;
  el.filterBtn.setAttribute("aria-expanded", "true");
  place(el.pop, el.filterBtn);
  $("[aria-checked=true]", el.pop)?.focus();
}

function setFilter(key, value) {
  state[key] = value;
  if (state.tab !== "screens") {
    state.tab = "screens";
    state.review = null;
    state.selected = null;
  }
  renderAll();
  if (!el.pop.hidden) renderFilterPop();
}

function clearFilters() {
  state.query = "";
  el.search.value = "";
  state.status = "all";
  state.device = "all";
  renderAll();
}

function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem("screenbook.theme", theme);
  } catch {}
}

function showShortcuts() {
  state.panel = "shortcuts";
  renderRight();
}

function zoomMenu() {
  const items = [
    { label: "Ampliar", hint: "+", run: () => stepZoom(1) },
    { label: "Reduzir", hint: "−", run: () => stepZoom(-1) },
    "-",
    { label: "Ver tudo", hint: "Shift 1", run: fitAll },
  ];
  if (state.selected) items.push({ label: "Ver a tela escolhida", hint: "Shift 2", run: fitSelected });
  items.push({ label: "Zoom em 100%", hint: "Shift 0", run: () => zoomTo(1) });
  openMenu(el.zoomFit, items);
}

function setTool(tool) {
  state.tool = tool;
  for (const button of el.tools) {
    const on = button.dataset.tool === tool;
    button.classList.toggle("on", on);
    button.setAttribute("aria-pressed", String(on));
  }
  el.canvas.classList.toggle("commenting", tool === "comment");
}

function visibleOrder() {
  if (state.review) {
    const items = itemsOf(index.proposals.get(state.review));
    return [...items.filter((item) => item.kind !== "approved"), ...items.filter((item) => item.kind === "approved")].map((item) => item.screen.id);
  }
  return [...el.canvas.querySelectorAll(".card")].map((card) => card.dataset.id);
}

function step(direction) {
  const order = visibleOrder();
  if (!order.length) return;
  const at = order.indexOf(state.selected);
  const next = at < 0 ? (direction > 0 ? 0 : order.length - 1) : Math.min(order.length - 1, Math.max(0, at + direction));
  select(order[next], { scroll: true });
}

let lastFocus = null;

function openLightbox(list, at) {
  lastFocus = document.activeElement;
  state.lightbox = { list, at, compare: null };
  renderLightbox();
}

function openCompare(screen, officialVersion, proposedVersion) {
  lastFocus = document.activeElement;
  state.lightbox = { compare: { screen, officialVersion, proposedVersion } };
  renderLightbox();
}

function closeLightbox() {
  state.lightbox = null;
  el.lightbox.hidden = true;
  el.lightbox.innerHTML = "";
  lastFocus?.focus?.();
}

function renderLightbox() {
  const box = state.lightbox;
  if (!box) return closeLightbox();
  el.lightbox.hidden = false;
  const close = `<button type="button" class="icon" data-lb="close" aria-label="Fechar">${icon("close")}</button>`;
  if (box.compare) {
    const { screen, officialVersion, proposedVersion } = box.compare;
    el.lightbox.innerHTML = `<div class="lb-head"><b>${esc(screen.name)}</b>${close}</div><div class="lb-body compare">
      <figure><figcaption>Oficial · v${officialVersion}</figcaption>${liveHtml(screen, officialVersion, `${screen.name}, versão oficial`)}</figure>
      <figure><figcaption>Proposta · v${proposedVersion}</figcaption>${liveHtml(screen, proposedVersion, `${screen.name}, versão proposta`)}</figure></div>`;
  } else {
    const current = box.list[box.at];
    const screen = index.screens.get(current.id);
    el.lightbox.innerHTML = `<div class="lb-head"><b>${esc(screen.name)}</b><span class="lb-count">${box.at + 1} de ${box.list.length}</span>
      <button type="button" class="icon" data-lb="prev" aria-label="Tela anterior"${box.at === 0 ? " disabled" : ""}>${icon("prev")}</button>
      <button type="button" class="icon" data-lb="next" aria-label="Próxima tela"${box.at === box.list.length - 1 ? " disabled" : ""}>${icon("next")}</button>${close}</div>
      <div class="lb-body"><figure>${liveHtml(screen, current.version, screen.name)}</figure></div>`;
  }
  fitLive();
  $("[data-lb=close]", el.lightbox).focus();
}

function liveHtml(screen, version, title) {
  const meta = versionMeta(screen, version);
  return `<div class="live-view" style="--w:${meta.width}px;--h:${meta.height}px" data-w="${meta.width}"><iframe src="${liveUrl(screen.id, version)}" title="${esc(title)}"></iframe></div>`;
}

function fitLive() {
  const compare = Boolean(state.lightbox?.compare);
  const room = compare && !phoneQuery.matches ? (window.innerWidth - 72) / 2 : window.innerWidth - 48;
  for (const node of el.lightbox.querySelectorAll(".live-view")) node.style.setProperty("--k", String(Math.min(1, room / Number(node.dataset.w))));
}

function presentList() {
  if (state.review) {
    const proposal = index.proposals.get(state.review);
    return visibleOrder().map((id) => ({ id, version: proposal.screens[id] }));
  }
  return visibleOrder().map((id) => ({ id, version: shownVersion(index.screens.get(id)) }));
}

function present() {
  const flow = activeFlow() ?? flowIndex.list[0];
  if (flow) return playFlow(flow.id, state.selected && flow.screens.includes(state.selected) ? state.selected : null);
  const list = presentList();
  if (!list.length) return toast("Nenhuma tela para apresentar nesta página.");
  const at = Math.max(0, list.findIndex((entry) => entry.id === state.selected));
  openLightbox(list, at);
}

function renderLoading() {
  el.layers.innerHTML = Array.from({ length: 10 }, () => `<div class="sk-row"><i class="sk"></i></div>`).join("");
  paintCanvas(`<section class="section"><div class="sk sk-head"></div><div class="cards">${Array.from({ length: 6 }, () => `<div class="card"><span class="sk sk-label"></span><span class="frame sk"></span></div>`).join("")}</div></section>`);
  resetView();
  el.rightBody.innerHTML = `<div class="panel"><div class="sk sk-head"></div><div class="sk sk-line"></div><div class="sk sk-line"></div></div>`;
}

function renderError(message, products) {
  el.layers.innerHTML = "";
  el.rightBody.innerHTML = "";
  const links = products?.length ? `<p>${products.map((product) => `<a class="link" href="/app-v2/${esc(product.id)}/">${esc(product.name)}</a>`).join(" · ")}</p>` : "";
  el.canvas.innerHTML = `<div class="canvas-empty"><b>Não consegui abrir este produto</b><p>${esc(message)}</p>${links}<button type="button" class="btn" data-action="retry">Tentar de novo</button></div>`;
}

async function load() {
  const segment = location.pathname.replace(/^\/app-v2\/?/, "").split("/")[0];
  if (!segment) {
    location.replace("/app-v2/oms/");
    return;
  }
  state.product = segment;
  renderLoading();
  try {
    const [products, overview] = await Promise.all([
      fetch("/api/products").then((response) => (response.ok ? response.json() : [])),
      fetch(`/${encodeURIComponent(segment)}/api/overview?handle=claude`).then((response) => {
        if (!response.ok) throw new Error(response.status === 404 ? `O produto "${segment}" não existe aqui. Escolha um destes:` : `O servidor respondeu ${response.status}.`);
        return response.json();
      }),
    ]);
    state.products = Array.isArray(products) ? products : [];
    state.data = overview;
    buildIndex(overview);
    readHash();
    renderAll();
    resetView();
    if (state.selected) scrollToCard(state.selected);
    openPendingPlay();
  } catch (error) {
    let products = [];
    try {
      products = await fetch("/api/products").then((response) => response.json());
    } catch {}
    renderHead();
    renderError(error.message, products);
  }
}

el.productBtn.addEventListener("click", productMenu);
el.pageList.addEventListener("click", (event) => {
  const row = event.target.closest("[data-page]");
  if (!row || !state.data) return;
  state.page = row.dataset.page;
  state.selected = null;
  state.flow = null;
  renderAll();
  resetView();
});
el.filterBtn.addEventListener("click", toggleFilterPop);

for (const tab of el.tabs) {
  tab.addEventListener("click", () => {
    if (!state.data) return;
    if (phoneQuery.matches) {
      const same = state.tab === tab.dataset.tab;
      el.left.classList.toggle("open", !(same && el.left.classList.contains("open")));
    }
    setTab(tab.dataset.tab);
  });
}

el.search.addEventListener("input", () => {
  state.query = el.search.value;
  renderLayers();
});

el.chips.addEventListener("click", (event) => {
  const button = event.target.closest("[data-unchip]");
  if (button) setFilter(button.dataset.unchip, "all");
});

el.pop.addEventListener("click", (event) => {
  const button = event.target.closest("[data-seg]");
  if (button) setFilter(button.dataset.seg, button.dataset.value);
});

el.menu.addEventListener("click", (event) => {
  const node = event.target.closest("[data-i]");
  if (!node) return;
  const item = menuItems[Number(node.dataset.i)];
  closeMenus();
  if (item?.run) {
    event.preventDefault();
    item.run();
  }
});

el.layers.addEventListener("click", (event) => {
  const section = event.target.closest(".sec-row");
  if (section) {
    const id = section.dataset.section;
    if (state.folded.has(id)) state.folded.delete(id);
    else state.folded.add(id);
    renderLayers();
    markSelection();
    return;
  }
  if (event.target.closest("[data-clear]")) return clearFilters();
  const row = event.target.closest(".row");
  if (row) {
    closeLeftSheet();
    select(row.dataset.id, { scroll: true });
  }
});

el.tabReview.addEventListener("click", (event) => {
  if (event.target.closest("[data-action=exit-review]")) return exitReview();
  const group = event.target.closest("[data-group]");
  if (group) {
    const key = group.dataset.group;
    if (state.groupsOpen.has(key)) state.groupsOpen.delete(key);
    else state.groupsOpen.add(key);
    return renderReviewTab();
  }
  const item = event.target.closest("[data-proposal]");
  if (item) return enterReview(item.dataset.proposal);
  const check = event.target.closest(".check");
  if (check) {
    closeLeftSheet();
    select(check.dataset.id, { scroll: true });
  }
});

el.tabParts.addEventListener("click", (event) => {
  const item = event.target.closest("[data-part]");
  if (!item) return;
  state.part = item.dataset.part;
  state.selected = null;
  state.panel = null;
  closeLeftSheet();
  renderPartsTab();
  renderRight();
  markSelection();
});

let suppressClick = false;
const pointers = new Map();
let drag = null;
let pinch = null;

function canvasPoint(event) {
  const area = el.canvas.getBoundingClientRect();
  return { x: event.clientX - area.left, y: event.clientY - area.top };
}

function startPinch() {
  const [a, b] = [...pointers.values()];
  pinch = { distance: Math.hypot(b.x - a.x, b.y - a.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, view: { ...state.view } };
  drag = null;
}

function startDrag(point, moved) {
  drag = { start: point, view: { x: state.view.x, y: state.view.y }, moved };
}

el.canvas.addEventListener("pointerdown", (event) => {
  if (event.button !== 0 && event.button !== 1) return;
  if (event.target.closest(".canvas-empty")) return;
  if (event.button === 1) event.preventDefault();
  cancelAnimationFrame(glide);
  pointers.set(event.pointerId, canvasPoint(event));
  if (pointers.size === 2) {
    startPinch();
    el.canvas.setPointerCapture(event.pointerId);
    return;
  }
  if (pointers.size === 1) startDrag(canvasPoint(event), event.button === 1);
});

el.canvas.addEventListener("pointermove", (event) => {
  if (!pointers.has(event.pointerId)) return;
  const point = canvasPoint(event);
  pointers.set(event.pointerId, point);
  if (pinch && pointers.size >= 2) {
    const [a, b] = [...pointers.values()];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const scale = clampScale(pinch.view.scale * (Math.hypot(b.x - a.x, b.y - a.y) / pinch.distance));
    const anchor = { x: (pinch.mid.x - pinch.view.x) / pinch.view.scale, y: (pinch.mid.y - pinch.view.y) / pinch.view.scale };
    state.view = { scale, x: mid.x - anchor.x * scale, y: mid.y - anchor.y * scale };
    scheduleView();
    return;
  }
  if (!drag) return;
  const dx = point.x - drag.start.x;
  const dy = point.y - drag.start.y;
  if (!drag.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
  if (!drag.moved || !el.canvas.hasPointerCapture(event.pointerId)) {
    drag.moved = true;
    el.canvas.classList.add("panning");
    el.canvas.setPointerCapture(event.pointerId);
  }
  state.view.x = drag.view.x + dx;
  state.view.y = drag.view.y + dy;
  scheduleView();
});

function endPointer(event) {
  if (!pointers.has(event.pointerId)) return;
  pointers.delete(event.pointerId);
  const moved = Boolean(pinch) || Boolean(drag?.moved);
  if (pinch && pointers.size < 2) pinch = null;
  if (pointers.size === 1) {
    startDrag([...pointers.values()][0], true);
    return;
  }
  if (moved) {
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 0);
  }
  drag = null;
  el.canvas.classList.remove("panning");
}

el.canvas.addEventListener("pointerup", endPointer);
el.canvas.addEventListener("pointercancel", endPointer);

el.canvas.addEventListener(
  "wheel",
  (event) => {
    if (event.target.closest(".canvas-empty")) return;
    event.preventDefault();
    cancelAnimationFrame(glide);
    const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? el.canvas.clientHeight : 1;
    if (event.ctrlKey || event.metaKey) {
      const pixels = Math.max(-12, Math.min(12, event.deltaY * unit));
      const point = canvasPoint(event);
      return zoomAt(Math.exp(-pixels * 0.01), point.x, point.y);
    }
    const sideways = event.shiftKey && !event.deltaX;
    state.view.x -= (sideways ? event.deltaY : event.deltaX) * unit;
    state.view.y -= sideways ? 0 : event.deltaY * unit;
    scheduleView();
  },
  { passive: false },
);

let gestureScale = 1;
el.canvas.addEventListener("gesturestart", (event) => {
  event.preventDefault();
  gestureScale = 1;
});
el.canvas.addEventListener("gesturechange", (event) => {
  event.preventDefault();
  const point = canvasPoint(event);
  zoomAt(event.scale / gestureScale, point.x, point.y);
  gestureScale = event.scale;
});

el.canvas.addEventListener("click", (event) => {
  if (event.target.closest("[data-action=retry]")) return load();
  if (suppressClick) {
    suppressClick = false;
    return;
  }
  const pill = event.target.closest("[data-play-flow]");
  if (pill) return playFlow(pill.dataset.playFlow);
  const card = event.target.closest(".card[data-id]");
  if (card) return select(card.dataset.id, { focusComposer: state.tool === "comment" });
  if (!event.target.closest("a, button") && state.selected) select(null);
});

el.reviewBar.addEventListener("click", (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const proposal = index.proposals.get(state.review);
  const action = button.dataset.action;
  if (action === "exit-review") exitReview();
  if (action === "toggle-official") {
    state.showOfficial = !state.showOfficial;
    renderReviewBar();
    renderCanvas();
    markSelection();
  }
  if (action === "review-more") reviewMenu(button);
  if (action === "approve-all") approve(proposal, pendingItems(proposal).map((item) => item.screen.id));
  if (action === "restore") {
    state.archivedLocal.delete(proposal.id);
    state.restored.add(proposal.id);
    renderAll();
    toast("Proposta restaurada");
  }
});

el.rightBody.addEventListener("click", (event) => {
  const stat = event.target.closest("[data-status-pick]");
  if (stat) return setFilter("status", state.status === stat.dataset.statusPick ? "all" : stat.dataset.statusPick);
  const play = event.target.closest("[data-play]");
  if (play) return playFlow(play.dataset.play, play.dataset.at || null);
  const pick = event.target.closest("[data-flow-pick]");
  if (pick) return chooseFlow(pick.dataset.flowPick);
  const flowAction = event.target.closest("[data-action=all-flows], [data-action=share-flow]");
  if (flowAction?.dataset.action === "all-flows") return chooseFlow(null);
  if (flowAction?.dataset.action === "share-flow") return shareFlow(flowAction.dataset.flow);
  const button = event.target.closest("[data-action], [data-proposal], [data-id]");
  if (!button) return;
  const action = button.dataset.action;
  const screen = state.selected ? index.screens.get(state.selected) : null;
  if (action === "approve-one" && screen) return approve(index.proposals.get(state.review), [screen.id]);
  if (action === "undo-one" && screen) {
    state.approvals.delete(approvalKey(state.review, screen.id));
    return renderAll();
  }
  if (action === "compare" && screen) {
    const { version } = screenContext(screen);
    return openCompare(screen, screen.official, version);
  }
  if (action === "open-image" && screen) {
    const list = presentList();
    const at = list.findIndex((entry) => entry.id === screen.id);
    if (at >= 0) return openLightbox(list, at);
    return openLightbox([{ id: screen.id, version: screenContext(screen).version }], 0);
  }
  if (action === "go-proposal") return enterReview(button.dataset.proposal, screen?.id ?? null);
  if (action === "go-review") return setTab("review");
  if (action === "history-all") {
    state.historyAll = true;
    return renderRight();
  }
  if (action === "close-panel") {
    state.panel = null;
    return renderRight();
  }
  if (button.dataset.proposal) return enterReview(button.dataset.proposal);
  if (button.dataset.id) return select(button.dataset.id, { scroll: true });
});

el.rightBody.addEventListener("submit", (event) => {
  const form = event.target.closest(".composer");
  if (!form) return;
  event.preventDefault();
  const text = form.elements.text.value.trim();
  if (!text) return;
  const id = form.dataset.screen;
  if (!state.comments.has(id)) state.comments.set(id, []);
  state.comments.get(id).push({ text, at: new Date().toISOString() });
  renderRight();
  $(".composer input", el.rightBody)?.focus();
  toast("Comentário guardado só nesta aba");
});

el.lightbox.addEventListener("click", (event) => {
  const button = event.target.closest("[data-lb]");
  if (!button) {
    if (event.target === el.lightbox || event.target.classList.contains("lb-body")) closeLightbox();
    return;
  }
  const box = state.lightbox;
  if (button.dataset.lb === "close") return closeLightbox();
  if (button.dataset.lb === "prev" && box.at > 0) box.at--;
  if (button.dataset.lb === "next" && box.at < box.list.length - 1) box.at++;
  renderLightbox();
});

for (const button of el.tools) button.addEventListener("click", () => setTool(button.dataset.tool));
el.zoomFit.addEventListener("click", zoomMenu);
for (const tab of el.sideTabs) tab.addEventListener("click", () => state.data && setSide(tab.dataset.side));
el.present.addEventListener("click", present);
el.share.addEventListener("click", () => copyLink(location.href, "Link copiado"));
el.rightClose.addEventListener("click", () => {
  state.panel = null;
  state.part = null;
  select(null);
});

document.addEventListener("pointerdown", (event) => {
  if (!el.menu.hidden && !el.menu.contains(event.target) && !menuAnchor?.contains(event.target)) closeMenus();
  if (!el.pop.hidden && !el.pop.contains(event.target) && !el.filterBtn.contains(event.target)) closeMenus();
});

document.addEventListener("keydown", (event) => {
  if (state.play) {
    if (["Escape", "ArrowLeft", "Backspace", "r", "R", "f", "F"].includes(event.key) && !event.metaKey && !event.ctrlKey) {
      event.preventDefault();
      playerKey(event.key);
    }
    return;
  }
  if (state.lightbox) {
    if (event.key === "Escape") return closeLightbox();
    const box = state.lightbox;
    if (box.list && event.key === "ArrowRight" && box.at < box.list.length - 1) {
      box.at++;
      renderLightbox();
    }
    if (box.list && event.key === "ArrowLeft" && box.at > 0) {
      box.at--;
      renderLightbox();
    }
    return;
  }
  if (!el.menu.hidden && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
    const nodes = [...el.menu.querySelectorAll("button, a")];
    const at = nodes.indexOf(document.activeElement);
    nodes[(at + (event.key === "ArrowDown" ? 1 : -1) + nodes.length) % nodes.length]?.focus();
    event.preventDefault();
    return;
  }
  if (event.key === "Escape") {
    if (!el.menu.hidden || !el.pop.hidden) {
      const anchor = menuAnchor ?? (!el.pop.hidden ? el.filterBtn : null);
      closeMenus();
      anchor?.focus();
      return;
    }
    if (document.activeElement === el.search) {
      el.search.blur();
      return;
    }
    if (state.panel) {
      state.panel = null;
      return renderRight();
    }
    if (state.selected) return select(null);
    if (state.flow) return chooseFlow(null);
    if (el.left.classList.contains("open")) return closeLeftSheet();
    if (state.review) return exitReview();
    return;
  }
  const typing = event.target.closest?.("input, textarea, [contenteditable]");
  if (!typing && state.data && !state.lightbox && (event.metaKey || event.ctrlKey) && !event.altKey && ["=", "+", "-", "0"].includes(event.key)) {
    event.preventDefault();
    if (event.key === "0") return zoomTo(1);
    return stepZoom(event.key === "-" ? -1 : 1);
  }
  if (typing || event.metaKey || event.ctrlKey || event.altKey || !state.data) return;
  const key = event.key.toLowerCase();
  if (event.key === "/") {
    event.preventDefault();
    if (state.tab !== "screens") setTab("screens");
    el.search.focus();
    return;
  }
  if (event.key === "?") return showShortcuts();
  if (event.shiftKey && event.code === "Digit1") return fitAll();
  if (event.shiftKey && event.code === "Digit2") return fitSelected();
  if (event.shiftKey && event.code === "Digit0") return zoomTo(1);
  if (event.key === "+" || event.key === "=") return stepZoom(1);
  if (event.key === "-") return stepZoom(-1);
  if (key === "j") return step(1);
  if (key === "k") return step(-1);
  if (key === "v") return setTool("move");
  if (key === "c") return setTool("comment");
});

window.addEventListener("hashchange", () => {
  if (!state.data) return;
  closeMenus();
  if (state.lightbox) closeLightbox();
  if (state.play) closePlayer({ keepHash: true });
  state.side = "details";
  state.showOfficial = false;
  state.tab = "screens";
  state.review = null;
  state.selected = null;
  state.page = null;
  state.panel = null;
  readHash();
  renderAll();
  resetView();
  if (state.selected) scrollToCard(state.selected);
  openPendingPlay();
});

el.player.addEventListener("click", (event) => {
  const button = event.target.closest("[data-pl], [data-pl-to]");
  if (!button || !state.play) return;
  if (button.dataset.plTo) return playerGo(button.dataset.plTo);
  const action = button.dataset.pl;
  if (action === "close") return closePlayer();
  if (action === "back") return playerKey("ArrowLeft");
  if (action === "restart") return playerKey("r");
  if (action === "full") return playerKey("f");
  if (action === "chrome-auto" || action === "chrome-none") {
    state.play.chrome = action === "chrome-none" ? "none" : "auto";
    const at = state.play.at;
    state.play.at = null;
    return playerGo(at, false);
  }
  if (action === "share") return shareFlow(state.play.flow);
});

window.addEventListener("message", (event) => {
  const play = state.play;
  if (!play?.frame || event.source !== play.frame.contentWindow) return;
  const message = event.data ?? {};
  if (message.type === "sb-ready") {
    event.source.postMessage({ type: "sb-play", on: true, hotspots: [...play.hotspots.keys()], flash: !play.flashed }, "*");
    play.flashed = true;
    revealFrame(play.frame);
  }
  if (message.type === "sb-play-go" && typeof message.el === "string") {
    const link = play.hotspots.get(message.el);
    if (link) playerGo(link.to);
  }
  if (message.type === "sb-key") playerKey(message.key);
});

window.addEventListener("resize", () => {
  if (state.play) fitDevice();
  if (state.lightbox) fitLive();
  if (state.data) drawLinks();
});

phoneQuery.addEventListener("change", () => {
  el.left.classList.remove("open");
  if (state.data) renderRight();
});

load();
