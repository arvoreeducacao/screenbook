import { t } from "./i18n.js";
import { deviceOf, viewHeight } from "./present.js";

const NS = "http://www.w3.org/2000/svg";
const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.5v13l10.5-6.5z" fill="currentColor"/></svg>';
const BACK = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>';
const ARRANGE = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="9" width="5" height="6" rx="1"/><rect x="16" y="4" width="5" height="6" rx="1"/><rect x="16" y="14" width="5" height="6" rx="1"/><path d="M8 12h4v-5h4M12 12v5h4"/></svg>';

const DEVICE_NAMES = { phone: "Phone", tablet: "Tablet", desktop: "Desktop" };

function entryOf(screen, version) {
  return screen.versions.find((entry) => entry.v === version) ?? screen.versions.at(-1);
}

export function buildFlows(links, placed) {
  const order = new Map();
  const items = new Map();
  placed.forEach((entry, position) => {
    if (order.has(entry.item.screen.id)) return;
    order.set(entry.item.screen.id, position);
    items.set(entry.item.screen.id, entry.item);
  });
  const usable = (links ?? []).filter((link) => order.has(link.from) && order.has(link.to) && link.from !== link.to);
  const out = new Map();
  const incoming = new Set();
  for (const link of usable) {
    if (!out.has(link.from)) out.set(link.from, []);
    out.get(link.from).push(link);
    incoming.add(link.to);
  }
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
  const sources = [...out.keys()].sort((a, b) => order.get(a) - order.get(b));
  for (const id of sources) if (!incoming.has(id)) add(id);
  for (const id of sources) if (!covered.has(id)) add(id);
  list.forEach((flow, position) => {
    flow.number = position + 1;
    flow.links = usable.filter((link) => flow.screens.includes(link.from));
    flow.items = flow.screens.map((id) => items.get(id));
    flow.devices = [...new Set(flow.items.map((item) => deviceOf(entryOf(item.screen, item.version).width)))];
  });
  return { list, links: usable };
}

function curve(from, to) {
  const middle = (box) => box.y + Math.min(box.height / 2, 400);
  if (to.x >= from.x + from.width) {
    const start = { x: from.x + from.width, y: middle(from) };
    const end = { x: to.x, y: middle(to) };
    const pull = Math.max(80, (end.x - start.x) / 2);
    return `M ${start.x} ${start.y} C ${start.x + pull} ${start.y}, ${end.x - pull} ${end.y}, ${end.x} ${end.y}`;
  }
  if (to.x + to.width <= from.x) {
    const start = { x: from.x, y: middle(from) };
    const end = { x: to.x + to.width, y: middle(to) };
    const pull = Math.max(80, (start.x - end.x) / 2);
    return `M ${start.x} ${start.y} C ${start.x - pull} ${start.y}, ${end.x + pull} ${end.y}, ${end.x} ${end.y}`;
  }
  const side = Math.max(from.x + from.width, to.x + to.width);
  const start = { x: from.x + from.width, y: middle(from) };
  const end = { x: to.x + to.width, y: middle(to) };
  const bulge = side + Math.max(120, Math.abs(end.y - start.y) * 0.25);
  return `M ${start.x} ${start.y} C ${bulge} ${start.y}, ${bulge} ${end.y}, ${end.x} ${end.y}`;
}

function ends(path) {
  const numbers = path.match(/-?[\d.]+/g).map(Number);
  return [
    { x: numbers[0], y: numbers[1] },
    { x: numbers.at(-2), y: numbers.at(-1) },
  ];
}

export function createProto({ root, state, escapeHtml, thumb, onPlay, onShare, onArrange, onOpenTab, canShare, linesOn }) {
  let flows = { list: [], links: [] };
  let chosen = null;
  let svg = null;

  const flowById = (id) => flows.list.find((flow) => flow.id === id) ?? null;
  const selectedId = () => state.selected?.screen.id ?? null;

  function active() {
    if (chosen === "__none") return null;
    const picked = flowById(chosen);
    const screen = selectedId();
    if (picked && (!screen || picked.screens.includes(screen))) return picked;
    if (screen) return flows.list.find((flow) => flow.screens.includes(screen)) ?? null;
    return picked;
  }

  function name(flow) {
    return t("Flow {n}", { n: flow.number });
  }

  function devicesLabel(flow) {
    return flow.devices.map((device) => t(DEVICE_NAMES[device])).join(` ${t("and")} `);
  }

  function row(flow, current) {
    const start = flow.items[0];
    return `<div class="flow-row${current?.id === flow.id ? " on" : ""}"><button type="button" class="flow-main" data-flow-pick="${escapeHtml(flow.id)}"><span class="flow-name">${escapeHtml(name(flow))}<span class="count">${flow.screens.length}</span></span><span class="flow-meta">${escapeHtml(start.screen.name)}</span><span class="flow-meta">${escapeHtml(devicesLabel(flow))}</span></button><button type="button" class="icon-btn flow-play" data-flow-play="${escapeHtml(flow.id)}" aria-label="${escapeHtml(t("Test {name}", { name: name(flow) }))}" title="${escapeHtml(t("Test"))}">${PLAY}</button></div>`;
  }

  function deviceList(flow) {
    return flow.devices
      .map((device) => {
        const item = flow.items.find((entry) => deviceOf(entryOf(entry.screen, entry.version).width) === device);
        const entry = entryOf(item.screen, item.version);
        return `<div class="device-pick"><span class="mini ${device}"><span class="mini-screen"><img src="${thumb(item.screen.id, item.version)}" alt=""></span></span><span class="dp-text"><b>${escapeHtml(t(DEVICE_NAMES[device]))}</b><span class="muted">${entry.width} × ${viewHeight(entry)}</span></span></div>`;
      })
      .join("");
  }

  function arrangeButton() {
    const on = state.view === "flow";
    return `<div class="rp-sec proto-arrange"><button type="button" class="btn block" data-proto="arrange" aria-pressed="${on}">${ARRANGE}${escapeHtml(on ? t("Arrange by section") : t("Arrange as flow"))}</button>${on ? `<p class="rp-hint">${escapeHtml(t("Esc goes back to the sections."))}</p>` : ""}</div>`;
  }

  function render() {
    if (!root) return;
    const list = flows.list;
    const current = active();
    if (!list.length) {
      root.innerHTML = `<div class="rp-sec"><div class="rp-sec-title">${escapeHtml(t("Flows"))}</div><p class="rp-hint">${escapeHtml(t("No screen on this page links to another yet."))}</p></div>${arrangeButton()}`;
      return;
    }
    if (!current) {
      const screen = state.selected?.screen;
      const lonely = screen ? `<div class="rp-sec"><div class="rp-page-name">${escapeHtml(screen.name)}</div><p class="rp-hint">${escapeHtml(t("This screen doesn't link to any other."))}</p></div>` : "";
      root.innerHTML = `${lonely}<div class="rp-sec"><div class="rp-sec-title">${escapeHtml(t("Flows"))}<span class="count">${list.length}</span></div><div class="flow-list">${list.map((flow) => row(flow, null)).join("")}</div></div>${arrangeButton()}`;
      return;
    }
    const screen = selectedId();
    const from = screen && current.screens.includes(screen) ? screen : current.start;
    root.innerHTML = `<div class="rp-sec">
        <button type="button" class="back inline" data-proto="all">${BACK}${escapeHtml(t("All flows"))}</button>
        <div class="rp-page-name">${escapeHtml(name(current))}</div>
        <p class="rp-hint">${escapeHtml(t("Starts at {name}", { name: current.items[0].screen.name }))}</p>
        <div class="rp-actions"><button type="button" class="btn primary block" data-flow-play="${escapeHtml(current.id)}"${from !== current.start ? ` data-at="${escapeHtml(from)}"` : ""}>${PLAY}${escapeHtml(from !== current.start ? t("Test from this screen") : t("Test the prototype"))}</button>${canShare() ? `<button type="button" class="btn block" data-proto="share" data-flow="${escapeHtml(current.id)}">${escapeHtml(t("Share the prototype"))}</button>` : ""}</div>
      </div>
      <div class="rp-sec"><div class="rp-sec-title">${escapeHtml(t("Device"))}</div>${deviceList(current)}</div>${arrangeButton()}`;
  }

  function play(id, at) {
    const flow = flowById(id);
    if (!flow) return;
    const item = flow.items.find((entry) => entry.screen.id === (at ?? flow.start)) ?? flow.items[0];
    onPlay(item.screen.id, item.version);
  }

  root?.addEventListener("click", (event) => {
    const pick = event.target.closest("[data-flow-pick]");
    if (pick) {
      chosen = pick.dataset.flowPick;
      render();
      paint();
      return;
    }
    const start = event.target.closest("[data-flow-play]");
    if (start) return play(start.dataset.flowPlay, start.dataset.at);
    const action = event.target.closest("[data-proto]")?.dataset.proto;
    if (action === "all") {
      chosen = null;
      if (state.selected && flows.list.some((flow) => flow.screens.includes(state.selected.screen.id))) chosen = "__none";
      render();
      paint();
    }
    if (action === "share") {
      const flow = flowById(event.target.closest("[data-flow]").dataset.flow);
      if (flow) onShare(flow.items[0]);
    }
    if (action === "arrange") onArrange();
  });

  function pills(world) {
    world.querySelectorAll(".flow-pill").forEach((node) => node.remove());
    world.querySelectorAll(".frame.has-flow").forEach((node) => node.classList.remove("has-flow"));
    if (state.view === "flow") return;
    for (const flow of flows.list) {
      const placed = state.placed.find((entry) => entry.item.screen.id === flow.start);
      const shot = placed?.element.querySelector(".shot");
      if (!shot) continue;
      const pill = document.createElement("button");
      pill.type = "button";
      pill.className = "flow-pill";
      pill.dataset.flow = flow.id;
      pill.innerHTML = `${PLAY}<span>${escapeHtml(name(flow))}</span>`;
      pill.title = t("Open {name} in Prototype", { name: name(flow) });
      pill.addEventListener("pointerdown", (event) => event.stopPropagation());
      pill.addEventListener("click", (event) => {
        event.stopPropagation();
        chosen = flow.id;
        onOpenTab(flow.items[0]);
        render();
        paint();
      });
      shot.appendChild(pill);
      placed.element.classList.add("has-flow");
    }
  }

  function paint() {
    if (!svg) return;
    svg.innerHTML = "";
    if (state.view === "flow" || !linesOn()) return;
    const current = active();
    const spot = new Map();
    for (const entry of state.placed) if (!spot.has(entry.item.screen.id)) spot.set(entry.item.screen.id, entry);
    for (const flow of flows.list) {
      const group = document.createElementNS(NS, "g");
      if (current?.id === flow.id) group.setAttribute("class", "strong");
      for (const link of flow.links) {
        const from = spot.get(link.from);
        const to = spot.get(link.to);
        if (!from || !to) continue;
        const path = document.createElementNS(NS, "path");
        const d = curve(from, to);
        path.setAttribute("d", d);
        group.appendChild(path);
        for (const point of ends(d)) {
          const dot = document.createElementNS(NS, "circle");
          dot.setAttribute("cx", point.x);
          dot.setAttribute("cy", point.y);
          group.appendChild(dot);
        }
      }
      svg.appendChild(group);
    }
  }

  function refresh(world) {
    flows = buildFlows(state.data?.flows ?? [], state.placed ?? []);
    if (chosen && chosen !== "__none" && !flowById(chosen)) chosen = null;
    if (world && !svg) {
      svg = document.createElementNS(NS, "svg");
      svg.setAttribute("class", "proto-links");
      svg.setAttribute("aria-hidden", "true");
    }
    if (world && svg.parentNode !== world) world.appendChild(svg);
    if (world) pills(world);
    paint();
    render();
  }

  function selected() {
    if (chosen === "__none") chosen = null;
    render();
    paint();
  }

  function shownFlows() {
    return flows.list.length;
  }

  return { refresh, render, selected, repaint: paint, count: shownFlows };
}
