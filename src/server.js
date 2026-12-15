import { createServer } from "node:http";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { brotliCompressSync, constants as zlibConstants, gzipSync } from "node:zlib";
import { extname, join } from "node:path";
import { Book } from "./book.js";
import { STATIC_FILES, STATIC_TYPES as TYPES, readStatic, viewerPage as hostedViewerPage, withBridges, withNotice } from "./host.js";
import { createLive } from "./live.js";
import { createProduct, isMulti, listProducts, productBooks, productSummaries } from "./products.js";
import { RPC_METHODS, decode, encode } from "./remote.js";
import { createKeys, isLoopback } from "./keys.js";
import { stampAuthor } from "./ai/index.js";
import { BETA_DIR, BETA_PREFIX, betaPage, betaStatic, pinnedPage, wantsBeta } from "./beta.js";
import { createWhatsNew, withWhatsNew } from "./whats-new.js";
import { pickLang, translate } from "../viewer-beta/i18n.js";

const COMPRESSIBLE = /^(application\/json|text\/|image\/svg)/;
const COMPRESS_FROM = 1024;
const COMPRESS_UP_TO = 2_000_000;
const packed = new Map();
const PACKED_LIMIT = 400;

function encodingOf(response) {
  const accepted = String(response.acceptEncoding ?? "");
  if (/\bbr\b/.test(accepted)) return "br";
  if (/\bgzip\b/.test(accepted)) return "gzip";
  return "";
}

function pack(encoding, bytes) {
  if (encoding === "br") return brotliCompressSync(bytes, { params: { [zlibConstants.BROTLI_PARAM_QUALITY]: 5, [zlibConstants.BROTLI_PARAM_SIZE_HINT]: bytes.length } });
  return gzipSync(bytes, { level: 6 });
}

function compress(response, status, type, payload, cacheKey) {
  if (status !== 200 && status !== 201) return null;
  if (payload == null || !COMPRESSIBLE.test(type)) return null;
  const bytes = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload));
  if (bytes.length < COMPRESS_FROM || bytes.length > COMPRESS_UP_TO) return null;
  const encoding = encodingOf(response);
  if (!encoding) return null;
  const key = cacheKey ? `${encoding}:${cacheKey}` : "";
  if (key && packed.has(key)) return { encoding, body: packed.get(key) };
  const body = pack(encoding, bytes);
  if (key) {
    if (packed.size >= PACKED_LIMIT) packed.clear();
    packed.set(key, body);
  }
  return { encoding, body };
}

function sendRaw(response, status, payload, type, headers = {}, cacheKey = "") {
  const squeezed = headers["Content-Encoding"] ? null : compress(response, status, type, payload, cacheKey);
  const vary = COMPRESSIBLE.test(type) ? { Vary: "Accept-Encoding" } : {};
  response.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store", ...vary, ...headers, ...(squeezed ? { "Content-Encoding": squeezed.encoding } : {}) });
  response.end(squeezed ? squeezed.body : payload);
}

function send(response, status, body, type = "application/json; charset=utf-8", headers = {}) {
  sendRaw(response, status, type.startsWith("application/json") ? JSON.stringify(body) : body, type, headers);
}

function notModified(response, etag, headers = {}) {
  response.writeHead(304, { ETag: etag, "Cache-Control": "no-cache", ...headers });
  response.end();
}

function sendFresh(request, response, value) {
  const text = JSON.stringify(value);
  const etag = `"${createHash("sha1").update(text).digest("base64url").slice(0, 22)}"`;
  if (request.headers["if-none-match"] === etag) return notModified(response, etag);
  return sendRaw(response, 200, text, "application/json; charset=utf-8", { ETag: etag, "Cache-Control": "no-cache" });
}

async function readBody(request, limit = 1_000_000) {
  if (!String(request.headers["content-type"] ?? "").startsWith("application/json")) {
    throw Object.assign(new Error("send JSON"), { status: 415 });
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error("body too large"), { status: 413 });
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
}

function escapeHtml(text) {
  return String(text).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

function viewerPage(request, base, { notice = null, alwaysBeta = false, whatsNew = false } = {}) {
  return alwaysBeta || wantsBeta(request) ? betaPage({ base, notice, whatsNew: whatsNew ? languageOf(request) : null }) : hostedViewerPage({ base, notice });
}

const LINK_PREVIEW_BOTS = /Slackbot|Twitterbot|facebookexternalhit|LinkedInBot|WhatsApp|Discordbot|TelegramBot|SkypeUriPreview|Googlebot/i;

function isLinkPreviewBot(request) {
  return request.method === "GET" && LINK_PREVIEW_BOTS.test(String(request.headers["user-agent"] ?? ""));
}

function linkPreviewPage() {
  const description = "One living canvas per product. Sign in with GitHub to open it.";
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Screenbook</title><meta name="description" content="${description}"><meta property="og:type" content="website"><meta property="og:site_name" content="Screenbook"><meta property="og:title" content="Screenbook"><meta property="og:description" content="${description}"><meta name="twitter:card" content="summary"><meta name="twitter:title" content="Screenbook"><meta name="twitter:description" content="${description}"></head><body><p>${description}</p></body></html>`;
}

function languageOf(request) {
  return pickLang(request.headers["accept-language"]);
}

function timeAgo(language, iso, now = Date.now()) {
  const minutes = Math.round((Date.parse(iso) - now) / 60000);
  if (minutes > -1) return null;
  const [value, unit] =
    minutes > -60 ? [minutes, "minute"]
    : minutes > -1440 ? [Math.round(minutes / 60), "hour"]
    : minutes > -43200 ? [Math.round(minutes / 1440), "day"]
    : minutes > -525600 ? [Math.round(minutes / 43200), "month"]
    : [Math.round(minutes / 525600), "year"];
  return new Intl.RelativeTimeFormat(language, { numeric: "auto" }).format(value, unit);
}

function editedAgo(language, iso) {
  if (!iso) return translate(language, "Nothing drawn yet");
  const when = timeAgo(language, iso);
  return when ? translate(language, "Edited {when}", { when }) : translate(language, "Edited just now");
}

function dateCell(language, kind, iso) {
  const when = iso ? (timeAgo(language, iso) ?? translate(language, "just now")) : "";
  const exact = iso ? new Intl.DateTimeFormat(language, { dateStyle: "long" }).format(new Date(iso)) : "";
  return `<span class="cell cell-${kind}" aria-hidden="true"${exact ? ` title="${escapeHtml(exact)}"` : ""}>${escapeHtml(when)}</span>`;
}

const ACTIVE_SHOWN = 4;

function activeCell(language, people) {
  if (!people.length) return '<span class="cell cell-active"></span>';
  const faces = people
    .slice(0, ACTIVE_SHOWN)
    .map(({ name, avatar }) => `<i class="face" title="${escapeHtml(name)}">${escapeHtml(name.trim().charAt(0).toUpperCase())}${avatar ? `<img src="${escapeHtml(avatar)}" alt="" onerror="this.remove()">` : ""}</i>`)
    .join("");
  const more = people.length > ACTIVE_SHOWN ? `<i class="face more">+${people.length - ACTIVE_SHOWN}</i>` : "";
  const label = `${translate(language, "Active now")}: ${people.map(({ name }) => name).join(", ")}`;
  return `<span class="cell cell-active" role="img" aria-label="${escapeHtml(label)}">${faces}${more}</span>`;
}

function listCells(language, product, people) {
  return [
    `<span class="cell cell-screens" aria-hidden="true">${product.screens}</span>`,
    `<span class="cell cell-proposals" aria-hidden="true">${product.openProposals}</span>`,
    dateCell(language, "edited", product.updatedAt),
    dateCell(language, "created", product.createdAt),
    activeCell(language, people),
  ].join("");
}

function listHead(language) {
  const columns = [["name", "Name"], ["screens", "Screens"], ["proposals", "Open proposals"], ["edited", "Last edited"], ["created", "Created"], ["active", "Active now"]];
  return `<div class="list-head" aria-hidden="true">${columns.map(([kind, label]) => `<span class="cell-${kind}">${escapeHtml(translate(language, label))}</span>`).join("")}</div>`;
}

function plural(language, count, one, many) {
  return count === 1 ? translate(language, one) : translate(language, many, { n: count });
}

const ICONS = {
  search: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="7" cy="7" r="4.5" stroke="currentColor"/><path d="M10.5 10.5 14 14" stroke="currentColor" stroke-linecap="round"/></svg>',
  clock: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.5" stroke="currentColor"/><path d="M8 5v3.2l2 1.3" stroke="currentColor" stroke-linecap="round"/></svg>',
  grid: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" stroke="currentColor"/><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" stroke="currentColor"/><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" stroke="currentColor"/><rect x="9" y="9" width="4.5" height="4.5" rx="1" stroke="currentColor"/></svg>',
  list: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" stroke-linecap="round"/></svg>',
  folder: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M2.5 4.5a1 1 0 0 1 1-1h2.6l1.4 1.5h5a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1z" stroke="currentColor" stroke-linejoin="round"/></svg>',
  plus: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9" stroke="currentColor" stroke-linecap="round"/></svg>',
  file: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><rect x="3" y="2.5" width="10" height="11" rx="1.5" stroke="currentColor"/><path d="M5.5 6h5M5.5 8.5h5M5.5 11h3" stroke="currentColor" stroke-linecap="round"/></svg>',
  theme: '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.5" stroke="currentColor"/><path d="M8 2.5a5.5 5.5 0 0 1 0 11z" fill="currentColor"/></svg>',
  flask: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2"/><path d="M6.453 15h11.094M8.5 2h7"/></svg>',
  back: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg>',
  chevron: '<svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true"><path d="m3 4 2 2 2-2" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"/></svg>',
};

function productCard(language, product, beta) {
  const id = escapeHtml(product.id);
  const name = escapeHtml(product.name);
  const initial = escapeHtml(product.name.trim().charAt(0).toUpperCase());
  const cover = product.cover
    ? `<img src="/${id}/api/screens/${escapeHtml(product.cover.screen)}/v${Number(product.cover.version)}.png" alt="" loading="lazy" onerror="this.remove()">`
    : "";
  const meta = [editedAgo(language, product.updatedAt), plural(language, product.screens, "1 screen", "{n} screens")];
  if (product.openProposals) meta.push(plural(language, product.openProposals, "1 open proposal", "{n} open proposals"));
  return `<a class="card" href="/${id}/" data-name="${name.toLowerCase()}" data-updated="${escapeHtml(product.updatedAt ?? "")}"><div class="card-thumb"><span class="card-initial">${initial}</span>${cover}</div><div class="card-body"><span class="card-icon">${initial}</span><div class="card-text"><b>${name}</b><span title="${escapeHtml(meta.join(" · "))}">${escapeHtml(meta.join(" · "))}</span></div></div>${beta ? listCells(language, product, beta.active(product.id)) : ""}</a>`;
}

const CLASSIC_FONTS = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Roboto+Mono:wght@400;500&display=swap";
const BETA_FONTS = "https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,700&display=swap";

function productsPage(language, products, { beta = null } = {}) {
  const tr = (text) => escapeHtml(translate(language, text));
  const items = [...products]
    .sort((a, b) => String(b.updatedAt ?? "").localeCompare(String(a.updatedAt ?? "")))
    .map((product) => productCard(language, product, beta))
    .join("");
  const total = products.length;
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Screenbook</title><link rel="icon" href="/logo.svg" type="image/svg+xml"><link rel="preconnect" href="https://fonts.googleapis.com"><link rel="stylesheet" href="${beta ? BETA_FONTS : CLASSIC_FONTS}"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/ui.css"><link rel="stylesheet" href="/home.css"><script>try{document.documentElement.dataset.theme=localStorage.getItem("screenbook.theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}</script></head><body class="home"><aside class="home-side" id="home-side"><div class="home-brand"><img src="/logo.svg" alt=""><b>Screenbook</b>${beta ? `<span class="beta-chip">${tr("Beta")}</span>` : ""}</div><label class="home-search">${ICONS.search}<input id="home-search" type="search" placeholder="${tr("Search products")}" autocomplete="off"></label><nav class="home-nav"><button class="home-nav-item on" data-view="recent">${ICONS.clock}<span>${tr("Recent")}</span></button><button class="home-nav-item" data-view="all">${ICONS.folder}<span>${tr("All products")}</span><em>${total}</em></button></nav><div class="home-side-fill"></div><nav class="home-nav"><button class="home-nav-item" id="home-create-side">${ICONS.plus}<span>${tr("Create product")}</span></button><button class="home-nav-item" id="home-theme">${ICONS.theme}<span>${tr("Theme")}</span></button><hr class="home-rule">${beta ? `<button class="home-nav-item" id="home-version" data-version="classic">${ICONS.back}<span>${tr("Go back to the old version")}</span></button>` : `<button class="home-nav-item" id="home-version" data-version="beta">${ICONS.flask}<span>${tr("Use the new version")}</span></button>`}</nav></aside><main class="home-main"><header class="home-head"><button class="home-icon home-menu" id="home-menu" aria-label="Menu">${ICONS.list}</button><h1 id="home-title">${tr("Recent")}</h1><div class="home-tools"><div class="home-seg" role="group" aria-label="${tr("Sort")}"><button data-sort="updated" class="on">${tr("Last edited")}</button><button data-sort="name">${tr("Name")}</button></div><div class="home-seg home-seg-icons" role="group" aria-label="${tr("Layout")}"><button data-layout="grid" class="on" aria-label="${tr("Grid")}" title="${tr("Grid")}">${ICONS.grid}</button><button data-layout="list" aria-label="${tr("List")}" title="${tr("List")}">${ICONS.list}</button></div><div class="home-create"><button class="home-new" id="home-create">${ICONS.plus}<span>${tr("New product")}</span></button><form class="home-pop" id="home-pop" hidden><label for="home-new-name">${tr("Product name")}</label><input id="home-new-name" required maxlength="60" placeholder="${tr("e.g. Storefront")}" autocomplete="off"><p class="home-pop-error" id="home-pop-error" hidden></p><div class="home-pop-actions"><button type="button" class="btn" id="home-pop-cancel">${tr("Cancel")}</button><button class="btn primary">${tr("Create")}</button></div></form></div></div></header><section class="home-grid" id="home-grid">${beta && items ? listHead(language) : ""}${items}</section><p class="home-empty" id="home-empty"${items ? " hidden" : ""}>${items ? tr("No product with that name.") : tr("No products yet. Create the first one or ask in a chat.")}</p></main><script type="module" src="/home.js"></script></body></html>`;
}

function personOf(user, url, language) {
  if (user) return { name: user.name, login: user.login, avatar: user.avatar };
  return { name: String(url.searchParams.get("name") || translate(language, "Guest")).slice(0, 40) };
}

async function sendScreenHtml(response, book, id, version) {
  const html = await book.composedHtml(id, version);
  return send(response, 200, withBridges(html), "text/html; charset=utf-8", {
    "Content-Security-Policy": "sandbox allow-scripts",
  });
}

async function sendScreenExport(response, book, id, version) {
  const html = await book.composedHtml(id, version);
  return send(response, 200, html, "text/html; charset=utf-8", {
    "Content-Security-Policy": "sandbox",
    "Content-Disposition": `attachment; filename="${id}-v${version}.html"`,
  });
}

let shooting = Promise.resolve();

async function defaultShot(html, size) {
  const { screenshot } = await import("./render.js");
  return screenshot(html, { ...size, publicNetworkOnly: true });
}

function reshoot(book, id, version, needed, takeShot) {
  const run = shooting.then(async () => {
    if (!(await needed())) return null;
    const entry = (await book.screen(id))?.versions.find((item) => item.v === version);
    if (!entry) return null;
    const png = await takeShot(await book.composedHtml(id, version), { width: entry.width, height: entry.height });
    const { saved } = await book.savePng(id, version, png, entry.at);
    return saved ? png : null;
  });
  shooting = run.catch(() => null);
  return run;
}

const upgrading = new Set();

function upgradeLater(book, id, version, takeShot) {
  const key = `${book.store.describe()}|${id}/v${version}`;
  if (upgrading.has(key)) return;
  upgrading.add(key);
  reshoot(book, id, version, () => book.shotIsLowRes(id, version), takeShot)
    .catch(() => null)
    .finally(() => upgrading.delete(key));
}

const FOREVER = "private, max-age=31536000, immutable";

async function freshPng(book, id, version, takeShot) {
  const png = await book.png(id, version);
  if (!png) {
    const shot = await reshoot(book, id, version, async () => !(await book.png(id, version)), takeShot).catch(() => null);
    return { png: shot ?? (await book.png(id, version)), fresh: true };
  }
  if (await book.shotIsStale(id, version).catch(() => false)) {
    const shot = await reshoot(book, id, version, () => book.shotIsStale(id, version), takeShot).catch(() => null);
    return { png: shot ?? png, fresh: Boolean(shot) };
  }
  if (await book.shotIsLowRes(id, version).catch(() => false)) {
    upgradeLater(book, id, version, takeShot);
    return { png, fresh: false };
  }
  return { png, fresh: true };
}

async function cacheFor(book, id, version, fresh, url) {
  if (!fresh) return {};
  const stamp = await book.shotStamp(id, version).catch(() => null);
  return stamp !== null && (url.searchParams.get("p") ?? "") === stamp ? { "Cache-Control": FOREVER } : {};
}

async function sendScreenPng(response, book, id, version, url, takeShot) {
  const { png, fresh } = await freshPng(book, id, version, takeShot);
  if (!png) return send(response, 404, { error: "no screenshot yet" });
  return send(response, 200, png, "image/png", await cacheFor(book, id, version, fresh, url));
}

const THUMB_WORKERS = 3;
let thumbsRunning = 0;
const thumbsWaiting = [];

async function thumbSlot(work) {
  if (thumbsRunning >= THUMB_WORKERS) await new Promise((resolve) => thumbsWaiting.push(resolve));
  thumbsRunning++;
  try {
    return await work();
  } finally {
    thumbsRunning--;
    thumbsWaiting.shift()?.();
  }
}

async function sendScreenThumb(response, book, id, version, url, makeThumb, takeShot) {
  const stamp = await book.shotStamp(id, version);
  const stale = await book.shotIsStale(id, version).catch(() => false);
  let webp = stale ? null : await book.thumb(id, version, stamp);
  let fresh = Boolean(webp);
  if (!webp) {
    const shot = await freshPng(book, id, version, takeShot);
    if (!shot.png) return send(response, 404, { error: "no screenshot yet" });
    webp = await thumbSlot(() => makeThumb(shot.png));
    fresh = shot.fresh;
    if (fresh) await book.saveThumb(id, version, stamp, webp);
  }
  return send(response, 200, webp, "image/webp", await cacheFor(book, id, version, fresh, url));
}

async function defaultThumb(png) {
  const { thumbnail } = await import("./render.js");
  return thumbnail(png);
}

async function sendPartHtml(response, book, id, version) {
  return send(response, 200, await book.partHtmlPage(id, version), "text/html; charset=utf-8", {
    "Content-Security-Policy": "sandbox allow-scripts",
  });
}

const COMMENT_BODY_LIMIT = 28_000_000;
const ATTACHMENT = /^\/api\/attachments\/([\w-]+)\/([\w.-]+)$/;
const BOARD_IMAGE = /^\/api\/boards\/([\w-]+)\/images\/([\w.-]+)$/;
const IMAGE_HEADERS = {
  "Cache-Control": "private, max-age=31536000, immutable",
  "Content-Security-Policy": "default-src 'none'; sandbox",
  "X-Content-Type-Options": "nosniff",
};

async function sendAttachment(response, book, screen, file) {
  const { data, type } = await book.commentImage(screen, file);
  return send(response, 200, data, type, {
    "Cache-Control": "private, max-age=31536000, immutable",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "X-Content-Type-Options": "nosniff",
  });
}

export const APP_METHODS = new Set([
  "isMulti",
  "listProducts",
  "project",
  "screens",
  "screen",
  "screenHtml",
  "bodyHtml",
  "composedHtml",
  "parts",
  "partMeta",
  "partHtml",
  "components",
  "component",
  "png",
  "proposals",
  "proposal",
  "searchScreens",
]);

function readOnly(methods) {
  return Object.fromEntries(
    Object.entries(methods).map(([name, run]) => [
      name,
      APP_METHODS.has(name)
        ? run
        : () => {
            throw Object.assign(new Error(`an app can only read; ${name} is not allowed`), { status: 403 });
          },
    ]),
  );
}

function methodsFor(methods, user) {
  return user?.app ? readOnly(methods) : methods;
}

async function rpcCall(request, response, methods, user = null) {
  const body = await readBody(request, 40_000_000);
  const method = String(body.method ?? "");
  const run = Object.hasOwn(methods, method) ? methods[method] : null;
  if (!run) return send(response, 404, { error: `no method ${method}` });
  const args = decode(Array.isArray(body.args) ? body.args : []);
  return send(response, 200, { result: encode((await run(...(user?.via ? stampAuthor(method, args, user.name) : args))) ?? null) });
}

function bookMethods(book, live, key) {
  const methods = { isMulti: () => false, ...Object.fromEntries([...RPC_METHODS].map((method) => [method, (...args) => book[method](...args)])) };
  methods.comment = (input, ...rest) => book.comment({ ...input, login: undefined, people: undefined }, ...rest);
  methods.applyBoard = async (...args) => {
    const result = await book.applyBoard(...args);
    if (result.ops.length) live.emit({ key, name: "board", data: { page: result.page, rev: result.rev, ops: result.ops, client: null } });
    return result;
  };
  return methods;
}

const CLIENT = /^[\w-]{6,40}$/;

function previewOf(body) {
  if (!Array.isArray(body.items) || body.items.length > 400) return null;
  const items = body.items.filter((item) => item && typeof item === "object" && typeof item.id === "string" && /^[\w-]{1,40}$/.test(item.id));
  const json = JSON.stringify(items);
  return json.length > 200_000 ? null : JSON.parse(json);
}

const LOCAL_LOGIN = "local";

function rememberPerson(seen, user) {
  if (!user?.login || user.via || user.app || user.login === LOCAL_LOGIN) return;
  seen.set(user.login.toLowerCase(), { login: user.login, name: user.name || user.login, avatar: user.avatar ?? null });
}

async function peopleOf({ book, people, seen, user }) {
  const found = new Map();
  const add = (login, name, avatar) => {
    if (typeof login !== "string" || !login || login === LOCAL_LOGIN) return;
    const known = found.get(login.toLowerCase());
    found.set(login.toLowerCase(), { login: known?.login ?? login, name: known?.name ?? String(name || login), avatar: known?.avatar ?? avatar ?? null });
  };
  const listed = people ? await people().catch(() => []) : [];
  for (const person of listed) add(person.login, person.name, person.avatar);
  if (user && !user.via && !user.app) add(user.login, user.name, user.avatar);
  for (const person of seen.values()) add(person.login, person.name, person.avatar);
  for (const entry of await book.allComments()) if (entry.kind === "human") add(entry.login, entry.author, null);
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }) || a.login.localeCompare(b.login));
}

async function knownLogins(context) {
  return new Set((await peopleOf(context)).map((person) => person.login.toLowerCase()));
}

async function apiRoute({ book, key, live, ai, auth, request, response, path, url, user, people = null, seen = new Map(), makeThumb = defaultThumb, takeShot = defaultShot }) {
  const language = languageOf(request);
  let match;
  if (request.method === "POST" && path === "/api/rpc") return rpcCall(request, response, methodsFor(bookMethods(book, live, key), user), user);
  if (path.startsWith("/api/ai/")) {
    if (!ai) return send(response, 404, { error: "the AI is not turned on in this Screenbook" });
    return ai.route({ request, response, path, readBody, book, product: key, user: user ?? (auth ? null : { login: "local", name: translate(language, "You") }) });
  }
  if (request.method === "GET" && path === "/api/live") {
    return live.join({ key, book, id: url.searchParams.get("id"), person: personOf(user, url, language), request, response });
  }
  if (request.method === "POST" && path === "/api/live") {
    const body = await readBody(request);
    return live.move({ key, id: body.id, cursor: body.cursor, view: body.view, following: body.following }) ? send(response, 204, "", "text/plain") : send(response, 404, { error: "not connected" });
  }
  if (request.method === "POST" && path === "/api/presence") {
    const body = await readBody(request);
    return live.agent({ key, activity: user?.via ? { ...body, via: user.via } : body }) ? send(response, 204, "", "text/plain") : send(response, 400, { error: "pass handle and session" });
  }
  if (request.method === "GET" && path === "/api/overview") {
    return sendFresh(request, response, await book.overview(url.searchParams.get("handle")));
  }
  if (request.method === "GET" && path === "/api/components") {
    return send(response, 200, await book.components());
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/components\/([\w-]+)$/))) {
    const version = Number(url.searchParams.get("version")) || null;
    return send(response, 200, await book.component(match[1], version));
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/components\/([\w-]+)\/v(\d+)\.html$/))) {
    return sendPartHtml(response, book, match[1], Number(match[2]));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/components\/([\w-]+)\/link$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.linkCopies({ part: match[1], dryRun: Boolean(body.dryRun), by: user?.name ?? body.by ?? "someone" }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/screens\/([\w-]+)\/parts\/(update|keep)$/))) {
    const body = await readBody(request);
    const by = user?.name ?? body.by;
    if (!by) return send(response, 400, { error: "say who is doing it" });
    return send(response, 200, match[2] === "update" ? await book.updateParts({ screen: match[1], by }) : await book.keepParts({ screen: match[1], by }));
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/screens\/([\w-]+)\/v(\d+)\.html$/))) {
    return sendScreenHtml(response, book, match[1], Number(match[2]));
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/screens\/([\w-]+)\/v(\d+)\.source$/))) {
    return send(response, 200, await book.screenHtml(match[1], Number(match[2])), "text/plain; charset=utf-8");
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/screens\/([\w-]+)\/v(\d+)\.export\.html$/))) {
    return sendScreenExport(response, book, match[1], Number(match[2]));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/screens\/([\w-]+)\/revert$/))) {
    const body = await readBody(request);
    return send(response, 201, await book.revert({ screen: match[1], version: Number(body.version), by: user?.name ?? body.by, lang: language }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/screens\/([\w-]+)\/duplicate$/))) {
    const body = await readBody(request);
    return send(response, 201, await book.duplicate({ screen: match[1], version: body.version ?? null, fresh: Boolean(body.fresh), by: user?.name ?? body.by, lang: language }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/screens\/([\w-]+)\/edit$/))) {
    const body = await readBody(request);
    return send(response, 201, await book.saveEdit({ screen: match[1], version: Number(body.version), html: body.html, by: user?.name ?? body.by, lang: language }));
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/screens\/([\w-]+)\/v(\d+)\.png$/))) {
    return sendScreenPng(response, book, match[1], Number(match[2]), url, takeShot);
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/screens\/([\w-]+)\/v(\d+)\.thumb\.webp$/))) {
    return sendScreenThumb(response, book, match[1], Number(match[2]), url, makeThumb, takeShot);
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/comments\/([\w-]+)$/))) {
    return send(response, 200, await book.comments(match[1]));
  }
  if (request.method === "GET" && path === "/api/people") {
    return send(response, 200, await peopleOf({ book, people, seen, user }));
  }
  if (request.method === "GET" && (match = path.match(ATTACHMENT))) {
    return sendAttachment(response, book, match[1], match[2]);
  }
  if (request.method === "POST" && path === "/api/comments") {
    const body = await readBody(request, COMMENT_BODY_LIMIT);
    const known = await knownLogins({ book, people, seen, user });
    return send(response, 201, await book.comment({ ...body, author: user?.name ?? body.author, login: user?.login ?? LOCAL_LOGIN, people: known, kind: "human" }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/comments\/([\w-]+)\/delete$/))) {
    return send(response, 200, await book.deleteComment({ id: match[1], login: user?.login ?? LOCAL_LOGIN }));
  }
  if (request.method === "PATCH" && (match = path.match(/^\/api\/comments\/([\w-]+)$/))) {
    const body = await readBody(request);
    const known = await knownLogins({ book, people, seen, user });
    return send(response, 200, await book.editComment({ id: match[1], text: typeof body.text === "string" ? body.text : "", login: user?.login ?? LOCAL_LOGIN, people: known }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/comments\/([\w-]+)\/resolve$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.resolve({ comment: match[1], by: user?.name ?? body.by, reopen: Boolean(body.reopen) }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/proposals\/([\w-]+)\/reopen$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.reopen(match[1], user?.name ?? body.by, body.screen ?? null));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/proposals\/([\w-]+)\/share$/))) {
    const body = await readBody(request);
    const entry = await book.share({ proposal: match[1], by: user?.name ?? body.by });
    return send(response, 201, { ...entry, path: `${sharePath(key, entry.token)}/` });
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/shares\/([\w-]+)\/revoke$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.revokeShare(match[1], user?.name ?? body.by));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/proposals\/([\w-]+)\/archive$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.archive({ proposal: match[1], by: user?.name ?? body.by, reason: typeof body.reason === "string" ? body.reason.slice(0, 280) : null }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/(proposals|screens)\/([\w-]+)\/restore$/))) {
    const body = await readBody(request);
    const target = match[1] === "proposals" ? { proposal: match[2] } : { screen: match[2] };
    return send(response, 200, await book.restore({ ...target, by: user?.name ?? body.by }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/proposals\/([\w-]+)\/approve$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.approve(match[1], user?.name ?? body.by, body.screen ?? null));
  }
  if (request.method === "POST" && path === "/api/stickies") {
    const body = await readBody(request);
    return send(response, 201, await book.addSticky({ ...body, by: user?.name ?? body.by }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/stickies\/([\w-]+)$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.updateSticky({ ...body, id: match[1], by: user?.name ?? body.by }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/stickies\/([\w-]+)\/delete$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.removeSticky({ id: match[1], by: user?.name ?? body.by }));
  }
  if (request.method === "GET" && (match = path.match(BOARD_IMAGE))) {
    const { data, type } = await book.boardImage(match[1], match[2]);
    return send(response, 200, data, type, IMAGE_HEADERS);
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/boards\/([\w-]+)$/))) {
    const board = await book.board(match[1]);
    const since = Number(url.searchParams.get("since"));
    return send(response, 200, Number.isInteger(since) && since === board.rev ? { page: board.page, rev: board.rev, same: true } : board);
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/boards\/([\w-]+)$/))) {
    const body = await readBody(request, 4_000_000);
    const client = CLIENT.test(body.client ?? "") ? body.client : null;
    const result = await book.applyBoard({ page: match[1], ops: body.ops, by: user?.name ?? body.by ?? "" });
    if (result.ops.length) live.emit({ key, name: "board", data: { page: result.page, rev: result.rev, ops: result.ops, client } });
    return send(response, 200, { page: result.page, rev: result.rev, count: result.ops.length });
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/boards\/([\w-]+)\/preview$/))) {
    const body = await readBody(request, 400_000);
    const items = previewOf(body);
    if (!items || !CLIENT.test(body.client ?? "")) return send(response, 400, { error: "pass client and items" });
    live.emit({ key, name: "board-preview", data: { page: match[1], client: body.client, items, done: body.done === true }, except: body.client });
    return send(response, 204, "", "text/plain");
  }
  if (request.method === "POST" && path === "/api/pages") {
    const body = await readBody(request);
    return send(response, 201, await book.createPage({ name: body.name, kind: body.kind === "board" ? "board" : undefined, by: user?.name ?? body.by }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/pages\/([\w-]+)$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.updatePage({ page: match[1], name: body.name, index: body.index, by: user?.name ?? body.by }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/pages\/([\w-]+)\/delete$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.deletePage({ page: match[1], by: user?.name ?? body.by }));
  }
  if (request.method === "POST" && (match = path.match(/^\/api\/sections\/([\w-]+)\/page$/))) {
    const body = await readBody(request);
    return send(response, 200, await book.moveSection({ section: match[1], page: body.page, by: user?.name ?? body.by }));
  }
  return send(response, 404, { error: "not found" });
}

const GUEST_TEXT_LIMIT = 2000;

function sharePath(key, token) {
  return `${key ? `/${key}` : ""}/s/${token}`;
}

function goneLink(request, response, path) {
  if (/(^|\/)api\//.test(path)) return send(response, 404, { error: "this link expired or was revoked" });
  const language = languageOf(request);
  return send(
    response,
    404,
    `<!doctype html><html lang="${language}"><meta charset="utf-8"><title>Screenbook</title><body style="font-family:system-ui;padding:48px;max-width:520px"><h1 style="font-weight:400">${escapeHtml(translate(language, "Link unavailable"))}</h1><p>${escapeHtml(translate(language, "This link expired or was revoked. Ask whoever sent it for a new one."))}</p></body>`,
    "text/html; charset=utf-8",
  );
}

async function shareRoute({ book, base, token, request, response, path, url, makeThumb = defaultThumb, takeShot = defaultShot }) {
  const share = await book.openShare(token);
  if (!share) return goneLink(request, response, path);
  let match;
  if (path === "") {
    response.writeHead(302, { Location: `${base}/` });
    return response.end();
  }
  if (request.method === "GET" && path === "/") return send(response, 200, await viewerPage(request, base), TYPES[".html"]);
  if (request.method === "GET" && path === "/api/me") {
    return send(response, 200, { auth: false, user: null, share: { proposal: share.proposal, expiresAt: share.expiresAt } });
  }
  if (request.method === "GET" && path === "/api/overview") return sendFresh(request, response, await book.sharedOverview(share));
  if (request.method === "GET" && (match = path.match(/^\/api\/screens\/([\w-]+)\/v(\d+)\.(html|png|thumb\.webp)$/))) {
    const [, id, version, kind] = match;
    await book.sharedScreen(share, id, Number(version));
    if (kind === "html") return sendScreenHtml(response, book, id, Number(version));
    if (kind === "png") return sendScreenPng(response, book, id, Number(version), url, takeShot);
    return sendScreenThumb(response, book, id, Number(version), url, makeThumb, takeShot);
  }
  if (request.method === "GET" && (match = path.match(/^\/api\/comments\/([\w-]+)$/))) {
    await book.sharedScreen(share, match[1]);
    return send(response, 200, await book.comments(match[1]));
  }
  if (request.method === "GET" && (match = path.match(ATTACHMENT))) {
    await book.sharedScreen(share, match[1]);
    return sendAttachment(response, book, match[1], match[2]);
  }
  if (request.method === "POST" && path === "/api/comments") {
    const body = await readBody(request);
    await book.sharedScreen(share, String(body.screen), body.version == null ? null : Number(body.version));
    const author = String(body.author ?? "").trim().slice(0, 40);
    if (!author) throw new Error("comment needs an author");
    if (String(body.text ?? "").length > GUEST_TEXT_LIMIT) throw new Error(`a comment from a shared link has at most ${GUEST_TEXT_LIMIT} characters`);
    const { screen, el, els, point, version, text, replyTo } = body;
    return send(response, 201, await book.comment({ screen, el, els, point, version, text, replyTo, author, kind: "guest" }));
  }
  return send(response, 404, { error: "not found" });
}

const APP_V2_FILES = new Set(["app.js", "app.css"]);

async function appV2Route(response, path) {
  const file = path.slice("/app-v2/".length);
  if (APP_V2_FILES.has(file)) {
    const content = await readFile(join(BETA_DIR, "app-v2", file));
    return send(response, 200, content, TYPES[extname(file)]);
  }
  const html = await readFile(join(BETA_DIR, "app-v2", "index.html"));
  return send(response, 200, html, TYPES[".html"]);
}

async function staticRoute(response, file) {
  const asset = await readStatic(file);
  if (!asset) return send(response, 404, { error: "not found" });
  return send(response, 200, asset.body, asset.type);
}

async function betaStaticRoute(request, response, file, url) {
  const asset = await betaStatic(file, url.searchParams.get("v"));
  if (!asset) return send(response, 404, { error: "not found" });
  if (request.headers["if-none-match"] === asset.etag) return notModified(response, asset.etag, { "Cache-Control": asset.cache });
  return sendRaw(response, 200, await asset.body(), asset.type, { ETag: asset.etag, "Cache-Control": asset.cache }, asset.etag);
}

function connectPage({ login, callback, state, label, language }) {
  const tr = (text, vars) => escapeAttr(translate(language, text, vars));
  const field = (name, value) => `<input type="hidden" name="${name}" value="${escapeAttr(value)}">`;
  return `<!doctype html><html lang="${language}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${tr("Connect your chat")} · Screenbook</title><link rel="icon" href="/logo.svg" type="image/svg+xml"><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/ui.css"><script>try{document.documentElement.dataset.theme=localStorage.getItem("screenbook.theme")||(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light")}catch(e){}</script></head><body class="connect-page"><main class="connect-card"><img src="/logo.svg" alt="" width="40" height="40"><h1>${tr("Connect your chat to Screenbook")}</h1><p>${tr("The chat on your computer will draw and comment as {login}. The key stays on that computer only and lasts 180 days.", { login: login })}</p><form method="post" action="/connect">${field("callback", callback)}${field("state", state)}${field("label", label)}<button class="btn primary">${tr("Connect")}</button></form></main></body></html>`;
}

function escapeAttr(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
}

async function readForm(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 8000) throw Object.assign(new Error("body too large"), { status: 413 });
    chunks.push(chunk);
  }
  return Object.fromEntries(new URLSearchParams(Buffer.concat(chunks).toString("utf8")));
}

async function connectRoute({ request, response, url, auth, keys }) {
  const input = request.method === "POST" ? await readForm(request) : Object.fromEntries(url.searchParams);
  const callback = String(input.callback ?? "");
  const state = String(input.state ?? "");
  const label = String(input.label ?? "chat").slice(0, 80);
  if (!isLoopback(callback) || !/^[\w-]{8,80}$/.test(state)) return send(response, 400, { error: translate(languageOf(request), "This connect link is not valid; start the login from your chat again") });
  const who = auth ? auth.user(request) : { login: "local", name: "local" };
  if (!who) return auth.redirect(response, `/auth/login?next=${encodeURIComponent(`/connect${url.search}`)}`);
  if (request.method !== "POST") return send(response, 200, connectPage({ login: who.login, callback, state, label, language: languageOf(request) }), TYPES[".html"]);
  const key = await keys.mint(who, label);
  const back = new URL(callback);
  back.searchParams.set("key", key);
  back.searchParams.set("state", state);
  response.writeHead(303, { Location: back.toString(), "Cache-Control": "no-store" });
  return response.end();
}

export function createViewerServer({ store, auth = null, live = createLive(), ai: givenAi = null, keys = createKeys({ store }), people = null, makeThumb = defaultThumb, takeShot = defaultShot, notice = null, alwaysBeta = false }) {
  const ai = notice ? null : givenAi;
  const single = new Book(store);
  const whatsNew = createWhatsNew({ store });
  const seen = new Map();
  const bookFor = productBooks(store);
  let multi = null;
  let checkedAt = 0;

  async function isMultiNow() {
    if (multi === null || Date.now() - checkedAt > 10000) {
      multi = await isMulti(store);
      checkedAt = Date.now();
    }
    return multi;
  }

  async function route(request, response) {
    const url = new URL(request.url, "http://local");
    const path = decodeURIComponent(url.pathname);

    if (path === "/healthz") return send(response, 200, { ok: true });
    if (auth && path.startsWith("/auth/")) return auth.handle(request, response, url);
    if (path === "/connect") return connectRoute({ request, response, url, auth, keys });
    if (request.method === "GET" && path.startsWith(BETA_PREFIX)) return betaStaticRoute(request, response, path.slice(BETA_PREFIX.length), url);
    if (request.method === "GET" && STATIC_FILES.has(path.slice(1))) return staticRoute(response, path.slice(1));
    const shared = path.match(/^(?:\/([a-z0-9][a-z0-9-]*))?\/s\/([\w-]+)(\/.*)?$/);
    if (shared && Boolean(shared[1]) === (await isMultiNow())) {
      const [, product, token, rest = ""] = shared;
      const book = product ? await bookFor(product) : single;
      return shareRoute({ book, base: sharePath(product, token), token, request, response, path: rest, url, makeThumb, takeShot });
    }
    const presence = request.method === "POST" && /(^|\/)api\/(presence|rpc)$/.test(path);
    const internal = presence && ai ? ai.userFromToken(request) : null;
    const keyed = presence && !internal ? await keys.fromRequest(request) : null;
    const user = internal ?? keyed ?? (auth ? (auth.user(request) ?? (presence ? await auth.userFromToken(request) : null)) : null);
    if (auth && !user) {
      if (/(^|\/)api\//.test(path)) return send(response, 401, { error: "sign in with your GitHub account" });
      if (isLinkPreviewBot(request)) return send(response, 200, linkPreviewPage(), TYPES[".html"]);
      return auth.redirect(response, `/auth/login?next=${encodeURIComponent(url.pathname + url.search)}`);
    }

    if (user?.app && !(request.method === "POST" && /(^|\/)api\/rpc$/.test(path))) return send(response, 403, { error: "an app can only read" });
    if (request.method === "POST" && path === "/api/keys/revoke" && user && !user.via) return send(response, 200, { revoked: await keys.revokeAll(user.login) });
    rememberPerson(seen, user);

    if (request.method === "GET" && (path === "/app-v2" || path.startsWith("/app-v2/"))) return appV2Route(response, path);
    if (request.method === "POST" && path === "/api/whats-new") {
      if (user && !user.via) await whatsNew.seen(user.login);
      return send(response, 204, "", "text/plain");
    }
    const showWhatsNew = async () => (alwaysBeta || wantsBeta(request)) && !notice && (user ? !user.via && (await whatsNew.pending(user.login).catch(() => false)) : true);

    if (!(await isMultiNow())) {
      if (request.method === "GET" && path === "/api/me") return send(response, 200, { auth: Boolean(auth), user, ai: Boolean(ai) });
      if (path.startsWith("/api/")) return apiRoute({ book: single, key: "", live, ai, auth, request, response, path, url, user, people, seen, makeThumb, takeShot });
      if (request.method === "GET" && path === "/") return send(response, 200, await viewerPage(request, "", { notice, alwaysBeta, whatsNew: await showWhatsNew() }), TYPES[".html"]);
      return send(response, 404, { error: "not found" });
    }

    if (request.method === "GET" && path === "/") {
      const beta = alwaysBeta || wantsBeta(request);
      const language = languageOf(request);
      const page = productsPage(language, await productSummaries(store), { beta: beta ? { active: live.peopleIn } : null });
      const ready = beta ? await pinnedPage((await showWhatsNew()) ? withWhatsNew(page, language) : page) : page;
      return send(response, 200, notice ? withNotice(ready, notice) : ready, TYPES[".html"]);
    }
    if (request.method === "POST" && path === "/api/rpc") {
      return rpcCall(
        request,
        response,
        methodsFor(
          {
            isMulti: () => true,
            listProducts: () => listProducts(store),
            createProduct: (input) => createProduct(store, input ?? {}).finally(() => (multi = null)),
          },
          user,
        ),
      );
    }
    if (request.method === "GET" && path === "/api/products") {
      return send(response, 200, await listProducts(store));
    }
    if (request.method === "POST" && path === "/api/products") {
      const body = await readBody(request);
      const created = await createProduct(store, { name: body.name });
      multi = null;
      return send(response, 201, { ...created, url: `/${created.id}/` });
    }
    const match = path.match(/^\/([a-z0-9][a-z0-9-]*)(\/.*)?$/);
    if (!match) return send(response, 404, { error: "not found" });
    const [, product, rest = ""] = match;
    const book = await bookFor(product);
    if (rest === "") {
      response.writeHead(302, { Location: `/${product}/${url.search}` });
      return response.end();
    }
    if (request.method === "GET" && rest === "/api/me") return send(response, 200, { auth: Boolean(auth), user, ai: Boolean(ai) });
    if (rest.startsWith("/api/")) return apiRoute({ book, key: product, live, ai, auth, request, response, path: rest, url, user, people, seen, makeThumb, takeShot });
    if (request.method === "GET" && rest === "/") return send(response, 200, await viewerPage(request, `/${product}`, { notice, alwaysBeta, whatsNew: await showWhatsNew() }), TYPES[".html"]);
    if (request.method === "GET" && STATIC_FILES.has(rest.slice(1))) return staticRoute(response, rest.slice(1));
    return send(response, 404, { error: "not found" });
  }

  return createServer((request, response) => {
    response.acceptEncoding = request.headers["accept-encoding"] ?? "";
    route(request, response).catch((error) => {
      const status = error.status ?? (/^only the author/.test(error.message) ? 403 : /^no (screen|proposal|comment|product|image)|has no version/.test(error.message) ? 404 : 400);
      send(response, status, { error: error.message });
    });
  });
}
