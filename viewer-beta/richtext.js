const BULLET = /^[ \t]*[-•*][ \t]+(.*)$/;
const NUMBERED = /^[ \t]*(\d{1,4})[.)][ \t]+(.*)$/;
const LINKS = /\[([^\]\n]+)\]\(((?:https?:\/\/|mailto:)[^\s)]+)\)|\bhttps?:\/\/[^\s<>"']*[^\s<>"'.,;:!?)\]]/g;
const HOLE = "";
const HOLES = /(\d+)/g;
const MARKS = { B: "**", STRONG: "**", I: "_", EM: "_", S: "~~", STRIKE: "~~", DEL: "~~" };
const BLOCKS = new Set(["DIV", "P", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "PRE", "SECTION", "ARTICLE"]);

const escape = (text) => String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function safeUrl(value) {
  const raw = String(value ?? "").trim();
  if (!raw || raw.length > 2000) return null;
  const candidate = /^(https?:\/\/|mailto:)/i.test(raw) ? raw : /^[\w-]+(\.[\w-]+)+(\/|$)/.test(raw) ? `https://${raw}` : null;
  if (!candidate) return null;
  try {
    const url = new URL(candidate);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function emphasis(html) {
  return html
    .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "<b>$1</b>")
    .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "<s>$1</s>")
    .replace(/(^|[^\w*])\*(?=[^\s*])([^*]*?[^\s*])\*(?![\w*])/g, "$1<i>$2</i>")
    .replace(/(^|[^\w])_(?=[^\s_])([^_]*?[^\s_]|[^\s_])_(?!\w)/g, "$1<i>$2</i>");
}

export function inlineHtml(line) {
  const anchors = [];
  const holed = String(line ?? "")
    .replaceAll(HOLE, "")
    .replace(LINKS, (match, label, target) => {
      const url = safeUrl(target ?? match);
      if (!url) return match;
      anchors.push(`<a class="rt-link" href="${escape(url)}" target="_blank" rel="noopener noreferrer" data-rt-link>${label ? emphasis(escape(label)) : escape(match)}</a>`);
      return `${HOLE}${anchors.length - 1}${HOLE}`;
    });
  return emphasis(escape(holed)).replace(HOLES, (_, index) => anchors[Number(index)]);
}

export function richHtml(text) {
  const lines = String(text ?? "").split("\n");
  let html = "";
  let open = null;
  const close = () => {
    if (open) html += `</${open}>`;
    open = null;
  };
  for (const line of lines) {
    const bullet = line.match(BULLET);
    const numbered = bullet ? null : line.match(NUMBERED);
    if (bullet) {
      if (open !== "ul") {
        close();
        html += '<ul class="rt-list">';
        open = "ul";
      }
      html += `<li>${inlineHtml(bullet[1]) || "<br>"}</li>`;
    } else if (numbered) {
      if (open !== "ol") {
        close();
        const start = Number(numbered[1]);
        html += `<ol class="rt-list"${start !== 1 ? ` start="${start}"` : ""}>`;
        open = "ol";
      }
      html += `<li>${inlineHtml(numbered[2]) || "<br>"}</li>`;
    } else {
      close();
      html += `<div class="rt-line">${inlineHtml(line) || "<br>"}</div>`;
    }
  }
  close();
  return html;
}

export function linksIn(text) {
  const found = [];
  for (const match of String(text ?? "").matchAll(LINKS)) {
    const url = safeUrl(match[2] ?? match[0]);
    if (url && !found.includes(url)) found.push(url);
  }
  return found;
}

export function plainText(text) {
  return String(text ?? "")
    .split("\n")
    .map((line) => {
      const bullet = line.match(BULLET);
      const body = bullet ? `• ${bullet[1]}` : line;
      return body
        .replace(LINKS, (match, label) => label ?? match)
        .replace(/\*\*(?=\S)([\s\S]*?\S)\*\*/g, "$1")
        .replace(/~~(?=\S)([\s\S]*?\S)~~/g, "$1")
        .replace(/(^|[^\w*])\*(?=[^\s*])([^*]*?[^\s*]|[^\s*])\*(?![\w*])/g, "$1$2")
        .replace(/(^|[^\w])_(?=[^\s_])([^_]*?[^\s_]|[^\s_])_(?!\w)/g, "$1$2");
    })
    .join("\n");
}

export function listKind(text) {
  const lines = String(text ?? "").split("\n").filter((line) => line.trim());
  if (!lines.length) return null;
  if (lines.every((line) => BULLET.test(line))) return "bullet";
  if (lines.every((line) => !BULLET.test(line) && NUMBERED.test(line))) return "number";
  return null;
}

export function toggleList(text, kind) {
  const lines = String(text ?? "").split("\n");
  const bare = (line) => {
    const bullet = line.match(BULLET);
    if (bullet) return bullet[1];
    const numbered = line.match(NUMBERED);
    return numbered ? numbered[2] : line;
  };
  if (listKind(text) === kind) return lines.map(bare).join("\n");
  let count = 0;
  return lines.map((line) => (line.trim() ? (kind === "bullet" ? `- ${bare(line)}` : `${++count}. ${bare(line)}`) : line)).join("\n");
}

export function serializeRich(root) {
  const lines = [];
  const marks = [];
  let line = "";
  let fresh = true;
  const emit = (text) => {
    if (!text) return;
    for (const entry of marks) {
      if (!entry.reopen) continue;
      entry.at = line.length;
      line += entry.mark;
      entry.reopen = false;
    }
    let rest = text;
    const empty = marks.filter((entry) => line.length === entry.at + entry.mark.length);
    if (empty.length && /^\s/.test(rest)) {
      const lead = rest.match(/^\s+/)[0];
      const first = Math.min(...empty.map((entry) => entry.at));
      line = `${line.slice(0, first)}${lead}${line.slice(first)}`;
      for (const entry of empty) entry.at += lead.length;
      rest = rest.slice(lead.length);
    }
    line += rest;
    if (rest) fresh = false;
  };
  const closeMark = (entry) => {
    if (entry.reopen) return;
    if (line.length === entry.at + entry.mark.length) {
      line = line.slice(0, entry.at);
      return;
    }
    const trail = line.match(/\s+$/)?.[0] ?? "";
    line = `${line.slice(0, line.length - trail.length)}${entry.mark}${trail}`;
  };
  const flush = () => {
    for (const entry of [...marks].reverse()) closeMark(entry);
    for (const entry of marks) entry.reopen = true;
    lines.push(/^(?:-|\d+\.) $/.test(line) ? line : line.replace(/\s+$/, ""));
    line = "";
    fresh = true;
  };
  const text = (value) => {
    const parts = value.replace(/ /g, " ").replace(/​/g, "").split("\n");
    parts.forEach((part, index) => {
      if (index) flush();
      emit(part);
    });
  };
  const isPlaceholderBreak = (node) => node.nodeName === "BR" && !node.nextSibling && node.previousSibling && node.parentNode && node.parentNode !== root;
  const walk = (node, list = null) => {
    if (node.nodeType === 3) return text(node.nodeValue ?? node.textContent ?? "");
    if (node.nodeType !== 1) return;
    const name = node.nodeName.toUpperCase();
    if (name === "BR") {
      if (isPlaceholderBreak(node)) return;
      return flush();
    }
    if (name === "UL" || name === "OL") {
      if (!fresh || line) flush();
      let number = name === "OL" ? Number(node.getAttribute?.("start")) || 1 : 0;
      for (const child of node.childNodes) {
        if (child.nodeType === 1 && child.nodeName.toUpperCase() === "LI") {
          if (!fresh || line) flush();
          line = name === "OL" ? `${number++}. ` : "- ";
          for (const inner of child.childNodes) walk(inner, name);
          if (!fresh || line) flush();
        } else walk(child, list);
      }
      return;
    }
    if (BLOCKS.has(name)) {
      if (!fresh) flush();
      const before = lines.length;
      const hadPrefix = Boolean(line);
      for (const child of node.childNodes) walk(child, list);
      if (!fresh) flush();
      else if (lines.length === before && !hadPrefix && !node.childNodes.length) flush();
      return;
    }
    if (name === "A") {
      const href = safeUrl(node.getAttribute?.("href"));
      const label = node.textContent ?? "";
      if (!href) return node.childNodes.forEach((child) => walk(child, list));
      if (label.trim() === href || `${label.trim()}/` === href) return emit(label.trim());
      emit("[");
      for (const child of node.childNodes) walk(child, list);
      emit(`](${href})`);
      return;
    }
    const mark = MARKS[name] ?? styleMark(node);
    if (mark && !marks.some((entry) => entry.mark === mark)) {
      const entry = { mark, at: line.length, reopen: false };
      line += mark;
      marks.push(entry);
      for (const child of node.childNodes) walk(child, list);
      marks.splice(marks.indexOf(entry), 1);
      closeMark(entry);
      return;
    }
    for (const child of node.childNodes) walk(child, list);
  };
  for (const child of root.childNodes) walk(child);
  if (!fresh || line.trim()) flush();
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  return lines.join("\n");
}

function styleMark(node) {
  const style = node.getAttribute?.("style") ?? "";
  if (/font-weight\s*:\s*(bold|[6-9]00)/i.test(style)) return "**";
  if (/font-style\s*:\s*italic/i.test(style)) return "_";
  if (/text-decoration[^;]*line-through/i.test(style)) return "~~";
  return null;
}
