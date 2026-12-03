import { edgeSides, mermaidLayout } from "./mermaid.js";
import { diagramPlan } from "./diagrams.js";
import { codeHeight, codeLang } from "./code.js";

export const BOARD_TYPES = ["sticky", "shape", "text", "connector", "path", "section", "stamp", "screen", "table", "image", "link", "code"];
export const BOARD_COLORS = ["yellow", "orange", "pink", "violet", "blue", "teal", "green", "gray"];
export const INK_COLORS = ["ink", "red", "orange", "green", "blue", "violet"];
export const SHAPES = ["rect", "rounded", "ellipse", "diamond", "triangle", "triangle-down", "parallelogram", "trapezoid", "hexagon", "pentagon", "octagon", "star", "plus", "arrow-right", "arrow-left", "chevron", "speech", "shield", "cylinder", "document", "documents", "process", "manual-input", "storage", "junction", "or"];
export const WIRE_STYLES = ["straight", "elbow", "curved"];
export const DASHES = ["solid", "dashed"];
export const SIDES = ["n", "s", "e", "w"];
export const ALIGNS = ["left", "center"];
export const MAX_TABLE_ROWS = 30;
export const MAX_TABLE_COLUMNS = 12;
export const TABLE_CELL = 500;
export const IMAGE_FILE = /^[\w-]{1,64}\.(png|jpg|webp|gif)$/;
export const STAMPS = ["plus1", "heart", "check"];
export const STAMP_GLYPHS = { plus1: "+1", heart: "❤", check: "✓" };
export const MAX_ITEMS = 3000;
export const MAX_POINTS = 1500;
export const MAX_OPS = 400;

const ID = /^[\w-]{1,40}$/;
const SIZES = {
  sticky: [200, 200],
  shape: [180, 110],
  text: [240, 40],
  section: [640, 440],
  stamp: [44, 44],
  screen: [280, 210],
  table: [480, 120],
  image: [320, 240],
  link: [300, 84],
  code: [480, 140],
};
const TABLE_COLUMN = 160;
const TABLE_ROW = 40;
const TEXT_LIMITS = { section: 120, link: 300, image: 1000, code: 20000 };
const GAP = 40;
const AUTO_COLUMNS = 5;

export function emptyBoard() {
  return { rev: 0, items: {} };
}

export function defaultSize(type) {
  return SIZES[type] ?? [160, 100];
}

function fittedTextWidth(item) {
  const size = number(item.size, 18, 10, 120);
  const longest = Math.max(0, ...textOf(item.text).split("\n").map((line) => line.length));
  if (!longest) return defaultSize("text")[0];
  return Math.min(960, Math.max(80, Math.ceil(longest * size * 0.56) + 8));
}

function number(value, fallback, min = -1e6, max = 1e6) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.round(Math.min(max, Math.max(min, n)) * 10) / 10;
}

function textOf(value, limit = 4000) {
  return typeof value === "string" ? value.slice(0, limit) : "";
}

function pick(value, list, fallback = list[0]) {
  return list.includes(value) ? value : fallback;
}

function endOf(end) {
  if (!end || typeof end !== "object") return { x: 0, y: 0 };
  if (typeof end.id === "string" && ID.test(end.id)) return SIDES.includes(end.side) ? { id: end.id, side: end.side } : { id: end.id };
  return { x: number(end.x, 0), y: number(end.y, 0) };
}

function cellOf(value) {
  if (typeof value === "string") return value.slice(0, TABLE_CELL);
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return "";
}

export function tableRows(value) {
  const list = Array.isArray(value) ? value.slice(0, MAX_TABLE_ROWS) : [];
  const rows = list.map((row) => (Array.isArray(row) ? row : [row]).slice(0, MAX_TABLE_COLUMNS).map(cellOf));
  const columns = Math.max(1, ...rows.map((row) => row.length));
  return (rows.length ? rows : [[""]]).map((row) => Array.from({ length: columns }, (_, index) => row[index] ?? ""));
}

function widthsOf(value) {
  if (!Array.isArray(value) || !value.length) return undefined;
  return value.slice(0, MAX_TABLE_COLUMNS).map((width) => number(width, TABLE_COLUMN, 30, 2000));
}

export function tableRowHeights(rows, widths, size) {
  const font = number(size, 14, 10, 120);
  return rows.map((row) =>
    Math.max(
      TABLE_ROW,
      ...row.map((cell, index) => {
        const room = Math.max(20, (widths?.[index] ?? TABLE_COLUMN) - 20);
        const lines = String(cell ?? "").split("\n").reduce((total, line) => total + Math.max(1, Math.ceil((line.length * font * 0.58) / room)), 0);
        return Math.ceil(lines * font * 1.3 + 12);
      }),
    ),
  );
}

export function tableSize(rows, widths, size) {
  const columns = rows[0]?.length ?? 1;
  const w = Array.from({ length: columns }, (_, index) => widths?.[index] ?? TABLE_COLUMN).reduce((total, width) => total + width, 0);
  const h = tableRowHeights(rows, widths, size).reduce((total, height) => total + height, 0);
  return [Math.min(20000, w), Math.min(20000, h)];
}

function urlOf(value) {
  if (typeof value !== "string" || value.length > 2000) return undefined;
  try {
    const url = new URL(value.trim());
    return url.protocol === "http:" || url.protocol === "https:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function sizeOf(draft) {
  if (draft.type === "code") {
    const w = draft.w ?? defaultSize("code")[0];
    return [w, codeHeight(draft.text, w)];
  }
  if (draft.type === "table" && (draft.w === undefined || draft.h === undefined)) {
    const [w, h] = tableSize(tableRows(draft.rows ?? DEFAULT_ROWS), widthsOf(draft.widths), draft.size);
    return [draft.w ?? w, draft.h ?? h];
  }
  return [draft.w ?? defaultSize(draft.type)[0], draft.h ?? defaultSize(draft.type)[1]];
}

const DEFAULT_ROWS = [["", "", ""], ["", "", ""], ["", "", ""]];
const INKED = new Set(["path", "connector", "text"]);
const BOARD_COLOR_DEFAULT = { shape: "blue", section: "gray", table: "gray" };

function pointsOf(points) {
  if (!Array.isArray(points)) return [];
  return points
    .slice(0, MAX_POINTS)
    .filter((point) => Array.isArray(point) && point.length >= 2)
    .map(([x, y]) => [number(x, 0), number(y, 0)]);
}

const FIELDS = {
  x: (value, item) => number(value, item.x ?? 0),
  y: (value, item) => number(value, item.y ?? 0),
  w: (value, item) => number(value, item.w ?? defaultSize(item.type)[0], 8, 20000),
  h: (value, item) => number(value, item.h ?? defaultSize(item.type)[1], 8, 20000),
  z: (value, item) => number(value, item.z ?? 0, -1e9, 1e9),
  text: (value, item) => textOf(value, TEXT_LIMITS[item.type] ?? 4000),
  color: (value, item) => (INKED.has(item.type) ? pick(value, INK_COLORS) : pick(value, BOARD_COLORS, BOARD_COLOR_DEFAULT[item.type] ?? "yellow")),
  shape: (value) => pick(value, SHAPES),
  size: (value) => number(value, 18, 10, 120),
  bold: (value) => value === true,
  align: (value, item) => pick(value, ALIGNS, item.type === "shape" ? "center" : "left"),
  locked: (value) => value === true,
  stamp: (value) => pick(value, STAMPS),
  screen: (value) => (typeof value === "string" && ID.test(value) ? value : ""),
  version: (value) => (Number.isInteger(value) && value > 0 ? value : null),
  from: (value) => endOf(value),
  to: (value) => endOf(value),
  end: (value) => pick(value, ["arrow", "none"]),
  start: (value) => pick(value, ["none", "arrow"]),
  style: (value) => pick(value, WIRE_STYLES),
  dash: (value) => pick(value, DASHES),
  rows: (value) => tableRows(value),
  header: (value) => value !== false,
  widths: (value) => widthsOf(value),
  src: (value) => (typeof value === "string" && IMAGE_FILE.test(value) ? value : undefined),
  url: (value) => urlOf(value),
  points: (value) => pointsOf(value),
  marker: (value) => value === true,
  stroke: (value) => number(value, 3, 1, 48),
  by: (value) => textOf(value, 80),
  lang: (value) => codeLang(value),
};

const ALLOWED = {
  sticky: ["x", "y", "w", "h", "z", "text", "color", "size", "bold", "locked"],
  shape: ["x", "y", "w", "h", "z", "text", "color", "shape", "size", "bold", "align", "locked"],
  text: ["x", "y", "w", "h", "z", "text", "color", "size", "bold", "align", "locked"],
  connector: ["z", "text", "color", "from", "to", "end", "start", "style", "dash", "locked"],
  path: ["x", "y", "z", "color", "points", "marker", "stroke", "locked"],
  section: ["x", "y", "w", "h", "z", "text", "color", "locked"],
  stamp: ["x", "y", "z", "stamp", "locked"],
  screen: ["x", "y", "w", "h", "z", "screen", "version", "locked"],
  table: ["x", "y", "w", "h", "z", "rows", "header", "widths", "color", "size", "bold", "locked"],
  image: ["x", "y", "w", "h", "z", "src", "text", "locked"],
  link: ["x", "y", "w", "h", "z", "url", "text", "locked"],
  code: ["x", "y", "w", "h", "z", "text", "lang", "locked"],
};

const OPTIONAL = new Set(["bold", "align", "locked", "widths"]);
const optional = (type, key) => OPTIONAL.has(key) || (key === "size" && type !== "text");

export function cleanSet(item, set) {
  const out = {};
  for (const key of ALLOWED[item.type] ?? []) {
    if (!set || !Object.hasOwn(set, key)) continue;
    const value = FIELDS[key](set[key], item);
    if (value !== undefined) out[key] = value;
  }
  return out;
}

export function cleanItem(raw, id) {
  const type = pick(raw?.type, BOARD_TYPES, null);
  if (!type) throw new Error(`unknown board item type "${raw?.type}"; use one of ${BOARD_TYPES.join(", ")}`);
  const base = { id, type };
  const rows = type === "table" ? tableRows(raw.rows ?? DEFAULT_ROWS) : null;
  const [w, h] = rows ? tableSize(rows, widthsOf(raw.widths), raw.size) : type === "text" ? [fittedTextWidth(raw), defaultSize(type)[1]] : defaultSize(type);
  const defaults = { x: 0, y: 0, w, h, z: 0, text: "", color: undefined, shape: "rect", size: 18, stamp: "plus1", screen: "", version: null, from: { x: 0, y: 0 }, to: { x: 0, y: 0 }, end: "arrow", start: "none", style: "straight", dash: "solid", points: [], marker: false, stroke: 3, rows, header: true };
  const item = { ...base };
  for (const key of ALLOWED[type]) {
    if (optional(type, key) && raw[key] === undefined) continue;
    const value = FIELDS[key](raw[key] ?? defaults[key], item);
    if (value !== undefined) item[key] = value;
  }
  if (type === "link" && !item.url) throw new Error("a link needs a url that starts with http:// or https://");
  if (type === "image" && !item.src) item.src = "";
  if (type === "path" && raw.marker) item.stroke = FIELDS.stroke(raw.stroke ?? 18, item);
  if (raw.by) item.by = FIELDS.by(raw.by);
  if (type === "code") item.h = codeHeight(item.text, item.w);
  return item;
}

export function freshId() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(6));
  return [...bytes].map((byte) => byte.toString(36).padStart(2, "0")).join("").slice(0, 10);
}

export function itemBox(item, items = {}) {
  if (item.type === "path") {
    const xs = item.points.map((point) => point[0]);
    const ys = item.points.map((point) => point[1]);
    const pad = item.stroke / 2;
    if (!xs.length) return { x: item.x, y: item.y, w: 1, h: 1 };
    return { x: item.x + Math.min(...xs) - pad, y: item.y + Math.min(...ys) - pad, w: Math.max(...xs) - Math.min(...xs) + 2 * pad, h: Math.max(...ys) - Math.min(...ys) + 2 * pad };
  }
  if (item.type === "connector") {
    const a = endPoint(item.from, items);
    const b = endPoint(item.to, items);
    return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x) || 1, h: Math.abs(a.y - b.y) || 1 };
  }
  if (item.type === "stamp") {
    const [w, h] = defaultSize("stamp");
    return { x: item.x, y: item.y, w, h };
  }
  return { x: item.x, y: item.y, w: item.w, h: item.h };
}

export function endPoint(end, items = {}) {
  if (end?.id && items[end.id]) {
    const box = itemBox(items[end.id], items);
    return { x: box.x + box.w / 2, y: box.y + box.h / 2 };
  }
  return { x: end?.x ?? 0, y: end?.y ?? 0 };
}

export function contentBox(items) {
  const boxes = Object.values(items).map((item) => itemBox(item, items));
  if (!boxes.length) return null;
  const left = Math.min(...boxes.map((box) => box.x));
  const top = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.w));
  const bottom = Math.max(...boxes.map((box) => box.y + box.h));
  return { left, top, right, bottom };
}

export const OP_NAMES = ["add", "update", "move", "delete", "duplicate", "connect", "group", "fit", "align", "distribute", "tidy", "replace", "diagram", "front", "back"];
const ALIGN_TO = ["left", "center", "right", "top", "middle", "bottom"];
const SECTION_TITLE = 56;

function readingOrder(entries) {
  const sorted = [...entries].sort((a, b) => a.box.y - b.box.y || a.box.x - b.box.x);
  const rows = [];
  for (const entry of sorted) {
    const row = rows.at(-1);
    if (row && entry.box.y < row.top + row.height / 2) {
      row.entries.push(entry);
      row.height = Math.max(row.height, entry.box.y + entry.box.h - row.top);
    } else rows.push({ top: entry.box.y, height: entry.box.h, entries: [entry] });
  }
  return rows.flatMap((row) => row.entries.sort((a, b) => a.box.x - b.box.x));
}

function detached(item) {
  const copy = { ...item };
  delete copy.id;
  delete copy.z;
  delete copy.by;
  return copy;
}

function spanOf(boxes) {
  if (!boxes.length) return null;
  return {
    left: Math.min(...boxes.map((box) => box.x)),
    top: Math.min(...boxes.map((box) => box.y)),
    right: Math.max(...boxes.map((box) => box.x + box.w)),
    bottom: Math.max(...boxes.map((box) => box.y + box.h)),
  };
}

export function matching(items, where = {}) {
  const needle = typeof where.text === "string" ? where.text.toLowerCase() : null;
  const section = where.in ? items[where.in] : null;
  if (where.in && (!section || section.type !== "section")) throw new Error(`no section "${where.in}" on this board`);
  const inside = section ? new Set([...sectionMembers(section, items), ...innerSections(section, items)].map((item) => item.id)) : null;
  return Object.values(items).filter((item) => {
    if (where.type && item.type !== where.type) return false;
    if (where.color && item.color !== where.color) return false;
    if (where.shape && item.shape !== where.shape) return false;
    if (inside && !inside.has(item.id)) return false;
    if (needle !== null) {
      const words = item.type === "table" ? item.rows.flat().join(" ") : String(item.text ?? "");
      if (!words.toLowerCase().includes(needle)) return false;
    }
    return true;
  });
}

function topZ(items) {
  return Object.values(items).reduce((most, item) => Math.max(most, item.z ?? 0), 0);
}

function autoPlacer(items) {
  const box = contentBox(items);
  const origin = box ? { x: Math.round(box.right + GAP * 3), y: Math.round(box.top) } : { x: 0, y: 0 };
  let count = 0;
  let rowHeight = 0;
  let cursor = { ...origin };
  return (type, w, h) => {
    if (count && count % AUTO_COLUMNS === 0) {
      cursor = { x: origin.x, y: cursor.y + rowHeight + GAP };
      rowHeight = 0;
    }
    const spot = { ...cursor };
    cursor.x += w + GAP;
    rowHeight = Math.max(rowHeight, h);
    count += 1;
    return spot;
  };
}

function inside(box, section) {
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  return cx >= section.x && cx <= section.x + section.w && cy >= section.y && cy <= section.y + section.h;
}

export function sectionMembers(section, items) {
  return Object.values(items).filter((item) => item.id !== section.id && item.type !== "connector" && item.type !== "section" && inside(itemBox(item, items), section));
}

export function innerSections(section, items) {
  return Object.values(items).filter((item) => item.id !== section.id && item.type === "section" && item.x >= section.x && item.y >= section.y && item.x + item.w <= section.x + section.w && item.y + item.h <= section.y + section.h);
}

function gridInside(section, members) {
  const pad = GAP;
  const top = 56;
  const widest = Math.max(...members.map((item) => item.w ?? defaultSize(item.type)[0]));
  const tallest = Math.max(...members.map((item) => item.h ?? defaultSize(item.type)[1]));
  const columns = Math.max(1, Math.min(members.length, Math.ceil(Math.sqrt(members.length))));
  const rows = Math.ceil(members.length / columns);
  const moves = members.map((item, index) => ({
    id: item.id,
    x: section.x + pad + (index % columns) * (widest + GAP / 2),
    y: section.y + top + Math.floor(index / columns) * (tallest + GAP / 2),
  }));
  const w = Math.max(section.w ?? 0, pad * 2 + columns * widest + (columns - 1) * (GAP / 2));
  const h = Math.max(section.h ?? 0, top + pad + rows * tallest + (rows - 1) * (GAP / 2));
  return { moves, w, h };
}

export function expandOps(board, ops, { by = "", makeId = freshId, drawingOf = diagramPlan } = {}) {
  if (!Array.isArray(ops)) throw new Error("ops must be a list");
  if (ops.length > MAX_OPS) throw new Error(`at most ${MAX_OPS} ops per call`);
  const items = { ...board.items };
  let place = autoPlacer(items);
  const out = [];
  const refs = new Map();
  let z = topZ(items);
  const resolve = (ref) => (typeof ref === "string" ? refs.get(ref) ?? ref : ref);
  const duplicated = {};
  const placeDrawing = (drawing, op) => {
    const title = typeof op.name === "string" && op.name.trim() ? op.name.trim() : drawing.title;
    const framed = Boolean(title);
    const total = drawing.items.length + (framed ? 1 : 0);
    if (Object.keys(items).length + total > MAX_ITEMS) throw new Error(`this diagram would pass the ${MAX_ITEMS} items a board holds`);
    const box = contentBox(items);
    const origin = Number.isFinite(Number(op.x)) && Number.isFinite(Number(op.y)) ? { x: Number(op.x), y: Number(op.y) } : box ? { x: Math.round(box.right + GAP * 3), y: Math.round(box.top) } : { x: 0, y: 0 };
    const offset = framed ? { x: origin.x + GAP, y: origin.y + SECTION_TITLE } : origin;
    if (framed) add({ type: "section", text: title, color: "gray", x: origin.x, y: origin.y, w: drawing.width + GAP * 2, h: drawing.height + SECTION_TITLE + GAP }, op.ref);
    const made = new Map();
    const endOf = (end) => {
      if (typeof end === "string") return made.has(end) ? { id: made.get(end) } : null;
      if (end && typeof end.ref === "string") return made.has(end.ref) ? { id: made.get(end.ref), ...(end.side ? { side: end.side } : {}) } : null;
      if (end && Number.isFinite(end.x) && Number.isFinite(end.y)) return { x: offset.x + end.x, y: offset.y + end.y };
      return null;
    };
    for (const part of drawing.items) {
      const { ref, ...raw } = part;
      if (raw.type === "connector") {
        const from = endOf(raw.from);
        const to = endOf(raw.to);
        if (!from || !to) continue;
        const wire = add({ ...raw, from, to }, ref);
        if (ref) made.set(ref, wire.id);
        continue;
      }
      const tinted = op.color && raw.type === "shape" ? { color: op.color } : {};
      const item = add({ ...raw, ...tinted, x: offset.x + (raw.x ?? 0), y: offset.y + (raw.y ?? 0) }, ref);
      if (ref) made.set(ref, item.id);
    }
  };
  const fitSection = (section, padding) => {
    const inner = [...sectionMembers(section, items), ...innerSections(section, items)];
    const bounds = spanOf(inner.map((item) => itemBox(item, items)));
    if (!bounds) return;
    update(section.id, { x: Math.round(bounds.left - padding), y: Math.round(bounds.top - SECTION_TITLE - padding / 2), w: Math.round(bounds.right - bounds.left + padding * 2), h: Math.round(bounds.bottom - bounds.top + SECTION_TITLE + padding * 1.5) });
  };
  const endpointOf = (end) => (end && typeof end === "object" ? end : { id: resolve(end) });
  const newId = (wanted) => {
    if (typeof wanted === "string" && ID.test(wanted) && !items[wanted]) return wanted;
    let id = makeId();
    while (items[id]) id = makeId();
    return id;
  };
  const add = (raw, ref) => {
    if (Object.keys(items).length >= MAX_ITEMS) throw new Error(`a board holds at most ${MAX_ITEMS} items`);
    const id = newId(raw.id ?? ref);
    const draft = { ...raw };
    if (draft.from) draft.from = typeof draft.from === "string" ? { id: resolve(draft.from) } : draft.from.id ? { ...draft.from, id: resolve(draft.from.id) } : draft.from;
    if (draft.to) draft.to = typeof draft.to === "string" ? { id: resolve(draft.to) } : draft.to.id ? { ...draft.to, id: resolve(draft.to.id) } : draft.to;
    if (draft.type !== "connector" && draft.type !== "path" && (!Number.isFinite(Number(draft.x)) || !Number.isFinite(Number(draft.y)))) {
      const [w, h] = sizeOf(draft);
      Object.assign(draft, place(draft.type, w, h));
    }
    if (draft.z === undefined) draft.z = draft.type === "section" ? -(++z) : ++z;
    const item = cleanItem({ ...draft, by: draft.by ?? by }, id);
    items[id] = item;
    if (typeof ref === "string") refs.set(ref, id);
    if (typeof raw.id === "string") refs.set(raw.id, id);
    out.push({ op: "add", item });
    return item;
  };
  const update = (id, set) => {
    const item = items[resolve(id)];
    if (!item) return null;
    const draft = { ...set };
    for (const key of ["from", "to"]) {
      if (typeof draft[key] === "string") draft[key] = { id: resolve(draft[key]) };
      else if (typeof draft[key]?.id === "string") draft[key] = { ...draft[key], id: resolve(draft[key].id) };
    }
    const clean = cleanSet(item, draft);
    if (item.type === "code" && (clean.text !== undefined || clean.w !== undefined || clean.h !== undefined)) {
      const fitted = codeHeight(clean.text ?? item.text, clean.w ?? item.w);
      if (fitted !== item.h) clean.h = fitted;
      else delete clean.h;
    }
    if (!Object.keys(clean).length) return null;
    items[item.id] = { ...item, ...clean };
    out.push({ op: "update", id: item.id, set: clean });
    return items[item.id];
  };
  const remove = (id) => {
    const target = items[resolve(id)];
    if (!target) return;
    delete items[target.id];
    out.push({ op: "delete", id: target.id });
    for (const other of Object.values(items)) {
      if (other.type === "connector" && (other.from.id === target.id || other.to.id === target.id)) {
        delete items[other.id];
        out.push({ op: "delete", id: other.id });
      }
    }
  };
  const targets = (op) => {
    if (op.where && typeof op.where === "object") return matching(items, op.where);
    const wanted = Array.isArray(op.ids) ? op.ids : op.id !== undefined ? [op.id] : [];
    return [...new Set(wanted.map(resolve))].map((id) => items[id]).filter(Boolean);
  };
  const shift = (item, dx, dy) => {
    if (!dx && !dy) return;
    if (item.type === "connector") return;
    update(item.id, { x: (item.x ?? 0) + dx, y: (item.y ?? 0) + dy });
  };
  const carried = (list, withContents) => {
    const out = new Map(list.map((item) => [item.id, item]));
    if (!withContents) return [...out.values()];
    for (const item of list) {
      if (item.type !== "section") continue;
      for (const inner of [...sectionMembers(item, items), ...innerSections(item, items)]) out.set(inner.id, inner);
    }
    return [...out.values()];
  };
  const boxesOf = (list) => list.filter((item) => item.type !== "connector").map((item) => ({ item, box: itemBox(item, items) }));
  for (const op of ops) {
    if (!op || typeof op !== "object") continue;
    if (op.op === "add") add(op.item ?? {}, op.ref);
    else if (op.op === "update") for (const item of targets(op)) update(item.id, op.set ?? {});
    else if (op.op === "move") {
      const chosen = targets(op);
      if (!chosen.length) continue;
      const moving = carried(chosen, op.contents !== false);
      let dx = Number(op.dx ?? 0);
      let dy = Number(op.dy ?? 0);
      if (op.dx === undefined && op.dy === undefined) {
        const bounds = spanOf(boxesOf(chosen).map((entry) => entry.box));
        if (!bounds) continue;
        dx = Number.isFinite(Number(op.x)) ? Number(op.x) - bounds.left : 0;
        dy = Number.isFinite(Number(op.y)) ? Number(op.y) - bounds.top : 0;
      }
      for (const item of moving) shift(items[item.id], dx, dy);
    } else if (op.op === "delete") {
      for (const item of carried(targets(op), op.contents === true)) remove(item.id);
    } else if (op.op === "duplicate") {
      const chosen = carried(targets(op).filter((item) => item.type !== "connector"), true);
      const given = op.dx !== undefined || op.dy !== undefined;
      const dx = given ? Number(op.dx ?? 0) || 0 : GAP;
      const dy = given ? Number(op.dy ?? 0) || 0 : GAP;
      const copies = new Map();
      const wires = Object.values(items).filter((wire) => wire.type === "connector");
      for (const item of chosen) copies.set(item.id, add({ ...detached(item), x: (item.x ?? 0) + dx, y: (item.y ?? 0) + dy }, chosen.length === 1 ? op.ref : undefined).id);
      for (const wire of wires) {
        if (!copies.has(wire.from.id) || !copies.has(wire.to.id)) continue;
        add({ ...detached(wire), from: { ...wire.from, id: copies.get(wire.from.id) }, to: { ...wire.to, id: copies.get(wire.to.id) } });
      }
      for (const [from, to] of copies) duplicated[from] = to;
    } else if (op.op === "align") {
      const entries = boxesOf(targets(op));
      const bounds = spanOf(entries.map((entry) => entry.box));
      if (entries.length < 2 || !bounds) continue;
      const to = op.to ?? "left";
      if (!ALIGN_TO.includes(to)) throw new Error(`align to one of ${ALIGN_TO.join(", ")}`);
      for (const { item, box } of entries) {
        const dx = to === "left" ? bounds.left - box.x : to === "right" ? bounds.right - (box.x + box.w) : to === "center" ? (bounds.left + bounds.right) / 2 - (box.x + box.w / 2) : 0;
        const dy = to === "top" ? bounds.top - box.y : to === "bottom" ? bounds.bottom - (box.y + box.h) : to === "middle" ? (bounds.top + bounds.bottom) / 2 - (box.y + box.h / 2) : 0;
        shift(item, Math.round(dx), Math.round(dy));
      }
    } else if (op.op === "distribute") {
      const horizontal = (op.axis ?? "x") !== "y";
      const entries = boxesOf(targets(op)).sort((a, b) => (horizontal ? a.box.x - b.box.x : a.box.y - b.box.y));
      if (entries.length < 2) continue;
      const start = (box) => (horizontal ? box.x : box.y);
      const length = (box) => (horizontal ? box.w : box.h);
      const fixed = Number.isFinite(Number(op.gap));
      const first = entries[0].box;
      const last = entries.at(-1).box;
      const free = start(last) + length(last) - start(first) - entries.reduce((total, entry) => total + length(entry.box), 0);
      const gap = fixed ? Number(op.gap) : free / (entries.length - 1);
      let cursor = start(first);
      for (const { item, box } of entries) {
        const delta = Math.round(cursor - start(box));
        shift(item, horizontal ? delta : 0, horizontal ? 0 : delta);
        cursor += length(box) + gap;
      }
    } else if (op.op === "tidy") {
      const entries = readingOrder(boxesOf(targets(op)));
      if (!entries.length) continue;
      const bounds = spanOf(entries.map((entry) => entry.box));
      const columns = Math.max(1, Math.min(entries.length, Number.isInteger(op.columns) && op.columns > 0 ? op.columns : Math.ceil(Math.sqrt(entries.length))));
      const gap = Number.isFinite(Number(op.gap)) ? Number(op.gap) : GAP;
      const widths = Array.from({ length: columns }, (_, column) => Math.max(...entries.filter((_, index) => index % columns === column).map((entry) => entry.box.w)));
      const rows = Math.ceil(entries.length / columns);
      const heights = Array.from({ length: rows }, (_, row) => Math.max(...entries.slice(row * columns, row * columns + columns).map((entry) => entry.box.h)));
      const originX = Number.isFinite(Number(op.x)) ? Number(op.x) : bounds.left;
      const originY = Number.isFinite(Number(op.y)) ? Number(op.y) : bounds.top;
      entries.forEach(({ item, box }, index) => {
        const column = index % columns;
        const row = Math.floor(index / columns);
        const x = originX + widths.slice(0, column).reduce((total, width) => total + width + gap, 0);
        const y = originY + heights.slice(0, row).reduce((total, height) => total + height + gap, 0);
        shift(item, Math.round(x - box.x), Math.round(y - box.y));
      });
    } else if (op.op === "fit") {
      for (const section of targets(op).filter((item) => item.type === "section")) fitSection(section, Number.isFinite(Number(op.padding)) ? Number(op.padding) : GAP);
    } else if (op.op === "replace") {
      if (typeof op.find !== "string" || !op.find) throw new Error("replace needs find, the text to look for");
      const pattern = new RegExp(op.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), op.case ? "g" : "gi");
      const swap = (text) => String(text).replace(pattern, () => String(op.with ?? ""));
      const pool = op.ids || op.where || op.id !== undefined ? targets(op) : Object.values(items);
      for (const item of pool) {
        if (item.type === "table") {
          const rows = item.rows.map((row) => row.map(swap));
          if (JSON.stringify(rows) !== JSON.stringify(item.rows)) update(item.id, { rows });
        } else if (typeof item.text === "string" && item.text && swap(item.text) !== item.text) update(item.id, { text: swap(item.text) });
      }
    }
    else if (op.op === "connect") add({ type: "connector", from: endpointOf(op.from), to: endpointOf(op.to), text: op.text ?? "", color: op.color, end: op.end, start: op.start, style: op.style, dash: op.dash }, op.ref);
    else if (op.op === "diagram") {
      const drawing = drawingOf(op.mermaid);
      if (drawing) {
        placeDrawing(drawing, op);
        place = autoPlacer(items);
        continue;
      }
      const plan = mermaidLayout(op.mermaid, { name: typeof op.name === "string" && op.name.trim() ? op.name.trim() : null });
      const total = plan.nodes.length + plan.edges.length + plan.groups.length + (plan.frame ? 1 : 0);
      if (Object.keys(items).length + total > MAX_ITEMS) throw new Error(`this diagram would pass the ${MAX_ITEMS} items a board holds`);
      const box = contentBox(items);
      const origin = Number.isFinite(Number(op.x)) && Number.isFinite(Number(op.y)) ? { x: Number(op.x), y: Number(op.y) } : box ? { x: Math.round(box.right + GAP * 3), y: Math.round(box.top) } : { x: 0, y: 0 };
      const spot = (part) => ({ x: origin.x + part.x, y: origin.y + part.y, w: part.w, h: part.h });
      const made = new Map();
      for (const group of plan.groups) made.set(group.id, add({ type: "section", text: group.title, color: "gray", ...spot(group) }, group.id).id);
      if (plan.frame) add({ type: "section", text: op.name.trim(), color: "gray", ...spot(plan.frame) }, op.ref);
      for (const node of plan.nodes) made.set(node.id, add({ type: "shape", shape: node.shape, text: node.label, color: op.color ?? "blue", size: 16, ...spot(node) }, node.id).id);
      for (const edge of plan.edges) {
        if (!made.has(edge.from) || !made.has(edge.to)) continue;
        const [fromSide, toSide] = edgeSides(plan.direction, edge.span, edge.self);
        const end = (id, side) => (side ? { id: made.get(id), side } : { id: made.get(id) });
        add({ type: "connector", from: end(edge.from, fromSide), to: end(edge.to, toSide), text: edge.label, color: "ink", style: "elbow", dash: edge.dash, start: edge.start, end: edge.end });
      }
      place = autoPlacer(items);
    }
    else if (op.op === "group" && op.section !== undefined) {
      const section = items[resolve(op.section)];
      if (!section || section.type !== "section") throw new Error(`no section "${op.section}" on this board`);
      const already = new Set(sectionMembers(section, items).map((item) => item.id));
      const incoming = (op.ids ?? []).map(resolve).map((id) => items[id]).filter((item) => item && item.type !== "connector" && item.type !== "section" && !already.has(item.id));
      if (!incoming.length) continue;
      const lowest = Math.max(section.y + 56 - GAP / 2, ...[...already].map((id) => { const box = itemBox(items[id], items); return box.y + box.h; }));
      const right = section.x + Math.max(section.w, GAP * 2 + Math.max(...incoming.map((item) => itemBox(item, items).w))) - GAP;
      let cursor = { x: section.x + GAP, y: lowest + GAP / 2 };
      let rowHeight = 0;
      for (const item of incoming) {
        const box = itemBox(item, items);
        if (cursor.x > section.x + GAP && cursor.x + box.w > right) {
          cursor = { x: section.x + GAP, y: cursor.y + rowHeight + GAP / 2 };
          rowHeight = 0;
        }
        shift(item, Math.round(cursor.x - box.x), Math.round(cursor.y - box.y));
        cursor.x += box.w + GAP / 2;
        rowHeight = Math.max(rowHeight, box.h);
      }
      const grown = spanOf([itemBox(items[section.id], items), ...incoming.map((item) => { const box = itemBox(items[item.id], items); return { x: box.x - GAP, y: box.y, w: box.w + GAP * 2, h: box.h + GAP }; })]);
      update(section.id, { w: Math.round(grown.right - section.x), h: Math.round(grown.bottom - section.y) });
    }
    else if (op.op === "group") {
      const members = (op.ids ?? []).map(resolve).map((id) => items[id]).filter((item) => item && item.type !== "connector" && item.type !== "section");
      if (!members.length) continue;
      const section = add({ type: "section", text: op.name ?? "", color: op.color, x: op.x, y: op.y, w: 10, h: 10 }, op.ref);
      const { moves, w, h } = gridInside(section, members);
      update(section.id, { w, h });
      for (const move of moves) update(move.id, { x: move.x, y: move.y });
      if (!Number.isFinite(Number(op.x))) {
        const others = { ...items };
        delete others[section.id];
        for (const member of members) delete others[member.id];
        const rest = contentBox(others);
        if (rest) {
          const shiftX = Math.round(rest.right + GAP * 3 - section.x);
          if (section.x <= rest.right + GAP) {
            update(section.id, { x: items[section.id].x + shiftX });
            for (const move of moves) update(move.id, { x: items[move.id].x + shiftX });
          }
        }
      }
    } else if (op.op === "front") for (const item of targets(op)) update(item.id, { z: topZ(items) + 1 });
    else if (op.op === "back") for (const item of targets(op)) update(item.id, { z: Object.values(items).reduce((least, other) => Math.min(least, other.z ?? 0), 0) - 1 });
    else throw new Error(`unknown op "${op.op}"; use ${OP_NAMES.join(", ")}`);
  }
  return { items, ops: out, refs: Object.fromEntries(refs), copies: duplicated };
}

export function applyOps(items, ops) {
  const next = { ...items };
  for (const op of ops) {
    if (op.op === "add" && op.item?.id) next[op.item.id] = op.item;
    else if (op.op === "update" && next[op.id]) next[op.id] = { ...next[op.id], ...op.set };
    else if (op.op === "delete") delete next[op.id];
  }
  return next;
}

export function invertOps(items, ops) {
  const inverse = [];
  let current = { ...items };
  for (const op of ops) {
    if (op.op === "add") inverse.unshift({ op: "delete", id: op.item.id });
    else if (op.op === "delete" && current[op.id]) inverse.unshift({ op: "add", item: current[op.id] });
    else if (op.op === "update" && current[op.id]) {
      const before = {};
      for (const key of Object.keys(op.set)) before[key] = current[op.id][key];
      inverse.unshift({ op: "update", id: op.id, set: before });
    }
    current = applyOps(current, [op]);
  }
  return inverse;
}

export function sortedItems(items) {
  const rank = (item) => (item.type === "section" ? 0 : 1);
  return Object.values(items).sort((a, b) => rank(a) - rank(b) || (a.z ?? 0) - (b.z ?? 0) || String(a.id).localeCompare(String(b.id)));
}

export function summarize(board, { limit = 26000, all = null } = {}) {
  const items = board.items;
  const everything = all ?? items;
  const sections = Object.values(everything).filter((item) => item.type === "section");
  const area = (box) => box.w * box.h;
  const sectionOf = (item) => {
    if (item.type === "connector") return undefined;
    const box = itemBox(item, everything);
    return sections
      .filter((section) => section.id !== item.id && inside(box, section) && (item.type !== "section" || area(section) > area(box)))
      .sort((a, b) => area(a) - area(b))[0]?.id;
  };
  const round = (value) => Math.round(value);
  const cell = (text) => (text.length > 120 ? `${text.slice(0, 120)}…` : text);
  const line = (item) => {
    const entry = { id: item.id, type: item.type };
    if (item.type === "connector") {
      entry.from = item.from.id ?? [round(item.from.x), round(item.from.y)];
      entry.to = item.to.id ?? [round(item.to.x), round(item.to.y)];
    } else {
      const box = itemBox(item, items);
      entry.box = [round(box.x), round(box.y), round(box.w), round(box.h)];
    }
    const room = item.type === "code" ? 2000 : 280;
    if (item.text) entry.text = item.text.length > room ? `${item.text.slice(0, room)}…` : item.text;
    if (item.type === "shape") entry.shape = item.shape;
    if (item.type === "stamp") entry.stamp = item.stamp;
    if (item.type === "screen") entry.screen = item.screen;
    if (item.type === "path") entry.drawing = item.marker ? "highlighter" : "pen";
    if (item.type === "connector") {
      entry.style = item.style ?? "curved";
      if (item.dash === "dashed") entry.dash = "dashed";
      if (item.start === "arrow") entry.start = "arrow";
      if (item.end === "none") entry.end = "none";
      if (item.from.side) entry.fromSide = item.from.side;
      if (item.to.side) entry.toSide = item.to.side;
    }
    if (item.type === "table") {
      entry.rows = item.rows.map((row) => row.map(cell));
      entry.header = item.header !== false;
      if (item.widths) entry.widths = item.widths;
    }
    if (item.type === "image") entry.image = item.src || null;
    if (item.type === "link") entry.url = item.url;
    if (item.type === "code") entry.lang = item.lang;
    if (item.size !== undefined) entry.size = item.size;
    if (item.bold) entry.bold = true;
    if (item.align) entry.align = item.align;
    if (item.locked) entry.locked = true;
    if (item.color && item.type !== "path") entry.color = item.color;
    const section = sectionOf(item);
    if (section) entry.in = section;
    return entry;
  };
  const list = sortedItems(items).map(line);
  const box = contentBox(items);
  const result = { rev: board.rev, count: list.length, bounds: box ? [round(box.left), round(box.top), round(box.right), round(box.bottom)] : null, items: list };
  let json = JSON.stringify(result);
  if (json.length <= limit) return result;
  const kept = [];
  let size = 200;
  for (const entry of list) {
    const piece = JSON.stringify(entry).length + 1;
    if (size + piece > limit) break;
    kept.push(entry);
    size += piece;
  }
  return { ...result, items: kept, truncated: `${list.length - kept.length} items left out: read again with near or section to see them` };
}

export function nearFilter(board, { section, near, where, ids } = {}) {
  const narrowed = placeFilter(board, { section, near });
  if (!where && !ids) return narrowed;
  const wanted = Array.isArray(ids) ? new Set(ids) : null;
  const kept = (where ? matching(narrowed.items, where) : Object.values(narrowed.items)).filter((item) => !wanted || wanted.has(item.id));
  return { ...narrowed, items: Object.fromEntries(kept.map((item) => [item.id, item])) };
}

function placeFilter(board, { section, near } = {}) {
  const items = board.items;
  if (section) {
    const target = items[section];
    if (!target) throw new Error(`no section "${section}" on this board`);
    const ids = new Set([target.id, ...sectionMembers(target, items).map((item) => item.id), ...innerSections(target, items).map((item) => item.id)]);
    for (const item of Object.values(items)) if (item.type === "connector" && (ids.has(item.from.id) || ids.has(item.to.id))) ids.add(item.id);
    return { ...board, items: Object.fromEntries([...ids].map((id) => [id, items[id]])) };
  }
  if (Array.isArray(near) && near.length === 4) {
    const [x, y, w, h] = near.map(Number);
    const hit = (box) => box.x < x + w && box.x + box.w > x && box.y < y + h && box.y + box.h > y;
    return { ...board, items: Object.fromEntries(Object.entries(items).filter(([, item]) => hit(itemBox(item, items)))) };
  }
  return board;
}
