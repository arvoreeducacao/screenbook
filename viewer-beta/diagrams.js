import { edgeSides, layoutMermaid } from "./mermaid.js";

const MAX_ITEMS = 400;
const SUPPORTED = "flowchart, sequenceDiagram, stateDiagram, erDiagram, gantt or mindmap";
const OTHER_TYPES = /^(classDiagram(?:-v2)?|pie|journey|timeline|gitGraph|quadrantChart|requirementDiagram|C4\w*|sankey(?:-beta)?|xychart(?:-beta)?|block(?:-beta)?|packet(?:-beta)?|architecture(?:-beta)?|kanban|radar(?:-beta)?|treemap(?:-beta)?|zenuml|info)$/i;
const KIND_NAMES = { sequence: "sequence diagram", state: "state diagram", er: "ER diagram", gantt: "gantt chart", mindmap: "mindmap" };
const DIRECTIONS = { TB: "down", TD: "down", BT: "up", LR: "right", RL: "left" };
const BRANCH_COLORS = ["yellow", "orange", "pink", "teal", "green", "blue", "gray"];
const DAY_MS = 86400000;

const BUILDERS = {
  sequencediagram: sequencePlan,
  statediagram: statePlan,
  "statediagram-v2": statePlan,
  erdiagram: erPlan,
  gantt: ganttPlan,
  mindmap: mindmapPlan,
};

const sum = (list) => list.reduce((total, value) => total + value, 0);
const average = (list) => sum(list) / list.length;
const linesOf = (text) => String(text).split("\n");
const longestLine = (text) => Math.max(0, ...linesOf(text).map((line) => line.length));
const pin = (ref, side) => (side ? { ref, side } : ref);
const isPoint = (end) => end !== null && typeof end === "object" && Number.isFinite(end.x) && Number.isFinite(end.y);
const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const evenNumber = (value) => 2 * Math.round(value / 2);
const wireLabelWidth = (text) => (text ? Math.ceil(longestLine(text) * 7.4) + 20 : 0);

export function diagramPlan(source) {
  const { title, body } = readFrontmatter(sourceLines(source));
  if (!body.length) throw new Error(`the diagram is empty; start it with ${SUPPORTED}`);
  const head = body[0].text;
  const word = head.match(/^[^\s;{:]+/)?.[0] ?? "";
  if (/^(flowchart|graph)(-elk)?$/i.test(word)) return null;
  const build = BUILDERS[word.toLowerCase()];
  if (build) return build(withoutAccessibility(body.slice(1)), title);
  if (OTHER_TYPES.test(word)) throw new Error(`Mermaid "${word}" diagrams are not supported; use ${SUPPORTED}`);
  throw new Error(`the diagram must start with ${SUPPORTED}, not "${head.length > 40 ? `${head.slice(0, 40)}…` : head}"`);
}

function sourceLines(source) {
  return String(source ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((raw, index) => ({ raw: raw.replace(/\s+$/, ""), text: raw.trim(), line: index + 1 }))
    .filter((entry) => entry.text && !entry.text.startsWith("%%"));
}

function readFrontmatter(lines) {
  if (lines[0]?.text !== "---") return { title: null, body: lines };
  const close = lines.findIndex((entry, index) => index > 0 && entry.text === "---");
  if (close < 0) return { title: null, body: lines };
  const titled = lines
    .slice(1, close)
    .map((entry) => entry.raw.match(/^title\s*:\s*(.*)$/))
    .find(Boolean);
  return { title: titled ? cleanText(titled[1].replace(/^'(.*)'$/, "$1")) || null : null, body: lines.slice(close + 1) };
}

function withoutAccessibility(lines) {
  const kept = [];
  let open = false;
  for (const entry of lines) {
    if (open) {
      open = !entry.text.includes("}");
      continue;
    }
    if (/^accDescr\s*\{/.test(entry.text)) open = !entry.text.includes("}");
    else if (!/^acc(Title|Descr)\s*:/.test(entry.text)) kept.push(entry);
  }
  return kept;
}

function cleanText(raw) {
  let text = String(raw ?? "").trim();
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1);
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/&?#(\d{1,7});/g, (match, code) => (Number(code) <= 0x10ffff ? String.fromCodePoint(Number(code)) : match))
    .replace(/#quot;|&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .trim();
}

function refMaker() {
  const used = new Set();
  return (hint) => {
    const base =
      String(hint ?? "")
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .replace(/[^A-Za-z0-9_-]+/g, "_")
        .replace(/^[_-]+|[_-]+$/g, "")
        .slice(0, 34) || "item";
    let ref = base;
    for (let count = 2; used.has(ref); count++) ref = `${base}-${count}`;
    used.add(ref);
    return ref;
  };
}

function ensureRoom(kind, count) {
  if (count > MAX_ITEMS) throw new Error(`this ${KIND_NAMES[kind]} needs at least ${count} board items, more than the ${MAX_ITEMS} a diagram can draw; split it into smaller diagrams`);
}

function finishPlan(kind, title, sections, bodies, wires) {
  const items = [...sections, ...bodies, ...wires];
  ensureRoom(kind, items.length);
  const solids = [...sections, ...bodies];
  const ends = () => wires.flatMap((wire) => [wire.from, wire.to]).filter(isPoint);
  const left = Math.floor(Math.min(...solids.map((item) => item.x), ...ends().map((end) => end.x)));
  const top = Math.floor(Math.min(...solids.map((item) => item.y), ...ends().map((end) => end.y)));
  for (const item of solids) Object.assign(item, { x: Math.round(item.x - left), y: Math.round(item.y - top), w: Math.round(item.w), h: Math.round(item.h) });
  for (const wire of wires) {
    if (isPoint(wire.from)) wire.from = { x: Math.round(wire.from.x - left), y: Math.round(wire.from.y - top) };
    if (isPoint(wire.to)) wire.to = { x: Math.round(wire.to.x - left), y: Math.round(wire.to.y - top) };
  }
  const width = Math.max(1, ...solids.map((item) => item.x + item.w), ...ends().map((end) => end.x));
  const height = Math.max(1, ...solids.map((item) => item.y + item.h), ...ends().map((end) => end.y));
  return { kind, title: title || null, width, height, items };
}

function shapeSize(label, shape, { minWidth = 140, minHeight = 72, charWidth = 8.5 } = {}) {
  const lines = linesOf(label);
  const longest = Math.max(1, longestLine(label));
  const width = Math.min(300, Math.max(minWidth, Math.round(48 + longest * charWidth)));
  const perLine = Math.max(8, Math.floor((width - 48) / charWidth));
  const rows = lines.reduce((total, line) => total + Math.max(1, Math.ceil(line.length / perLine)), 0);
  const height = Math.max(minHeight, 36 + rows * 21);
  if (shape === "diamond") return [Math.min(400, Math.round(width * 1.5)), Math.round(Math.max(110, height * 1.6))];
  if (shape === "ellipse") return [Math.round(width * 1.25), Math.round(height * 1.2)];
  if (shape === "hexagon") return [width + 40, height];
  if (shape === "rounded") return [width + 16, height];
  if (shape === "star") return [Math.round((width - 12) / 0.44), Math.max(98, 56 + rows * 42)];
  return [width, height];
}

function stickySize(text, size = 14) {
  const charWidth = size * 0.6;
  const w = Math.min(280, Math.max(160, Math.round(longestLine(text) * charWidth + 40)));
  const perLine = Math.max(6, Math.floor((w - 40) / charWidth));
  const rows = linesOf(text).reduce((total, line) => total + Math.max(1, Math.ceil(line.length / perLine)), 0);
  return [w, Math.max(64, Math.round(48 + rows * size * 1.35))];
}

function textItem(text, x, y, size, extra = {}) {
  const w = Math.max(24, Math.ceil(longestLine(text) * size * 0.6) + 12);
  const h = linesOf(text).length * Math.ceil(size * 1.3) + 6;
  return { type: "text", x, y, w, h, text, color: "ink", size, ...extra };
}

function overlap(a, b, margin = 0) {
  return a.x < b.x + b.w + margin && a.x + a.w + margin > b.x && a.y < b.y + b.h + margin && a.y + a.h + margin > b.y;
}

function within(inner, outer, margin = 0) {
  return inner.x >= outer.x + margin && inner.y >= outer.y + margin && inner.x + inner.w <= outer.x + outer.w - margin && inner.y + inner.h <= outer.y + outer.h - margin;
}

function besideBox(target, w, h, side, obstacles, frames = [], gap = 32) {
  const y = target.y + target.h / 2 - h / 2;
  const first = side === "left" ? target.x - gap - w : target.x + target.w + gap;
  let x = first;
  const straddles = (spot, frame) => frame !== target && overlap(spot, frame, 16) && !within(spot, frame, 16);
  for (let tries = 0; tries <= obstacles.length + frames.length; tries++) {
    const spot = { x, y, w, h };
    const hit = obstacles.find((box) => box !== target && overlap(spot, box, 16)) ?? frames.find((frame) => straddles(spot, frame));
    if (!hit) break;
    x = side === "left" ? hit.x - gap - w : hit.x + hit.w + gap;
  }
  return { x, y, moved: x !== first };
}

const SEQUENCE_ARROWS = [
  ["<<-->>", "dashed", "arrow", "arrow"],
  ["<<->>", "solid", "arrow", "arrow"],
  ["-->>", "dashed", "none", "arrow"],
  ["->>", "solid", "none", "arrow"],
  ["--x", "dashed", "none", "arrow"],
  ["-x", "solid", "none", "arrow"],
  ["--)", "dashed", "none", "arrow"],
  ["-)", "solid", "none", "arrow"],
  ["-->", "dashed", "none", "none"],
  ["->", "solid", "none", "none"],
];
const ARROW_LOOKS = new Map(SEQUENCE_ARROWS.map(([arrow, dash, start, end]) => [arrow, { dash, start, end }]));
const SEQUENCE_MESSAGE = new RegExp(`^(.+?)\\s*(${SEQUENCE_ARROWS.map(([arrow]) => escapeRegExp(arrow)).join("|")})\\s*([+-]?)\\s*([^:]+?)\\s*(?::(.*))?$`);
const SEQUENCE_PARTICIPANT = /^(?:create\s+)?(participant|actor)\s+(.+?)(?:\s+as\s+(.+))?$/;
const SEQUENCE_NOTE = /^note\s+(right of|left of|over)\s+([^:]+?)\s*:\s*(.*)$/i;
const SEQUENCE_OPEN = /^(loop|alt|opt|par_over|par|critical|break|rect)\b\s*(.*)$/;
const SEQUENCE_SPLIT = /^(else|and|option)\b\s*(.*)$/;
const SEQUENCE_IGNORED = /^(activate|deactivate|destroy|links?|properties|details|classDef|class|style|linkStyle)\b/;
const SELF_LOOP = 36;
const NOTE_GAP = 16;

function parseSequence(lines) {
  const participants = new Map();
  const events = [];
  const stack = [];
  let title = null;
  let numbering = null;
  const meet = (raw, kind, alias) => {
    const id = cleanText(String(raw).replace(/@\{.*\}\s*$/, ""));
    if (!id) return null;
    if (!participants.has(id)) participants.set(id, { id, label: id, kind: "participant" });
    const person = participants.get(id);
    if (kind) person.kind = kind;
    if (alias) person.label = cleanText(alias.replace(/@\{.*\}\s*$/, "")) || id;
    return id;
  };
  for (const { text } of lines) {
    if (text === "end") {
      if (stack.pop() === "block") events.push({ type: "close" });
      continue;
    }
    const titled = text.match(/^title(?:\s*:\s*|\s+)(.+)$/);
    if (titled) {
      title = cleanText(titled[1]);
      continue;
    }
    const counted = text.match(/^autonumber(?:\s+(off)|\s+(\d+)(?:\s+(\d+))?)?$/);
    if (counted) {
      numbering = counted[1] ? null : { next: Number(counted[2] ?? 1), step: Number(counted[3] ?? 1) };
      continue;
    }
    const declared = text.match(SEQUENCE_PARTICIPANT);
    if (declared) {
      meet(declared[2], declared[1], declared[3]);
      continue;
    }
    if (/^box\b/.test(text)) {
      stack.push("box");
      continue;
    }
    const opened = text.match(SEQUENCE_OPEN);
    if (opened) {
      stack.push("block");
      events.push({ type: "open", kind: opened[1] === "par_over" ? "par" : opened[1], label: cleanText(opened[2]) });
      continue;
    }
    const split = text.match(SEQUENCE_SPLIT);
    if (split) {
      if (stack.at(-1) === "block") events.push({ type: "split", kind: split[1], label: cleanText(split[2]) });
      continue;
    }
    const note = text.match(SEQUENCE_NOTE);
    if (note) {
      const targets = note[2].split(",").map((name) => meet(name)).filter(Boolean);
      if (targets.length) events.push({ type: "note", side: note[1].toLowerCase().split(" ")[0], targets: [...new Set(targets)], text: cleanText(note[3]) });
      continue;
    }
    if (SEQUENCE_IGNORED.test(text)) continue;
    const message = text.match(SEQUENCE_MESSAGE);
    if (!message) continue;
    const from = meet(message[1]);
    const to = meet(message[4]);
    if (!from || !to) continue;
    let label = cleanText(message[5] ?? "");
    if (numbering) {
      label = label ? `${numbering.next}. ${label}` : `${numbering.next}.`;
      numbering.next += numbering.step;
    }
    events.push({ type: "message", from, to, text: label, ...ARROW_LOOKS.get(message[2]) });
  }
  while (stack.length) if (stack.pop() === "block") events.push({ type: "close" });
  return { title, participants, events };
}

function sequenceCenters(people, events, slot) {
  const last = people.length - 1;
  const gaps = people.slice(1).map((person, index) => Math.max(220, (people[index].w + person.w) / 2 + 60));
  const needs = [];
  for (const event of events) {
    if (event.type === "message") {
      const a = slot.get(event.from);
      const b = slot.get(event.to);
      if (a !== b) needs.push([Math.min(a, b), Math.max(a, b), wireLabelWidth(event.text) + 48]);
      else if (a < last) needs.push([a, a + 1, SELF_LOOP + 12 + (event.text ? textItem(event.text, 0, 0, 14).w : 0) + 24]);
    } else if (event.type === "note" && event.targets.length === 1) {
      const at = slot.get(event.targets[0]);
      const [w] = stickySize(event.text);
      if (event.side === "right" && at < last) needs.push([at, at + 1, w + NOTE_GAP + 24]);
      if (event.side === "left" && at > 0) needs.push([at - 1, at, w + NOTE_GAP + 24]);
    }
  }
  needs.sort((first, second) => first[1] - first[0] - (second[1] - second[0]));
  for (const [lo, hi, need] of needs) {
    const have = sum(gaps.slice(lo, hi));
    if (have >= need) continue;
    const extra = (need - have) / (hi - lo);
    for (let at = lo; at < hi; at++) gaps[at] += extra;
  }
  const centers = [people[0].w / 2];
  gaps.forEach((gap, index) => centers.push(centers[index] + gap));
  return centers.map(Math.round);
}

function sequenceMessage(event, a, b, cursor, bodies, wires) {
  if (a !== b) {
    const height = 56 + (linesOf(event.text).length - 1) * 18;
    const y = Math.round(cursor + height / 2);
    wires.push({ type: "connector", from: { x: a, y }, to: { x: b, y }, text: event.text, color: "ink", style: "straight", dash: event.dash, start: event.start, end: event.end });
    return cursor + height;
  }
  const label = event.text ? textItem(event.text, a + SELF_LOOP + 12, 0, 14) : null;
  const loopHeight = 32;
  const height = Math.max(loopHeight + 32, (label?.h ?? 0) + 24);
  const top = Math.round(cursor + (height - loopHeight) / 2);
  const bottom = top + loopHeight;
  const side = a + SELF_LOOP;
  const look = { type: "connector", color: "ink", style: "straight", dash: event.dash };
  wires.push(
    { ...look, from: { x: a, y: top }, to: { x: side, y: top }, start: event.start, end: "none" },
    { ...look, from: { x: side, y: top }, to: { x: side, y: bottom }, start: "none", end: "none" },
    { ...look, from: { x: side, y: bottom }, to: { x: a, y: bottom }, start: "none", end: event.end },
  );
  if (label) {
    label.y = Math.round(top + loopHeight / 2 - label.h / 2);
    bodies.push(label);
  }
  return cursor + height;
}

function sequenceNote(event, xs, cursor, makeRef) {
  let [w, h] = stickySize(event.text);
  let x;
  if (event.side === "right") x = xs[0] + NOTE_GAP;
  else if (event.side === "left") x = xs[0] - NOTE_GAP - w;
  else {
    const lo = Math.min(...xs);
    const hi = Math.max(...xs);
    w = Math.max(w, hi - lo + 100);
    x = Math.round((lo + hi) / 2 - w / 2);
  }
  return { type: "sticky", ref: makeRef("note"), x, y: cursor + 10, w, h, text: event.text, color: "yellow", size: 14 };
}

function sequenceRows(events, centers, slot, start, makeRef) {
  const bodies = [];
  const wires = [];
  const blocks = [];
  const open = [];
  let cursor = start;
  for (const event of events) {
    if (event.type === "message") cursor = sequenceMessage(event, centers[slot.get(event.from)], centers[slot.get(event.to)], cursor, bodies, wires);
    else if (event.type === "note") {
      const sticky = sequenceNote(event, event.targets.map((id) => centers[slot.get(id)]), cursor, makeRef);
      bodies.push(sticky);
      cursor += sticky.h + 20;
    } else if (event.type === "open") {
      cursor += 36;
      const block = { kind: event.kind, label: event.label, top: cursor, bottom: cursor, depth: open.length, splits: [] };
      blocks.push(block);
      open.push(block);
      cursor += 14;
    } else if (event.type === "split") {
      cursor += 10;
      open.at(-1)?.splits.push({ y: cursor, kind: event.kind, label: event.label });
      cursor += 36;
    } else if (event.type === "close") {
      const block = open.pop();
      cursor += 10;
      if (block) block.bottom = cursor;
      cursor += 14;
    }
  }
  return { bodies, wires, blocks, bottom: cursor };
}

function blockTitle(kind, label) {
  if (kind === "rect") return "highlight";
  return label ? `${kind} · ${label}` : kind;
}

function sequencePlan(lines, frontTitle) {
  const { title, participants, events } = parseSequence(lines);
  if (!participants.size) throw new Error("the sequence diagram has no participants; add lines like Alice->>Bob: Hello");
  ensureRoom("sequence", participants.size * 3 + events.filter((event) => event.type !== "close").length);
  const makeRef = refMaker();
  const people = [...participants.values()].map((person) => {
    const base = Math.min(300, Math.max(160, Math.round(48 + longestLine(person.label) * 8.5)));
    return { ...person, ref: makeRef(person.id), w: evenNumber(person.kind === "actor" ? base * 1.2 : base) };
  });
  const headerHeight = Math.max(56, 20 + Math.max(...people.map((person) => linesOf(person.label).length)) * 21);
  const slot = new Map(people.map((person, index) => [person.id, index]));
  const centers = sequenceCenters(people, events, slot);
  const rows = sequenceRows(events, centers, slot, headerHeight + 24, makeRef);
  const bottomY = rows.bottom + 20;
  const header = (person, index, y, ref) => ({ type: "shape", ref, x: centers[index] - person.w / 2, y, w: person.w, h: headerHeight, shape: person.kind === "actor" ? "ellipse" : "rect", text: person.label, color: "blue", size: 16 });
  const tops = people.map((person, index) => header(person, index, 0, person.ref));
  const bottoms = people.map((person, index) => header(person, index, bottomY, makeRef(`${person.id}-bottom`)));
  const lifelines = people.map((person, index) => ({ type: "connector", from: { ref: tops[index].ref, side: "s" }, to: { ref: bottoms[index].ref, side: "n" }, color: "ink", style: "straight", dash: "dashed", start: "none", end: "none" }));
  const content = [...tops, ...rows.bodies];
  const left = Math.min(...content.map((item) => item.x));
  const right = Math.max(...content.map((item) => item.x + item.w));
  const deepest = Math.max(0, ...rows.blocks.map((block) => block.depth));
  const sections = [];
  const splitTexts = [];
  const splitWires = [];
  for (const block of rows.blocks) {
    const pad = 20 + 14 * (deepest - block.depth);
    const x = left - pad;
    const w = right - left + pad * 2;
    sections.push({ type: "section", ref: makeRef(block.kind), x, y: block.top, w, h: block.bottom - block.top, text: blockTitle(block.kind, block.label).slice(0, 120), color: block.kind === "rect" ? "blue" : "gray" });
    for (const split of block.splits) {
      splitWires.push({ type: "connector", from: { x, y: split.y }, to: { x: x + w, y: split.y }, color: "ink", style: "straight", dash: "dashed", start: "none", end: "none" });
      splitTexts.push(textItem(split.label ? `${split.kind} · ${split.label}` : split.kind, x + 14, split.y + 8, 14));
    }
  }
  return finishPlan("sequence", title ?? frontTitle, sections, [...tops, ...rows.bodies, ...splitTexts, ...bottoms], [...lifelines, ...rows.wires, ...splitWires]);
}

const STATE_ALIAS = /^state\s+"([^"]*)"\s+as\s+([^\s{<"]+)\s*(?:<<(\w+)>>)?\s*(\{)?$/;
const STATE_ALIAS_AFTER = /^state\s+([^\s{<"]+)\s+as\s+"([^"]*)"\s*(?:<<(\w+)>>)?\s*(\{)?$/;
const STATE_DECLARE = /^state\s+([^\s{<":]+)\s*(?:<<(\w+)>>)?\s*(\{)?$/;
const STATE_DESCRIBE = /^(?:state\s+)?([^\s:{}"]+)\s*:\s*(.+)$/;
const STATE_TRANSITION = /^(\S+?)\s*-->\s*(\S+?)\s*(?::\s*(.*))?$/;
const STATE_NOTE = /^note\s+(left|right)\s+of\s+([^\s:]+)\s*(?::\s*(.*))?$/i;
const STATE_IGNORED = /^(classDef|class|style|linkStyle|click|hide|scale)\b|^--$/;
const STATE_KINDS = new Set(["choice", "fork", "join"]);

function parseState(lines) {
  const chart = { direction: "down", states: new Map(), composites: new Map(), transitions: [], notes: [] };
  const stack = [];
  const scope = () => stack.at(-1) ?? null;
  const touch = (raw) => {
    const id = cleanText(raw);
    if (!chart.states.has(id)) chart.states.set(id, { id, label: null, descriptions: [], kind: "state", scope: scope() });
    return chart.states.get(id);
  };
  const pseudo = (kind) => {
    const id = `[*]${kind}:${scope() ?? ""}`;
    if (!chart.states.has(id)) chart.states.set(id, { id, label: null, descriptions: [], kind, scope: scope() });
    return id;
  };
  const endpoint = (raw, kind) => (raw === "[*]" ? pseudo(kind) : touch(raw).id);
  const declare = (id, label, stereotype, opens) => {
    if (opens) {
      if (!chart.composites.has(id)) chart.composites.set(id, { id, label, parent: scope() });
      else if (label) chart.composites.get(id).label = label;
      stack.push(id);
      return;
    }
    const state = touch(id);
    if (label) state.label = label;
    if (STATE_KINDS.has(stereotype?.toLowerCase())) state.kind = stereotype.toLowerCase();
  };
  for (let index = 0; index < lines.length; index++) {
    const text = lines[index].text.replace(/:::[\w-]+/g, "").trim();
    if (text === "}") {
      stack.pop();
      continue;
    }
    const direction = text.match(/^direction\s+(TB|TD|BT|LR|RL)$/i);
    if (direction) {
      if (!stack.length) chart.direction = DIRECTIONS[direction[1].toUpperCase()];
      continue;
    }
    const note = text.match(STATE_NOTE);
    if (note) {
      let body = note[3];
      if (body === undefined) {
        const gathered = [];
        while (++index < lines.length && !/^end\s*note$/i.test(lines[index].text)) gathered.push(lines[index].text);
        body = gathered.join("\n");
      }
      chart.notes.push({ side: note[1].toLowerCase(), target: cleanText(note[2]), text: cleanText(body) });
      continue;
    }
    const aliased = text.match(STATE_ALIAS);
    if (aliased) {
      declare(cleanText(aliased[2]), cleanText(aliased[1]), aliased[3], Boolean(aliased[4]));
      continue;
    }
    const aliasedAfter = text.match(STATE_ALIAS_AFTER);
    if (aliasedAfter) {
      declare(cleanText(aliasedAfter[1]), cleanText(aliasedAfter[2]), aliasedAfter[3], Boolean(aliasedAfter[4]));
      continue;
    }
    const declared = text.match(STATE_DECLARE);
    if (declared) {
      declare(cleanText(declared[1]), null, declared[2], Boolean(declared[3]));
      continue;
    }
    const transition = text.match(STATE_TRANSITION);
    if (transition) {
      chart.transitions.push({ from: endpoint(transition[1], "start"), to: endpoint(transition[2], "end"), label: cleanText(transition[3] ?? "") });
      continue;
    }
    if (STATE_IGNORED.test(text)) continue;
    const described = text.match(STATE_DESCRIBE);
    if (described) touch(described[1]).descriptions.push(cleanText(described[2]));
    else if (/^[^\s:{}"<>]+$/.test(text)) touch(text);
  }
  return chart;
}

function stateText(node) {
  return [node.label ?? node.id, ...node.descriptions].filter(Boolean).join("\n");
}

function stateLook(node, vertical) {
  if (node.kind === "start") return { shape: "ellipse", w: 28, h: 28, text: "", color: "gray", sizing: ["", "rect"] };
  if (node.kind === "end") return { shape: "ellipse", w: 44, h: 44, text: "●", size: 12, color: "gray", sizing: ["", "rect"] };
  if (node.kind === "fork" || node.kind === "join") return { shape: "rect", w: vertical ? 80 : 10, h: vertical ? 10 : 80, text: "", color: "gray", sizing: [vertical ? "" : "\n\n", "rect"] };
  if (node.kind === "choice" && !node.label && !node.descriptions.length) return { shape: "diamond", w: 48, h: 48, text: "", color: "gray", sizing: ["", "rect"] };
  const shape = node.kind === "choice" ? "diamond" : "rounded";
  const text = stateText(node);
  return { shape, text, color: "blue", sizing: [text, shape] };
}

function stateGraph(chart) {
  const compositeIds = new Set(chart.composites.keys());
  const members = [...chart.states.values()].filter((state) => !compositeIds.has(state.id));
  const composites = [...chart.composites.values()];
  const isGroup = (composite) => members.some((state) => state.scope === composite.id) || composites.some((other) => other.parent === composite.id);
  const groups = composites.filter(isGroup);
  const groupIds = new Set(groups.map((group) => group.id));
  const folded = composites
    .filter((composite) => !groupIds.has(composite.id))
    .map((composite) => {
      const named = chart.states.get(composite.id);
      return { id: composite.id, label: composite.label ?? named?.label ?? null, descriptions: named?.descriptions ?? [], kind: "state", scope: composite.parent };
    });
  const nodes = [...members, ...folded];
  const parentOf = new Map(groups.map((group) => [group.id, group.parent]));
  const insideGroup = (node, groupId) => {
    for (let at = node.scope; at; at = parentOf.get(at)) if (at === groupId) return true;
    return false;
  };
  const edges = chart.transitions.map((transition) => ({ from: transition.from, to: transition.to, label: transition.label, dash: "solid", start: "none", end: "arrow", fromGroup: groupIds.has(transition.from), toGroup: groupIds.has(transition.to) }));
  const links = edges.filter((edge) => !edge.fromGroup && !edge.toGroup && edge.from !== edge.to);
  const boundary = (groupId, outward) => {
    const inner = nodes.filter((node) => insideGroup(node, groupId));
    const ids = new Set(inner.map((node) => node.id));
    const open = inner.filter((node) => !links.some((edge) => (outward ? edge.from === node.id && ids.has(edge.to) : edge.to === node.id && ids.has(edge.from))));
    return open.length ? open.map((node) => node.id) : [(outward ? inner.at(-1) : inner[0]).id];
  };
  const helpers = edges
    .filter((edge) => edge.fromGroup || edge.toGroup)
    .flatMap((edge) => {
      const sources = edge.fromGroup ? boundary(edge.from, true) : [edge.from];
      const targets = edge.toGroup ? boundary(edge.to, false) : [edge.to];
      return sources.flatMap((from) => targets.filter((to) => to !== from).map((to) => ({ from, to, label: "", dash: "solid", start: "none", end: "none", fromGroup: false, toGroup: false, hidden: true })));
    });
  const titles = new Map(
    groups.map((group) => {
      const named = chart.states.get(group.id);
      return [group.id, [group.label ?? named?.label ?? group.id, ...(named?.descriptions ?? [])].filter(Boolean).join(" · ").slice(0, 120)];
    }),
  );
  return { nodes, groups, parentOf, edges: [...edges, ...helpers], titles };
}

function stateRefHint(node) {
  if (node.kind === "start" || node.kind === "end") return node.scope ? `${node.scope}-${node.kind}` : node.kind;
  return node.id;
}

function statePlan(lines, frontTitle) {
  const chart = parseState(lines);
  if (!chart.states.size && !chart.composites.size) throw new Error("the state diagram has no states; add lines like [*] --> Idle");
  ensureRoom("state", chart.states.size + chart.transitions.length + chart.notes.length);
  const vertical = chart.direction === "down" || chart.direction === "up";
  const { nodes, groups, parentOf, edges, titles } = stateGraph(chart);
  ensureRoom("state", nodes.length + groups.length + chart.transitions.length + chart.notes.length);
  const looks = new Map(nodes.map((node) => [node.id, stateLook(node, vertical)]));
  const layout = layoutMermaid({
    direction: chart.direction,
    nodes: nodes.map((node) => ({ id: node.id, label: looks.get(node.id).sizing[0], shape: looks.get(node.id).sizing[1], group: node.scope })),
    edges,
    groups: groups.map((group) => ({ id: group.id, title: titles.get(group.id), parent: group.parent })),
  });
  const makeRef = refMaker();
  const refOf = new Map();
  const depthOf = (id) => {
    let depth = 0;
    for (let at = parentOf.get(id); at; at = parentOf.get(at)) depth += 1;
    return depth;
  };
  const sections = [...layout.groups]
    .sort((a, b) => depthOf(a.id) - depthOf(b.id))
    .map((group) => {
      const ref = makeRef(group.id);
      refOf.set(group.id, ref);
      return { type: "section", ref, x: group.x, y: group.y, w: group.w, h: group.h, text: group.title, color: "gray" };
    });
  const nodeById = new Map(nodes.map((node) => [node.id, node]));
  const shapes = layout.nodes.map((box) => {
    const look = looks.get(box.id);
    const w = look.w ?? box.w;
    const h = look.h ?? box.h;
    const ref = makeRef(stateRefHint(nodeById.get(box.id)));
    refOf.set(box.id, ref);
    return { type: "shape", ref, x: box.x + (box.w - w) / 2, y: box.y + (box.h - h) / 2, w, h, shape: look.shape, text: look.text, color: look.color, size: look.size ?? 16 };
  });
  const wires = layout.edges
    .filter((edge) => !edge.hidden && refOf.has(edge.from) && refOf.has(edge.to))
    .map((edge) => {
      const [fromSide, toSide] = edgeSides(layout.direction, edge.span, edge.self);
      return { type: "connector", from: pin(refOf.get(edge.from), fromSide), to: pin(refOf.get(edge.to), toSide), text: edge.label, color: "ink", style: "elbow", dash: "solid", start: "none", end: "arrow" };
    });
  const obstacles = [...shapes];
  const stickies = [];
  const noteWires = [];
  for (const note of chart.notes) {
    const targetRef = refOf.get(note.target);
    const target = [...shapes, ...sections].find((item) => item.ref === targetRef);
    if (!target || !note.text) continue;
    const [w, h] = stickySize(note.text);
    const spot = besideBox(target, w, h, note.side, obstacles, sections);
    const sticky = { type: "sticky", ref: makeRef("note"), x: spot.x, y: spot.y, w, h, text: note.text, color: "yellow", size: 14 };
    obstacles.push(sticky);
    stickies.push(sticky);
    if (spot.moved) noteWires.push({ type: "connector", from: sticky.ref, to: targetRef, color: "ink", style: "straight", dash: "dashed", start: "none", end: "none" });
  }
  return finishPlan("state", frontTitle, sections, [...shapes, ...stickies], [...wires, ...noteWires]);
}

const ER_SYMBOLS = { "||": "one", "|o": "zero or one", "o|": "zero or one", "}|": "one or more", "|{": "one or more", "}o": "zero or more", "o{": "zero or more" };
const ER_WORDS = {
  "only one": "one",
  "zero or one": "zero or one",
  "one or zero": "zero or one",
  "one or more": "one or more",
  "one or many": "one or more",
  "many(1)": "one or more",
  "1+": "one or more",
  "zero or more": "zero or more",
  "zero or many": "zero or more",
  "many(0)": "zero or more",
  "0+": "zero or more",
  1: "one",
};
const ER_NAME = '("[^"]+"|[^\\s"{}\\[\\]:]+?)';
const ER_RELATION = new RegExp(`^${ER_NAME}\\s*(\\|o|\\|\\||\\}o|\\}\\|)(--|\\.\\.)(o\\||\\|\\||o\\{|\\|\\{)\\s*${ER_NAME}\\s*(?::\\s*(.*))?$`);
const ER_WORD_LIST = Object.keys(ER_WORDS)
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join("|");
const ER_WORDED = new RegExp(`^${ER_NAME}\\s+(${ER_WORD_LIST})\\s+(to|optionally to)\\s+(${ER_WORD_LIST})\\s+${ER_NAME}\\s*(?::\\s*(.*))?$`, "i");
const ER_ENTITY = /^("[^"]+"|[^\s"{}[\]:]+)\s*(?:\[\s*([^\]]*)\])?\s*(\{)?\s*(\})?$/;
const ER_ATTRIBUTE = /^([^\s(]+(?:\([^)]*\))?)\s+([^\s"]+)((?:\s*,?\s*\b(?:PK|FK|UK)\b)*)\s*(?:"([^"]*)")?\s*$/;

function parseEr(lines) {
  const entities = new Map();
  const relations = [];
  let open = null;
  const touch = (raw, alias) => {
    const name = cleanText(raw);
    if (!entities.has(name)) entities.set(name, { name, label: name, attributes: [] });
    const entity = entities.get(name);
    if (alias && cleanText(alias)) entity.label = cleanText(alias);
    return entity;
  };
  for (const { text } of lines) {
    if (open) {
      const closes = text.endsWith("}");
      const body = closes ? text.slice(0, -1).trim() : text;
      const attribute = body.match(ER_ATTRIBUTE);
      if (attribute) open.attributes.push({ type: attribute[1], name: attribute[2], keys: attribute[3].match(/PK|FK|UK/g) ?? [], comment: cleanText(attribute[4] ?? "") });
      if (closes) open = null;
      continue;
    }
    const symbolic = text.match(ER_RELATION);
    if (symbolic) {
      relations.push({ left: touch(symbolic[1]).name, right: touch(symbolic[5]).name, from: ER_SYMBOLS[symbolic[2]], to: ER_SYMBOLS[symbolic[4]], dash: symbolic[3] === ".." ? "dashed" : "solid", label: cleanText(symbolic[6]) });
      continue;
    }
    const worded = text.match(ER_WORDED);
    if (worded) {
      relations.push({ left: touch(worded[1]).name, right: touch(worded[5]).name, from: ER_WORDS[worded[2].toLowerCase()], to: ER_WORDS[worded[4].toLowerCase()], dash: worded[3].toLowerCase() === "to" ? "solid" : "dashed", label: cleanText(worded[6]) });
      continue;
    }
    const entity = text.match(ER_ENTITY);
    if (!entity) continue;
    const found = touch(entity[1], entity[2]);
    if (entity[3] && !entity[4]) open = found;
  }
  return { entities, relations };
}

function tableRowHeight(cell, width, size) {
  const room = Math.max(20, width - 20);
  const lines = linesOf(cell).reduce((total, line) => total + Math.max(1, Math.ceil((line.length * size * 0.58) / room)), 0);
  return Math.max(40, Math.ceil(lines * size * 1.3 + 12));
}

function attributeText(attribute) {
  const keys = attribute.keys.length ? ` ${attribute.keys.join(", ")}` : "";
  const comment = attribute.comment ? ` · ${attribute.comment}` : "";
  return `${attribute.type} ${attribute.name}${keys}${comment}`;
}

function erTable(entity, makeRef) {
  const lines = entity.attributes.map(attributeText);
  const shown = lines.length > 29 ? [...lines.slice(0, 28), `+ ${lines.length - 28} more attributes`] : lines;
  const cells = [entity.label, ...shown].map((cell) => cell.slice(0, 500));
  const width = Math.min(360, Math.max(180, Math.ceil(Math.max(...cells.map(longestLine)) * 14 * 0.62) + 32));
  const h = sum(cells.map((cell) => tableRowHeight(cell, width, 14)));
  return { type: "table", ref: makeRef(entity.name), x: 0, y: 0, w: width, h, rows: cells.map((cell) => [cell]), header: true, widths: [width], color: "blue", size: 14 };
}

function layeredRight(sizes, links, { columnGap = 120, rowGap = 60 } = {}) {
  const count = sizes.length;
  const out = sizes.map(() => []);
  for (const link of links) if (link.from !== link.to) out[link.from].push(link.to);
  const state = new Uint8Array(count);
  const succs = sizes.map(() => []);
  const visit = (node) => {
    state[node] = 1;
    for (const next of out[node]) {
      if (state[next] === 1) continue;
      succs[node].push(next);
      if (!state[next]) visit(next);
    }
    state[node] = 2;
  };
  for (let node = 0; node < count; node++) if (!state[node]) visit(node);
  const preds = sizes.map(() => []);
  succs.forEach((list, node) => list.forEach((next) => preds[next].push(node)));
  const rank = new Array(count).fill(0);
  const incoming = preds.map((list) => list.length);
  const queue = sizes.map((_, node) => node).filter((node) => !incoming[node]);
  while (queue.length) {
    const node = queue.shift();
    for (const next of succs[node]) {
      rank[next] = Math.max(rank[next], rank[node] + 1);
      if (--incoming[next] === 0) queue.push(next);
    }
  }
  for (let changed = true; changed; ) {
    changed = false;
    for (let node = 0; node < count; node++) {
      if (preds[node].length || !succs[node].length) continue;
      const tight = Math.min(...succs[node].map((next) => rank[next])) - 1;
      if (tight > rank[node]) {
        rank[node] = tight;
        changed = true;
      }
    }
  }
  const layers = [];
  sizes.forEach((_, node) => (layers[rank[node]] ??= []).push(node));
  const order = new Float64Array(count);
  const number = (layer) => layer.forEach((node, at) => (order[node] = at));
  layers.forEach(number);
  const sortLayer = (layer, neighbors) => {
    const bary = new Map(layer.map((node) => [node, neighbors[node].length ? average(neighbors[node].map((other) => order[other])) : order[node]]));
    layer.sort((a, b) => bary.get(a) - bary.get(b) || a - b);
    number(layer);
  };
  for (let pass = 0; pass < 4; pass++) {
    if (pass % 2 === 0) for (let at = 1; at < layers.length; at++) sortLayer(layers[at], preds);
    else for (let at = layers.length - 2; at >= 0; at--) sortLayer(layers[at], succs);
  }
  const cross = new Float64Array(count);
  const place = (layer, wanted) => {
    const result = [];
    layer.forEach((node, at) => {
      if (!at) return result.push(wanted[at]);
      const previous = layer[at - 1];
      result.push(Math.max(wanted[at], result[at - 1] + sizes[previous][1] / 2 + rowGap + sizes[node][1] / 2));
    });
    const shift = average(wanted.map((value, at) => value - result[at]));
    layer.forEach((node, at) => (cross[node] = result[at] + shift));
  };
  for (const layer of layers) place(layer, layer.map(() => 0));
  const settle = (layer, neighbors) => place(layer, layer.map((node) => (neighbors[node].length ? average(neighbors[node].map((other) => cross[other])) : cross[node])));
  for (let pass = 0; pass < 3; pass++) {
    if (pass % 2 === 0) for (let at = 1; at < layers.length; at++) settle(layers[at], preds);
    else for (let at = layers.length - 2; at >= 0; at--) settle(layers[at], succs);
  }
  const widest = layers.map((layer) => Math.max(...layer.map((node) => sizes[node][0])));
  const gaps = widest.map(() => columnGap);
  for (const link of links) {
    const low = Math.min(rank[link.from], rank[link.to]);
    if (Math.abs(rank[link.from] - rank[link.to]) === 1) gaps[low] = Math.max(gaps[low], link.room ?? 0);
  }
  const columnX = [0];
  widest.forEach((width, at) => columnX.push(columnX[at] + width + gaps[at]));
  const boxes = sizes.map(([w, h], node) => ({ x: columnX[rank[node]] + (widest[rank[node]] - w) / 2, y: cross[node] - h / 2, w, h }));
  return { boxes, rank };
}

function erPlan(lines, frontTitle) {
  const { entities, relations } = parseEr(lines);
  if (!entities.size) throw new Error("the ER diagram has no entities; add lines like CUSTOMER ||--o{ ORDER : places");
  ensureRoom("er", entities.size + relations.length);
  const makeRef = refMaker();
  const tables = [...entities.values()].map((entity) => erTable(entity, makeRef));
  const index = new Map([...entities.keys()].map((name, at) => [name, at]));
  const texts = relations.map((relation) => [relation.label, `${relation.from} to ${relation.to}`].filter(Boolean).join(" · "));
  const links = relations.map((relation, at) => ({ from: index.get(relation.left), to: index.get(relation.right), room: wireLabelWidth(texts[at]) + 48 }));
  const { boxes, rank } = layeredRight(
    tables.map((table) => [table.w, table.h]),
    links,
  );
  tables.forEach((table, at) => Object.assign(table, { x: boxes[at].x, y: boxes[at].y }));
  const seen = new Map();
  const wires = links.map((link, at) => {
    const [from, to] = rank[link.from] > rank[link.to] ? [link.to, link.from] : [link.from, link.to];
    const span = rank[to] - rank[from];
    const key = `${Math.min(from, to)}:${Math.max(from, to)}`;
    const repeat = seen.get(key) ?? 0;
    seen.set(key, repeat + 1);
    let sides = from === to ? edgeSides("right", 0, true) : edgeSides("right", span);
    if (from !== to && span === 1 && repeat) sides = repeat === 1 ? ["s", "s"] : repeat === 2 ? ["n", "n"] : [null, null];
    return { type: "connector", from: pin(tables[from].ref, sides[0]), to: pin(tables[to].ref, sides[1]), text: texts[at], color: "ink", style: "elbow", dash: relations[at].dash, start: "none", end: "none" };
  });
  return finishPlan("er", frontTitle, [], tables, wires);
}

const GANTT_IGNORED = /^(axisFormat|tickInterval|excludes|includes|todayMarker|weekday|weekend|inclusiveEndDates|topAxis|displayMode|click|classDef|class|style)\b/;
const GANTT_TAGS = new Set(["done", "active", "crit", "milestone"]);
const GANTT_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const GANTT_DURATION = /^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d|w)$/;
const DURATION_DAYS = { ms: 1 / DAY_MS, s: 1 / 86400, m: 1 / 1440, h: 1 / 24, d: 1, w: 7 };
const GANTT_ROW = 44;
const GANTT_BAR = 28;

function dayOf(text) {
  const match = String(text).match(GANTT_DATE);
  if (!match) return null;
  const [year, month, day] = match.slice(1).map(Number);
  const time = Date.UTC(year, month - 1, day);
  const date = new Date(time);
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return time / DAY_MS;
}

function dayLabel(day) {
  const date = new Date(Math.floor(day) * DAY_MS);
  return `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
}

function parseGantt(lines) {
  let title = null;
  let dateFormat = "YYYY-MM-DD";
  const tasks = [];
  const sections = [{ name: null, tasks: [] }];
  for (const { text } of lines) {
    const titled = text.match(/^title\s+(.+)$/);
    if (titled) {
      title = cleanText(titled[1]);
      continue;
    }
    const formatted = text.match(/^dateFormat\s+(.+)$/);
    if (formatted) {
      dateFormat = formatted[1].trim();
      continue;
    }
    if (GANTT_IGNORED.test(text)) continue;
    const section = text.match(/^section\s+(.+)$/);
    if (section) {
      sections.push({ name: cleanText(section[1]), tasks: [] });
      continue;
    }
    const colon = text.indexOf(":");
    if (colon <= 0) continue;
    const parts = text
      .slice(colon + 1)
      .split(",")
      .map((part) => part.trim())
      .filter(Boolean);
    const tags = new Set();
    while (parts.length && GANTT_TAGS.has(parts[0])) tags.add(parts.shift());
    if (!parts.length) continue;
    let [id, start, end] = parts.length >= 3 ? parts : parts.length === 2 ? [null, ...parts] : [null, null, parts[0]];
    if (parts.length === 2 && dayOf(start) === null && !/^after\s/.test(start)) [id, start] = [start, null];
    const task = { name: cleanText(text.slice(0, colon)), id, start, end, tags, section: sections.at(-1) };
    tasks.push(task);
    sections.at(-1).tasks.push(task);
  }
  if (dateFormat !== "YYYY-MM-DD") throw new Error(`gantt dateFormat "${dateFormat}" is not supported; use dateFormat YYYY-MM-DD`);
  return { title, tasks, sections: sections.filter((section) => section.tasks.length) };
}

function resolveGantt(tasks) {
  const byId = new Map(tasks.filter((task) => task.id).map((task) => [task.id, task]));
  const date = (task, text) => {
    const day = dayOf(text);
    if (day === null) throw new Error(`gantt task "${task.name}" has "${text}", which is not a YYYY-MM-DD date or a length like 5d`);
    return day;
  };
  const named = (task, words, word) =>
    words.map((ref) => {
      const found = byId.get(ref);
      if (!found) throw new Error(`gantt task "${task.name}" uses ${word} "${ref}", which is not a task id`);
      return found;
    });
  const startOf = (task, index) => {
    if (task.start === null) {
      if (!index) throw new Error(`the first gantt task "${task.name}" needs a start date, like "${task.name} : 2024-01-01, 3d"`);
      return tasks[index - 1].endDay;
    }
    const after = task.start.match(/^after\s+(.+)$/);
    if (!after) return date(task, task.start);
    const ends = named(task, after[1].trim().split(/\s+/), "after").map((other) => other.endDay);
    return ends.some((end) => end === undefined) ? undefined : Math.max(...ends);
  };
  const endOf = (task, start) => {
    const length = task.end.match(GANTT_DURATION);
    if (length) return start + Number(length[1]) * DURATION_DAYS[length[2]];
    const until = task.end.match(/^until\s+(.+)$/);
    if (!until) return Math.max(start, date(task, task.end));
    const starts = named(task, until[1].trim().split(/\s+/), "until").map((other) => other.startDay);
    return starts.some((value) => value === undefined) ? undefined : Math.max(start, Math.min(...starts));
  };
  for (let progress = true; progress; ) {
    progress = false;
    tasks.forEach((task, index) => {
      if (task.endDay !== undefined) return;
      const start = startOf(task, index);
      if (start === undefined) return;
      const end = endOf(task, start);
      if (end === undefined) return;
      Object.assign(task, { startDay: start, endDay: end });
      progress = true;
    });
  }
  const stuck = tasks.find((task) => task.endDay === undefined);
  if (stuck) throw new Error(`gantt task "${stuck.name}" could not be placed; check its "after" and "until" references for a loop`);
}

function ganttTicks(first, last) {
  const ticks = [];
  if (last - first > 112) {
    const start = new Date(Math.ceil(first) * DAY_MS);
    for (let month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth(), 1)); month.getTime() / DAY_MS <= last; month = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth() + 1, 1))) {
      if (month.getTime() / DAY_MS >= first) ticks.push(month.getTime() / DAY_MS);
    }
  } else {
    const start = Math.ceil(first);
    const weekday = new Date(start * DAY_MS).getUTCDay();
    for (let day = start + ((8 - weekday) % 7); day <= last; day += 7) ticks.push(day);
  }
  return ticks;
}

function ganttColor(tags) {
  if (tags.has("crit")) return "pink";
  if (tags.has("done")) return "gray";
  if (tags.has("active")) return "blue";
  return "teal";
}

function ganttPlan(lines, frontTitle) {
  const { title, tasks, sections } = parseGantt(lines);
  if (!tasks.length) throw new Error('the gantt chart has no tasks; add lines like "Design : des1, 2024-01-01, 5d"');
  ensureRoom("gantt", tasks.length * 2 + sections.length);
  resolveGantt(tasks);
  const first = Math.min(...tasks.map((task) => task.startDay));
  const last = Math.max(...tasks.map((task) => Math.max(task.startDay, task.endDay)));
  const span = Math.max(last - first, 1);
  const perDay = span <= 60 ? 28 : Math.max(4, 1600 / span);
  const column = Math.min(320, Math.max(220, Math.round(Math.max(...tasks.map((task) => longestLine(task.name))) * 7.3 + 40)));
  const timeline = Math.round(span * perDay);
  const xOf = (day) => column + (day - first) * perDay;
  const ticks = ganttTicks(first, last);
  if (!ticks.length || (ticks[0] - first) * perDay >= 56) ticks.unshift(first);
  const bodies = ticks.map((day) => textItem(dayLabel(day), xOf(day), 0, 12, { w: 48, h: 20 }));
  const bands = [];
  const makeRef = refMaker();
  let cursor = 32;
  for (const section of sections) {
    if (section.name !== null) cursor += 40;
    const top = cursor;
    cursor += section.name !== null ? 6 : 0;
    for (const task of section.tasks) {
      const row = cursor;
      const nameLines = Math.min(2, Math.max(1, Math.ceil((task.name.length * 13 * 0.56) / (column - 36))));
      const nameHeight = nameLines * 17 + 4;
      bodies.push(textItem(task.name, 16, row + (GANTT_ROW - nameHeight) / 2, 13, { w: column - 32, h: nameHeight }));
      const look = { type: "shape", ref: makeRef(task.id ?? task.name), text: "", color: ganttColor(task.tags), size: 13 };
      if (task.tags.has("milestone")) bodies.push({ ...look, x: xOf(task.startDay) - 12, y: row + (GANTT_ROW - 24) / 2, w: 24, h: 24, shape: "diamond" });
      else bodies.push({ ...look, x: xOf(task.startDay), y: row + (GANTT_ROW - GANTT_BAR) / 2, w: Math.max(24, (task.endDay - task.startDay) * perDay), h: GANTT_BAR, shape: "rect" });
      cursor += GANTT_ROW;
    }
    if (section.name === null) continue;
    cursor += 6;
    bands.push({ type: "section", ref: makeRef(section.name), x: 0, y: top, w: column + timeline + 48, h: cursor - top, text: section.name.slice(0, 120), color: "gray" });
  }
  return finishPlan("gantt", title ?? frontTitle, bands, bodies, []);
}

const MIND_SHAPES = [
  [/^(.*?)\(\((.*)\)\)$/, "ellipse"],
  [/^(.*?)\)\)(.*)\(\($/, "star"],
  [/^(.*?)\{\{(.*)\}\}$/, "hexagon"],
  [/^(.*?)\[(.*)\]$/, "rect"],
  [/^(.*?)\((.*)\)$/, "rounded"],
  [/^(.*?)\)(.*)\($/, "rounded"],
];
const MIND_GAP = 24;
const MIND_LEVEL_GAP = 80;

function mindText(raw) {
  return cleanText(raw).replace(/^`(.*)`$/s, "$1").replace(/\*\*/g, "").replace(/`/g, "").trim();
}

function mindNode(text) {
  const stripped = text.replace(/\s*:::.*$/, "").trim();
  for (const [pattern, shape] of MIND_SHAPES) {
    const match = stripped.match(pattern);
    if (match && /^[^\s()[\]{}]*$/.test(match[1])) return { id: match[1], label: mindText(match[2]) || match[1], shape, explicit: true };
  }
  return { id: "", label: mindText(stripped), shape: "rounded", explicit: false };
}

function parseMindmap(lines) {
  const nodes = [];
  const stack = [];
  for (const entry of lines) {
    if (/^::icon\(/.test(entry.text) || entry.text.startsWith(":::")) continue;
    const parsed = mindNode(entry.text);
    if (!parsed.label) continue;
    const indent = entry.raw.match(/^[\t ]*/)[0].replace(/\t/g, "    ").length;
    while (stack.length && stack.at(-1).indent >= indent) stack.pop();
    const parent = stack.at(-1)?.node ?? nodes[0] ?? null;
    const node = { ...parsed, parent, children: [], depth: parent ? parent.depth + 1 : 0 };
    parent?.children.push(node);
    nodes.push(node);
    stack.push({ indent, node });
  }
  return nodes;
}

function measureTree(node) {
  node.children.forEach(measureTree);
  const block = sum(node.children.map((child) => child.span)) + MIND_GAP * Math.max(0, node.children.length - 1);
  node.span = Math.max(node.h, block);
}

function placeTree(node, top) {
  if (!node.children.length) {
    node.y = top + (node.span - node.h) / 2;
    return;
  }
  const block = sum(node.children.map((child) => child.span)) + MIND_GAP * (node.children.length - 1);
  let cursor = top + (node.span - block) / 2;
  for (const child of node.children) {
    placeTree(child, cursor);
    cursor += child.span + MIND_GAP;
  }
  const middle = (node.children[0].y + node.children[0].h / 2 + node.children.at(-1).y + node.children.at(-1).h / 2) / 2;
  node.y = Math.min(Math.max(middle - node.h / 2, top), top + node.span - node.h);
}

function paintBranch(node, color) {
  node.color = color;
  node.children.forEach((child) => paintBranch(child, color));
}

function mindmapPlan(lines, frontTitle) {
  const nodes = parseMindmap(lines);
  if (!nodes.length) throw new Error("the mindmap is empty; add a root line and indented children under it");
  ensureRoom("mindmap", nodes.length * 2 - 1);
  const makeRef = refMaker();
  const [root] = nodes;
  if (!root.explicit) root.shape = "ellipse";
  for (const node of nodes) {
    [node.w, node.h] = node === root ? shapeSize(node.label, node.shape, { charWidth: 9.6 }) : shapeSize(node.label, node.shape, { minWidth: 120, minHeight: 56 });
    node.ref = makeRef(node.id || node.label);
  }
  root.color = "violet";
  root.children.forEach((child, index) => paintBranch(child, BRANCH_COLORS[index % BRANCH_COLORS.length]));
  const widest = [];
  for (const node of nodes) widest[node.depth] = Math.max(widest[node.depth] ?? 0, node.w);
  const columnX = [0];
  for (let depth = 1; depth < widest.length; depth++) columnX.push(columnX[depth - 1] + widest[depth - 1] + MIND_LEVEL_GAP);
  measureTree(root);
  placeTree(root, 0);
  const shapes = nodes.map((node) => ({
    type: "shape",
    ref: node.ref,
    x: columnX[node.depth],
    y: node.y,
    w: node.w,
    h: node.h,
    shape: node.shape,
    text: node.label,
    color: node.color,
    size: node === root ? 18 : 16,
    ...(node === root ? { bold: true } : {}),
  }));
  const wires = nodes.slice(1).map((node) => ({ type: "connector", from: { ref: node.parent.ref, side: "e" }, to: { ref: node.ref, side: "w" }, color: "ink", style: "curved", dash: "solid", start: "none", end: "none" }));
  return finishPlan("mindmap", frontTitle, [], shapes, wires);
}
