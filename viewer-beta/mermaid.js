export const MAX_DIAGRAM_NODES = 300;
export const MAX_DIAGRAM_EDGES = 600;
export const DIAGRAM_SUPPORT =
  'Mermaid flowcharts only: start with "flowchart TD" or "graph LR" (TD, TB, LR, RL, BT); nodes A[box], A(rounded), A([rounded]), A((circle)), A{decision}, A[(database)], A[/input/], A[/trapezoid\\], A[[subroutine]], A>flag], A{{hexagon}}; edges -->, ---, -.->, ==> with |label| or -- label -->; subgraph title ... end; %% comments';

const DIRECTIONS = { TB: "down", TD: "down", BT: "up", LR: "right", RL: "left" };
const HEADER = /^(flowchart|graph)(?:\s+([A-Za-z]{2}))?\s*$/i;
const OTHER = /^(sequenceDiagram|classDiagram(?:-v2)?|stateDiagram(?:-v2)?|erDiagram|gantt|pie|journey|mindmap|timeline|gitGraph|quadrantChart|requirementDiagram|C4\w*|sankey(?:-beta)?|xychart(?:-beta)?|block(?:-beta)?|packet(?:-beta)?|architecture(?:-beta)?|kanban|radar(?:-beta)?|treemap(?:-beta)?)\b/;
const IGNORED = /^(classDef|class|style|linkStyle|click|accTitle|accDescr|direction)\b/;
const NODE_ID = /[\p{L}\p{N}_]+(?:-[\p{L}\p{N}_]+)*/uy;
const CLASS_SUFFIX = /:::[\w-]+/y;
const OPENERS = [
  { open: "(((", close: [")))"], shape: "ellipse" },
  { open: "([", close: ["])"], shape: "rounded" },
  { open: "[(", close: [")]"], shape: "cylinder" },
  { open: "((", close: ["))"], shape: "ellipse" },
  { open: "[[", close: ["]]"], shape: "process" },
  { open: "[/", close: ["/]", "\\]"], shape: "parallelogram", closing: { "\\]": "trapezoid" } },
  { open: "[\\", close: ["\\]", "/]"], shape: "parallelogram" },
  { open: "{{", close: ["}}"], shape: "hexagon" },
  { open: "[", close: ["]"], shape: "rect" },
  { open: "(", close: [")"], shape: "rounded" },
  { open: "{", close: ["}"], shape: "diamond" },
  { open: ">", close: ["]"], shape: "chevron" },
];
const TIP = "(?:>|[xo](?=[\\s|]|$))?";
const EDGES = [
  { re: new RegExp(`<?-\\.\\s+(.+?)\\s*\\.-+${TIP}`, "y"), dash: "dashed" },
  { re: new RegExp(`<?==\\s+(.+?)\\s*={2,}${TIP}`, "y"), dash: "solid" },
  { re: new RegExp(`<?--\\s+(.+?)\\s*-{2,}${TIP}`, "y"), dash: "solid" },
  { re: new RegExp(`<?-\\.+-${TIP}`, "y"), dash: "dashed" },
  { re: new RegExp(`<?={2,}${TIP}`, "y"), dash: "solid" },
  { re: new RegExp(`<?-{2,}${TIP}`, "y"), dash: "solid" },
  { re: /~{3,}/y, hidden: true },
];

function cleanLabel(raw) {
  let text = String(raw ?? "").trim();
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) text = text.slice(1, -1);
  if (text.length >= 2 && text.startsWith("`") && text.endsWith("`")) text = text.slice(1, -1);
  return text
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/?[a-z][^>]*>/gi, "")
    .replace(/#quot;|&quot;/g, '"')
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

function statements(source) {
  const out = [];
  String(source ?? "")
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .forEach((text, index) => {
      if (text.trim().startsWith("%%")) return;
      let quoted = false;
      let start = 0;
      for (let at = 0; at <= text.length; at++) {
        const char = text[at];
        if (char === '"') quoted = !quoted;
        if (at === text.length || (char === ";" && !quoted)) {
          const piece = text.slice(start, at).trim();
          if (piece) out.push({ text: piece, line: index + 1 });
          start = at + 1;
        }
      }
    });
  return out;
}

function skipFrontmatter(list) {
  if (list[0]?.text !== "---") return list;
  const close = list.findIndex((entry, index) => index > 0 && entry.text === "---");
  return close < 0 ? list : list.slice(close + 1);
}

function createGraph() {
  const nodes = new Map();
  const groups = [];
  const stack = [];
  const edges = [];
  return {
    nodes,
    groups,
    stack,
    edges,
    touch(id, label, shape) {
      let node = nodes.get(id);
      if (!node) {
        node = { id, label: id, shape: "rect", group: null, defined: false };
        nodes.set(id, node);
      }
      if (stack.length) node.group = stack.at(-1).id;
      if (label !== undefined) {
        node.label = label;
        node.defined = true;
      }
      if (shape !== undefined) {
        node.shape = shape;
        node.defined = true;
      }
      return id;
    },
  };
}

function subgraphOf(rest, count) {
  const titled = rest.match(/^([\p{L}\p{N}_-]+)\s*\[(.*)\]$/u);
  if (titled) return { id: titled[1], title: cleanLabel(titled[2]) };
  const quoted = rest.match(/^"(.*)"$/);
  if (quoted) return { id: `subgraph-${count + 1}`, title: cleanLabel(quoted[1]) };
  if (/^[\p{L}\p{N}_-]+$/u.test(rest)) return { id: rest, title: rest };
  return { id: rest || `subgraph-${count + 1}`, title: cleanLabel(rest) };
}

function readChain(entry, graph) {
  const { text, line } = entry;
  let pos = 0;
  const fail = (what) => {
    throw new Error(`Mermaid line ${line}: ${what} ("${text.length > 80 ? `${text.slice(0, 80)}…` : text}"). ${DIAGRAM_SUPPORT}`);
  };
  const skip = () => {
    while (pos < text.length && /\s/.test(text[pos])) pos++;
  };
  const readNode = () => {
    NODE_ID.lastIndex = pos;
    const found = NODE_ID.exec(text);
    if (!found) fail(`expected a node id at "${text.slice(pos, pos + 20)}"`);
    pos = NODE_ID.lastIndex;
    const id = found[0];
    if (text.startsWith("@{", pos)) fail(`the A@{ shape: … } syntax is not supported for ${id}`);
    const opener = OPENERS.find((entry) => text.startsWith(entry.open, pos));
    let label;
    let shape;
    if (opener) {
      pos += opener.open.length;
      let raw;
      if (text[pos] === '"') {
        const close = text.indexOf('"', pos + 1);
        if (close < 0) fail(`the quoted label of ${id} is not closed`);
        raw = text.slice(pos + 1, close);
        pos = close + 1;
        while (text[pos] === " ") pos++;
        const closer = opener.close.find((candidate) => text.startsWith(candidate, pos));
        if (!closer) fail(`the shape of ${id} is not closed with ${opener.close[0]}`);
        pos += closer.length;
        shape = opener.closing?.[closer];
      } else {
        const ends = opener.close
          .map((candidate) => [text.indexOf(candidate, pos), candidate])
          .filter(([at]) => at >= 0)
          .sort((a, b) => a[0] - b[0]);
        if (!ends.length) fail(`the shape of ${id} is not closed with ${opener.close[0]}`);
        raw = text.slice(pos, ends[0][0]);
        pos = ends[0][0] + ends[0][1].length;
        shape = opener.closing?.[ends[0][1]];
      }
      label = cleanLabel(raw);
      shape ??= opener.shape;
    }
    CLASS_SUFFIX.lastIndex = pos;
    if (CLASS_SUFFIX.exec(text)) pos = CLASS_SUFFIX.lastIndex;
    return graph.touch(id, label, shape);
  };
  const readGroup = () => {
    const group = [readNode()];
    for (;;) {
      skip();
      if (text[pos] !== "&") return group;
      pos++;
      skip();
      group.push(readNode());
    }
  };
  const readEdge = () => {
    for (const form of EDGES) {
      form.re.lastIndex = pos;
      const match = form.re.exec(text);
      if (!match) continue;
      pos = form.re.lastIndex;
      const raw = match[0];
      let label = match[1] !== undefined ? cleanLabel(match[1]) : "";
      skip();
      if (text[pos] === "|") {
        const close = text.indexOf("|", pos + 1);
        if (close < 0) fail("an edge label |…| is not closed");
        label = cleanLabel(text.slice(pos + 1, close));
        pos = close + 1;
      }
      return { hidden: Boolean(form.hidden), label, dash: form.dash ?? "solid", start: raw.startsWith("<") ? "arrow" : "none", end: /[>xo]$/.test(raw) ? "arrow" : "none" };
    }
    return null;
  };
  skip();
  let left = readGroup();
  for (;;) {
    skip();
    if (pos >= text.length) return;
    const edge = readEdge();
    if (!edge) fail(`expected an arrow such as --> at "${text.slice(pos, pos + 20)}"`);
    skip();
    if (pos >= text.length) fail("an arrow points to nothing");
    const right = readGroup();
    if (!edge.hidden) {
      for (const from of left) for (const to of right) graph.edges.push({ from, to, label: edge.label, dash: edge.dash, start: edge.start, end: edge.end });
    }
    left = right;
  }
}

export function parseMermaid(source) {
  const list = skipFrontmatter(statements(source));
  if (!list.length) throw new Error(`the diagram is empty. ${DIAGRAM_SUPPORT}`);
  const head = list[0].text;
  const other = head.match(OTHER);
  if (other) throw new Error(`the Mermaid "${other[1]}" diagram is not supported. ${DIAGRAM_SUPPORT}`);
  const header = head.match(HEADER);
  if (!header) throw new Error(`the diagram must start with "flowchart" or "graph", not "${head.slice(0, 40)}". ${DIAGRAM_SUPPORT}`);
  const wanted = (header[2] ?? "TD").toUpperCase();
  if (!DIRECTIONS[wanted]) throw new Error(`unknown direction "${header[2]}"; use TD, TB, LR, RL or BT`);
  const graph = createGraph();
  for (const entry of list.slice(1)) {
    const word = entry.text.split(/\s+/)[0];
    if (word === "subgraph") {
      const made = subgraphOf(entry.text.slice(8).trim(), graph.groups.length);
      if (graph.groups.some((group) => group.id === made.id)) made.id = `${made.id}-${graph.groups.length + 1}`;
      const group = { ...made, parent: graph.stack.at(-1)?.id ?? null };
      graph.groups.push(group);
      graph.stack.push(group);
    } else if (word === "end" && entry.text === "end") {
      if (!graph.stack.length) throw new Error(`Mermaid line ${entry.line}: "end" without a subgraph`);
      graph.stack.pop();
    } else if (!IGNORED.test(entry.text)) readChain(entry, graph);
    if (graph.nodes.size > MAX_DIAGRAM_NODES) throw new Error(`a diagram takes at most ${MAX_DIAGRAM_NODES} nodes`);
    if (graph.edges.length > MAX_DIAGRAM_EDGES) throw new Error(`a diagram takes at most ${MAX_DIAGRAM_EDGES} edges`);
  }
  if (graph.stack.length) throw new Error(`the subgraph "${graph.stack.at(-1).title}" is not closed with end`);
  const groupIds = new Set(graph.groups.map((group) => group.id));
  for (const id of groupIds) if (graph.nodes.has(id) && !graph.nodes.get(id).defined) graph.nodes.delete(id);
  const nodes = [...graph.nodes.values()].map(({ defined, ...node }) => node);
  if (!nodes.length) throw new Error(`the diagram has no nodes. ${DIAGRAM_SUPPORT}`);
  const known = (id) => graph.nodes.has(id) || groupIds.has(id);
  const edges = graph.edges.filter((edge) => known(edge.from) && known(edge.to)).map((edge) => ({ ...edge, fromGroup: !graph.nodes.has(edge.from), toGroup: !graph.nodes.has(edge.to) }));
  return { direction: DIRECTIONS[wanted], nodes, edges, groups: graph.groups };
}

function nodeSize(label, shape) {
  const lines = String(label).split("\n");
  const longest = Math.max(1, ...lines.map((line) => line.length));
  const width = Math.min(300, Math.max(140, Math.round(48 + longest * 8.5)));
  const perLine = Math.max(8, Math.floor((width - 48) / 8.5));
  const rows = lines.reduce((total, line) => total + Math.max(1, Math.ceil(line.length / perLine)), 0);
  let w = width;
  let h = Math.max(72, 36 + rows * 21);
  if (shape === "diamond") {
    w = Math.min(400, Math.round(w * 1.5));
    h = Math.round(Math.max(110, h * 1.6));
  } else if (shape === "ellipse") {
    w = Math.round(w * 1.25);
    h = Math.round(h * 1.2);
  } else if (shape === "hexagon") w += 40;
  else if (shape === "parallelogram" || shape === "trapezoid") w += 50;
  else if (shape === "chevron") w += 40;
  else if (shape === "process") w += 24;
  else if (shape === "cylinder") h += 28;
  else if (shape === "rounded") w += 16;
  return [w, h];
}

const average = (list) => list.reduce((total, value) => total + value, 0) / list.length;

export function layoutMermaid(graph, { name } = {}) {
  const vertical = graph.direction === "down" || graph.direction === "up";
  const nodes = graph.nodes.map((node) => {
    const [w, h] = nodeSize(node.label, node.shape);
    return { ...node, w, h };
  });
  const count = nodes.length;
  const index = new Map(nodes.map((node, at) => [node.id, at]));
  const links = graph.edges.filter((edge) => !edge.fromGroup && !edge.toGroup && edge.from !== edge.to);
  const out = nodes.map(() => []);
  links.forEach((edge, at) => out[index.get(edge.from)].push(at));
  const state = new Uint8Array(count);
  const back = new Set();
  const visit = (node) => {
    state[node] = 1;
    for (const at of out[node]) {
      const next = index.get(links[at].to);
      if (state[next] === 1) back.add(at);
      else if (state[next] === 0) visit(next);
    }
    state[node] = 2;
  };
  for (let node = 0; node < count; node++) if (!state[node]) visit(node);
  const preds = nodes.map(() => []);
  const succs = nodes.map(() => []);
  const incoming = new Array(count).fill(0);
  links.forEach((edge, at) => {
    if (back.has(at)) return;
    const from = index.get(edge.from);
    const to = index.get(edge.to);
    succs[from].push(to);
    preds[to].push(from);
    incoming[to] += 1;
  });
  const rank = new Array(count).fill(0);
  const queue = nodes.map((_, at) => at).filter((at) => incoming[at] === 0);
  while (queue.length) {
    const node = queue.shift();
    for (const next of succs[node]) {
      rank[next] = Math.max(rank[next], rank[node] + 1);
      if (--incoming[next] === 0) queue.push(next);
    }
  }
  const layers = [];
  nodes.forEach((_, at) => (layers[rank[at]] ??= []).push(at));
  const parentOf = new Map(graph.groups.map((group) => [group.id, group.parent]));
  const topGroup = (id) => {
    let group = id;
    while (group && parentOf.get(group)) group = parentOf.get(group);
    return group;
  };
  const order = new Float64Array(count);
  const number = (layer) => layer.forEach((node, at) => (order[node] = at));
  layers.forEach(number);
  const sortLayer = (layer, neighbors) => {
    const bary = new Map(layer.map((node) => [node, neighbors[node].length ? average(neighbors[node].map((other) => order[other])) : order[node]]));
    const keyOf = (pick) => {
      const sums = new Map();
      for (const node of layer) {
        const key = pick(node) ?? `#${node}`;
        sums.set(key, [...(sums.get(key) ?? []), bary.get(node)]);
      }
      return (node) => average(sums.get(pick(node) ?? `#${node}`));
    };
    const outer = keyOf((node) => topGroup(nodes[node].group));
    const inner = keyOf((node) => nodes[node].group);
    layer.sort((a, b) => outer(a) - outer(b) || inner(a) - inner(b) || bary.get(a) - bary.get(b) || a - b);
    number(layer);
  };
  for (let pass = 0; pass < 4; pass++) {
    if (pass % 2 === 0) for (let at = 1; at < layers.length; at++) sortLayer(layers[at], preds);
    else for (let at = layers.length - 2; at >= 0; at--) sortLayer(layers[at], succs);
  }
  const mainSize = (node) => (vertical ? nodes[node].h : nodes[node].w);
  const crossSize = (node) => (vertical ? nodes[node].w : nodes[node].h);
  const rankGap = vertical ? 110 : 90;
  const nodeGap = vertical ? 60 : 50;
  const groupGap = 56;
  const main = new Float64Array(count);
  let cursor = 0;
  for (const layer of layers) {
    const size = Math.max(...layer.map(mainSize));
    for (const node of layer) main[node] = cursor + size / 2;
    cursor += size + rankGap;
  }
  const cross = new Float64Array(count);
  const place = (layer, wanted) => {
    const result = [];
    layer.forEach((node, at) => {
      if (!at) return result.push(wanted[at]);
      const previous = layer[at - 1];
      const gap = nodeGap + (nodes[previous].group !== nodes[node].group ? groupGap : 0);
      result.push(Math.max(wanted[at], result[at - 1] + crossSize(previous) / 2 + gap + crossSize(node) / 2));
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
  const flip = graph.direction === "up" || graph.direction === "left" ? -1 : 1;
  const boxes = nodes.map((node, at) => {
    const m = main[at] * flip;
    const c = cross[at];
    return vertical ? { x: c - node.w / 2, y: m - node.h / 2, w: node.w, h: node.h } : { x: m - node.w / 2, y: c - node.h / 2, w: node.w, h: node.h };
  });
  const depth = (id) => {
    let level = 0;
    for (let group = parentOf.get(id); group; group = parentOf.get(group)) level += 1;
    return level;
  };
  const pad = 32;
  const title = 28;
  const groupBoxes = new Map();
  const union = (list) => {
    const left = Math.min(...list.map((box) => box.x));
    const top = Math.min(...list.map((box) => box.y));
    return { x: left, y: top, w: Math.max(...list.map((box) => box.x + box.w)) - left, h: Math.max(...list.map((box) => box.y + box.h)) - top };
  };
  for (const group of [...graph.groups].sort((a, b) => depth(b.id) - depth(a.id))) {
    const inner = graph.groups.filter((other) => other.parent === group.id && groupBoxes.has(other.id)).map((other) => groupBoxes.get(other.id));
    const members = [...boxes.filter((_, at) => nodes[at].group === group.id), ...inner];
    if (!members.length) continue;
    const box = union(members);
    const top = pad + (inner.length ? title : 0);
    groupBoxes.set(group.id, { x: box.x - pad, y: box.y - top, w: box.w + pad * 2, h: box.h + top + pad });
  }
  const everything = union([...boxes, ...groupBoxes.values()]);
  const frame = name ? { x: everything.x - 48, y: everything.y - 48 - (groupBoxes.size ? title : 0), w: everything.w + 96, h: everything.h + 96 + (groupBoxes.size ? title : 0) } : null;
  const origin = frame ?? everything;
  const at = (box) => ({ x: Math.round(box.x - origin.x), y: Math.round(box.y - origin.y), w: Math.round(box.w), h: Math.round(box.h) });
  const rankOf = new Map(nodes.map((node, spot) => [node.id, rank[spot]]));
  return {
    direction: graph.direction,
    nodes: nodes.map((node, spot) => ({ id: node.id, label: node.label, shape: node.shape, ...at(boxes[spot]) })),
    edges: graph.edges.map((edge) => {
      const span = edge.fromGroup || edge.toGroup ? null : rankOf.get(edge.to) - rankOf.get(edge.from);
      return { ...edge, span, self: edge.from === edge.to };
    }),
    groups: graph.groups
      .filter((group) => groupBoxes.has(group.id))
      .sort((a, b) => depth(b.id) - depth(a.id))
      .map((group) => ({ id: group.id, title: group.title, ...at(groupBoxes.get(group.id)) })),
    frame: frame ? at(frame) : null,
    width: Math.round(origin.w),
    height: Math.round(origin.h),
  };
}

const FLOW_SIDES = { down: ["s", "n"], up: ["n", "s"], right: ["e", "w"], left: ["w", "e"] };
const SKIP_SIDES = { down: ["e", "e"], up: ["e", "e"], right: ["s", "s"], left: ["s", "s"] };
const BACK_SIDES = { down: ["w", "w"], up: ["w", "w"], right: ["n", "n"], left: ["n", "n"] };

export function edgeSides(direction, span, self = false) {
  if (self) return ["e", "n"];
  if (span === null) return [null, null];
  if (span === 1) return FLOW_SIDES[direction];
  if (span > 1) return SKIP_SIDES[direction];
  if (span < 0) return BACK_SIDES[direction];
  return [null, null];
}

export function mermaidLayout(source, options) {
  return layoutMermaid(parseMermaid(source), options);
}
