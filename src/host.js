import { readFile } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { BRIDGE } from "./bridge.js";
import { EDIT_BRIDGE } from "./edit-bridge.js";
import { INSPECT_BRIDGE } from "./inspect-bridge.js";
import { BETA_PREFIX, betaPage, betaStatic, wantsBeta } from "./beta.js";

export const VIEWER_DIR = fileURLToPath(new URL("../viewer/", import.meta.url));

export const STATIC_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

export const HOST_CAPABILITIES = ["edit", "comment"];

export const STATIC_FILES = new Set([
  "style.css", "app.js", "i18n.js", "i18n-pt.js", "live.js", "proposal.js", "annotations.js", "arrange.js", "pages.js",
  "tabs.js", "layers.js", "components.js", "menu.js", "zoom.js", "palette.js", "stickies.js", "ai.js", "logo.svg",
  "board.js", "board-model.js", "board.css", "ui.css", "shell.js", "devmode.css", "home.css", "home.js", "inspect.js",
  "history.js", "present.js", "export.js", "edit.js", "edit-ops.js", "edit.css", "flow.js", "mentions.js", "shot.js",
  "card-frames.js", "attachments.js", "host-access.js",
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

const EXTERNAL_FONTS = /\s*<link rel="(?:preconnect|stylesheet)" href="https:\/\/fonts\.(?:googleapis|gstatic)\.com[^"]*"(?: crossorigin)?>/g;
const HOME_LINK = /(<a class="(?:tb|sb)-home") href="\/"/g;
const betaFolder = () => BETA_PREFIX.slice(1);

function capabilitiesMeta(capabilities) {
  if (!Array.isArray(capabilities)) return "";
  const known = [...new Set(capabilities)].filter((capability) => HOST_CAPABILITIES.includes(capability));
  return `  <meta name="screenbook-capabilities" content="${known.join(" ")}">\n`;
}

export async function viewerForHost({ cookie = "", base, assets, home, head = "", notice = null, capabilities = null }) {
  const prefix = assets.endsWith("/") ? assets : `${assets}/`;
  const beta = wantsBeta({ headers: { cookie } });
  const page = beta
    ? await betaPage({ base, notice, assets: `${prefix}${betaFolder()}` })
    : await viewerPage({ base, assets: prefix, notice });
  const meta = `  <meta name="screenbook-home" content="${escapeHtml(home)}">\n  <meta name="screenbook-products" content="off">\n${capabilitiesMeta(capabilities)}${head}`;
  const html = page
    .replace(EXTERNAL_FONTS, "")
    .replace(HOME_LINK, (whole, link) => `${link} href="${escapeHtml(home)}" target="_top"`)
    .replace('<body class="v2">', '<body class="v2 hosted">')
    .replace("</head>", () => `${meta}</head>`);
  return { html, beta };
}

export async function fileForHost(path, asked = "") {
  const folder = betaFolder();
  if (path.startsWith(folder)) {
    const found = await betaStatic(path.slice(folder.length), asked);
    return found ? { body: await found.body(), type: found.type, cache: found.cache } : null;
  }
  const found = await readStatic(path);
  return found ? { ...found, cache: "no-cache" } : null;
}
