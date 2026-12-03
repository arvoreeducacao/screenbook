import { createInspector } from "./inspect.js";
import { t } from "./i18n.js";

const ASK_MS = 4000;
const TOUCHING = 0.5;

const rounded = (value) => Math.round(value * 100) / 100;

function inside(a, b) {
  return a.x >= b.x - TOUCHING && a.y >= b.y - TOUCHING && a.x + a.w <= b.x + b.w + TOUCHING && a.y + a.h <= b.y + b.h + TOUCHING;
}

export function distances(a, b) {
  const lines = [];
  const add = (x1, y1, x2, y2) => {
    const value = rounded(Math.abs(x2 - x1) + Math.abs(y2 - y1));
    if (value > 0) lines.push({ x1, y1, x2, y2, value });
  };
  const guide = (x1, y1, x2, y2) => lines.push({ x1, y1, x2, y2, value: 0 });
  if (inside(a, b) || inside(b, a)) {
    const inner = inside(a, b) ? a : b;
    const outer = inner === a ? b : a;
    const midX = inner.x + inner.w / 2;
    const midY = inner.y + inner.h / 2;
    add(outer.x, midY, inner.x, midY);
    add(inner.x + inner.w, midY, outer.x + outer.w, midY);
    add(midX, outer.y, midX, inner.y);
    add(midX, inner.y + inner.h, midX, outer.y + outer.h);
    return lines;
  }
  const top = Math.max(a.y, b.y);
  const bottom = Math.min(a.y + a.h, b.y + b.h);
  const left = Math.max(a.x, b.x);
  const right = Math.min(a.x + a.w, b.x + b.w);
  const y = top < bottom ? (top + bottom) / 2 : a.y + a.h / 2;
  const x = left < right ? (left + right) / 2 : a.x + a.w / 2;
  const beside = b.x >= a.x + a.w || a.x >= b.x + b.w;
  const stacked = b.y >= a.y + a.h || a.y >= b.y + b.h;
  if (b.x >= a.x + a.w) add(a.x + a.w, y, b.x, y);
  else if (a.x >= b.x + b.w) add(b.x + b.w, y, a.x, y);
  if (b.y >= a.y + a.h) add(x, a.y + a.h, x, b.y);
  else if (a.y >= b.y + b.h) add(x, b.y + b.h, x, a.y);
  if (top >= bottom && beside) {
    const guideY = b.y > a.y ? b.y : b.y + b.h;
    guide(Math.min(a.x, b.x), guideY, Math.max(a.x + a.w, b.x + b.w), guideY);
  }
  if (left >= right && stacked) {
    const guideX = b.x > a.x ? b.x : b.x + b.w;
    guide(guideX, Math.min(a.y, b.y), guideX, Math.max(a.y + a.h, b.y + b.h));
  }
  return lines;
}

const keyOf = (item) => `${item.screen.id}/v${item.version}`;
const same = (a, b) => Boolean(a && b) && a.key === b.key && a.node.at?.join() === b.node.at?.join();

export function createDev({ state, viewport, panel, base, ask, escapeHtml, toast, screenHead, wireHead, versionEntry }) {
  let on = false;
  let hovered = null;
  let picked = null;
  let matched = null;
  let queued = null;
  let looking = false;
  let turn = 0;
  let host = null;
  const layer = document.createElement("div");
  layer.className = "dev-layer";
  layer.setAttribute("aria-hidden", "true");
  viewport.appendChild(layer);

  const inspector = createInspector({
    frames: () => [],
    current: () => {
      const item = state.selected;
      return item ? { screenId: item.screen.id, version: item.version, width: versionEntry(item.screen, item.version)?.width } : null;
    },
    base,
    escapeHtml,
    toast,
    send: receive,
    hint: t("Click a piece on the canvas to see its measurements and code."),
  });

  async function receive(message) {
    const item = state.selected;
    if (message.type === "sb-inspect-clear") return clear();
    if (!item) return;
    if (message.type === "sb-styles") {
      const answer = await ask(item.screen.id, item.version, { type: "sb-styles" }, ASK_MS);
      if (answer?.styles) inspector.receiveStyles(message.id, answer.styles);
      return;
    }
    if (message.type === "sb-inspect-depth" && picked) {
      if (!message.depth) return clear();
      return choose(item, picked.node.at.slice(0, message.depth));
    }
    if (message.type === "sb-highlight") {
      const wanted = message.color || message.font;
      matched = wanted ? { wanted, key: keyOf(item), boxes: [] } : null;
      draw();
      if (!wanted) return;
      const answer = await ask(item.screen.id, item.version, { type: "sb-match", color: message.color, font: message.font }, ASK_MS);
      if (matched?.wanted !== wanted || !answer) return;
      matched.boxes = answer.boxes ?? [];
      draw();
    }
  }

  function spotOf(key) {
    const placed = state.placed.find((entry) => keyOf(entry.item) === key);
    if (!placed) return null;
    return (box) => ({
      x: state.tx + (placed.x + box.x) * state.scale,
      y: state.ty + (placed.y + box.y) * state.scale,
      w: box.w * state.scale,
      h: box.h * state.scale,
    });
  }

  function rect(kind, spot) {
    return `<i class="dev-rect ${kind}" style="left:${spot.x}px;top:${spot.y}px;width:${spot.w}px;height:${spot.h}px"></i>`;
  }

  function badge(kind, text, x, y) {
    return `<b class="dev-badge ${kind}" style="left:${x}px;top:${y}px">${escapeHtml(text)}</b>`;
  }

  function sizeBadge(kind, node, at) {
    const spot = at(node.box);
    return badge(kind, `${rounded(node.box.w)} × ${rounded(node.box.h)}`, spot.x + spot.w / 2, spot.y + spot.h + 6);
  }

  function padding(node, at) {
    const [top, right, bottom, left] = node.pad;
    const { x, y, w, h } = node.box;
    return [
      top && { x, y, w, h: top },
      bottom && { x, y: y + h - bottom, w, h: bottom },
      left && { x, y: y + top, w: left, h: h - top - bottom },
      right && { x: x + w - right, y: y + top, w: right, h: h - top - bottom },
    ]
      .filter(Boolean)
      .map((box) => rect("pad", at(box)))
      .join("");
  }

  function measureHtml(a, b, at) {
    return distances(a, b)
      .map((line) => {
        const start = at({ x: Math.min(line.x1, line.x2), y: Math.min(line.y1, line.y2), w: Math.abs(line.x2 - line.x1), h: Math.abs(line.y2 - line.y1) });
        const flat = line.y1 === line.y2;
        const stroke = `<i class="dev-line ${flat ? "flat" : "tall"}${line.value ? "" : " guide"}" style="left:${start.x}px;top:${start.y}px;${flat ? `width:${start.w}px` : `height:${start.h}px`}"></i>`;
        return line.value ? stroke + badge(flat ? "gap flat" : "gap tall", String(line.value), flat ? start.x + start.w / 2 : start.x + 5, flat ? start.y + 4 : start.y + start.h / 2) : stroke;
      })
      .join("");
  }

  function draw() {
    if (!on) {
      if (layer.firstChild) layer.innerHTML = "";
      return;
    }
    let html = "";
    const highlight = matched && spotOf(matched.key);
    if (highlight) html += matched.boxes.map((box) => rect("match", highlight(box))).join("");
    const at = picked && spotOf(picked.key);
    const measuring = at && hovered && hovered.key === picked.key && !same(hovered, picked);
    if (at) {
      if (!measuring) html += padding(picked.node, at);
      html += rect("picked", at(picked.node.box));
      if (measuring) html += rect("other", at(hovered.node.box)) + measureHtml(picked.node.box, hovered.node.box, at);
      else html += sizeBadge("size", picked.node, at);
    }
    const over = hovered && !measuring && !same(hovered, picked) ? spotOf(hovered.key) : null;
    if (over) html += rect("hover", over(hovered.node.box)) + sizeBadge("size", hovered.node, over);
    layer.innerHTML = html;
  }

  async function look() {
    if (looking) return;
    looking = true;
    while (queued) {
      const { item, point, stamp } = queued;
      queued = null;
      const answer = await ask(item.screen.id, item.version, { type: "sb-at", x: point.x, y: point.y }, ASK_MS).catch(() => null);
      if (stamp !== turn || !on) continue;
      hovered = answer?.node ? { key: keyOf(item), node: answer.node } : null;
      draw();
    }
    looking = false;
  }

  function hover(item, point) {
    if (!on) return;
    if (!point) {
      turn++;
      queued = null;
      if (!hovered) return;
      hovered = null;
      return draw();
    }
    queued = { item, point, stamp: turn };
    look();
  }

  async function pick(item, point) {
    const key = keyOf(item);
    const answer = await ask(item.screen.id, item.version, { type: "sb-at", x: point.x, y: point.y }, ASK_MS).catch(() => null);
    if (!on || !state.selected || keyOf(state.selected) !== key) return;
    if (!answer?.node?.at) return clear();
    await choose(item, answer.node.at);
  }

  async function choose(item, at) {
    const key = keyOf(item);
    const answer = await ask(item.screen.id, item.version, { type: "sb-node", at }, ASK_MS).catch(() => null);
    if (!on || !state.selected || keyOf(state.selected) !== key) return;
    if (!answer?.node) return clear();
    picked = { key, node: answer.node };
    panel.classList.add("has-piece");
    inspector.show(answer.info);
    draw();
  }

  function clear() {
    picked = null;
    panel.classList.remove("has-piece");
    inspector.show(null);
    draw();
  }

  function render() {
    if (!on) return;
    const item = state.selected;
    panel.classList.toggle("has-piece", Boolean(picked));
    if (!item) {
      host = null;
      panel.innerHTML = `<section class="rp-sec"><p class="rp-hint">${escapeHtml(t("Hover a screen to see the size of each piece. Click a piece to see its measurements and code, then hover another one to see the distance."))}</p></section>`;
      return;
    }
    panel.innerHTML = `${screenHead(item)}<div class="dev-inspect"></div>`;
    wireHead(panel, item);
    host = panel.querySelector(".dev-inspect");
    inspector.askStyles();
    inspector.render(host);
  }

  function selected() {
    if (!on) return;
    const key = state.selected ? keyOf(state.selected) : null;
    if (picked && picked.key !== key) {
      picked = null;
      inspector.reset();
    }
    matched = null;
    render();
    draw();
  }

  function setOn(value) {
    if (on === value) return;
    on = value;
    hovered = null;
    picked = null;
    matched = null;
    queued = null;
    turn++;
    inspector.setOn(on);
    inspector.reset();
    if (on) render();
    else panel.innerHTML = "";
    draw();
  }

  return {
    setOn,
    hover,
    pick,
    clear,
    selected,
    redraw: draw,
    get on() {
      return on;
    },
    get picked() {
      return Boolean(picked);
    },
  };
}
