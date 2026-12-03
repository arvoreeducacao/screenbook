import { createHash } from "node:crypto";
import { readdirSync } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { STATIC_TYPES, withNotice } from "./host.js";
import { withWhatsNew } from "./whats-new.js";

export const BETA_DIR = fileURLToPath(new URL("../viewer-beta/", import.meta.url));
export const BETA_PREFIX = "/_beta/";
export const VERSION_COOKIE = "screenbook_viewer";

const FILES = new Set(readdirSync(BETA_DIR).filter((file) => /\.(js|css|svg)$/.test(file)));
const ASSET_STAMP_MS = 1000;
const ASSET_REF = /(href|src)="\/([\w.-]+\.(?:js|css|svg))"/g;
const RELATIVE_IMPORT = /(\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)(["'])\.\/([\w.-]+\.js)\2/g;

export function wantsBeta(request) {
  return !String(request.headers.cookie ?? "")
    .split(";")
    .some((pair) => pair.trim() === `${VERSION_COOKIE}=classic`);
}

let stamp = { at: 0, version: "" };

export async function assetVersion() {
  if (stamp.version && Date.now() - stamp.at < ASSET_STAMP_MS) return stamp.version;
  const hash = createHash("sha1");
  for (const file of [...FILES].sort()) {
    const info = await stat(join(BETA_DIR, file)).catch(() => null);
    hash.update(`${file}:${info?.size ?? 0}:${info?.mtimeMs ?? 0};`);
  }
  stamp = { at: Date.now(), version: hash.digest("hex").slice(0, 12) };
  return stamp.version;
}

export function pinAssets(html, version, prefix = BETA_PREFIX) {
  return html.replace(ASSET_REF, (whole, attr, file) => (FILES.has(file) ? `${attr}="${prefix}${file}?v=${version}"` : whole));
}

export function pinImports(source, version) {
  return source.replace(RELATIVE_IMPORT, (whole, lead, quote, file) => (FILES.has(file) ? `${lead}${quote}./${file}?v=${version}${quote}` : whole));
}

export async function pinnedPage(html, prefix = BETA_PREFIX) {
  return pinAssets(html, await assetVersion(), prefix);
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

export async function betaPage({ base, notice = null, whatsNew = null, assets = BETA_PREFIX }) {
  const html = (await readFile(join(BETA_DIR, "index.html"), "utf8")).replace("</head>", `  <meta name="screenbook-base" content="${escapeHtml(base)}">\n</head>`);
  const page = await pinnedPage(whatsNew ? withWhatsNew(html, whatsNew) : html, assets);
  return notice ? withNotice(page, notice) : page;
}

const contents = new Map();

async function contentOf(file, version, pinned) {
  const key = `${version}:${file}:${pinned ? 1 : 0}`;
  if (contents.has(key)) return contents.get(key);
  if ([...contents.keys()].some((entry) => !entry.startsWith(`${version}:`))) contents.clear();
  let content = await readFile(join(BETA_DIR, file));
  if (pinned && file.endsWith(".js")) content = Buffer.from(pinImports(content.toString("utf8"), version));
  contents.set(key, content);
  return content;
}

export async function betaStatic(file, asked) {
  if (!FILES.has(file)) return null;
  const version = await assetVersion();
  const pinned = asked === version;
  return {
    etag: `"${version}-${pinned ? "p" : "f"}-${file}"`,
    cache: pinned ? "public, max-age=31536000, immutable" : "no-cache",
    type: STATIC_TYPES[extname(file)] ?? "application/octet-stream",
    body: () => contentOf(file, version, pinned),
  };
}
