import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BRIDGE } from "./bridge.js";
import { EDIT_BRIDGE } from "./edit-bridge.js";
import { INSPECT_BRIDGE } from "./inspect-bridge.js";

export const VIEWER_DIR = fileURLToPath(new URL("../viewer/", import.meta.url));

export const STATIC_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

export const STATIC_FILES = new Set([
  "style.css", "app.js", "i18n.js", "i18n-pt.js", "live.js", "proposal.js", "annotations.js", "arrange.js", "pages.js",
  "tabs.js", "layers.js", "components.js", "menu.js", "zoom.js", "palette.js", "stickies.js", "ai.js", "logo.svg",
  "board.js", "board-model.js", "board.css", "ui.css", "shell.js", "devmode.css", "home.css", "home.js", "inspect.js",
  "history.js", "present.js", "export.js", "edit.js", "edit-ops.js", "edit.css", "flow.js", "mentions.js", "shot.js",
  "card-frames.js", "attachments.js",
]);

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

export async function viewerPage({ base, assets = "/", notice = null }) {
  const prefix = assets.endsWith("/") ? assets : `${assets}/`;
  let html = await readFile(join(VIEWER_DIR, "index.html"), "utf8");
  if (prefix !== "/") {
    html = html.replace(/(href|src)="\/([\w.-]+)"/g, (whole, attribute, file) => (STATIC_FILES.has(file) ? `${attribute}="${prefix}${file}"` : whole));
  }
  const withBase = html.replace("</head>", `  <meta name="screenbook-base" content="${escapeHtml(base)}">\n</head>`);
  return notice ? withNotice(withBase, notice) : withBase;
}

export function withNotice(html, notice) {
  return html.replace(/<body([^>]*)>/, (body) => `${body}<div class="frozen-notice" role="status">${escapeHtml(notice)}</div>`);
}

export async function readStatic(file) {
  if (!STATIC_FILES.has(file)) return null;
  return { body: await readFile(join(VIEWER_DIR, file)), type: STATIC_TYPES[extname(file)] ?? "application/octet-stream" };
}

export function withBridges(html) {
  const bridges = BRIDGE + INSPECT_BRIDGE + EDIT_BRIDGE;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, () => `${bridges}</body>`) : html + bridges;
}
