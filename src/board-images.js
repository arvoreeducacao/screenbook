import { createHash } from "node:crypto";
import { lookup as dnsLookup } from "node:dns";
import { readFile, stat } from "node:fs/promises";
import { request as httpsRequest } from "node:https";
import { isIP } from "node:net";
import { homedir } from "node:os";
import { resolve as resolvePath } from "node:path";
import { IMAGE_TYPES, imageExtensionOf } from "../viewer-beta/attachments.js";

export const BOARD_IMAGE_BYTES = 8_000_000;
export const BOARD_IMAGES_PER_CALL_BYTES = 24_000_000;
const FETCH_MS = 15000;
const REDIRECTS = 3;
const FITTED_SIDE = 480;
const BASE64 = /^[A-Za-z0-9+/=_-\s]+$/;
const TOO_BIG = `an image takes at most ${BOARD_IMAGE_BYTES / 1_000_000} MB`;
const NOT_IMAGE = "an image must be a PNG, JPEG, WebP or GIF";

function bytesFromText(text) {
  const body = text.startsWith("data:") ? text.slice(text.indexOf(",") + 1) : text;
  return Buffer.from(body.replace(/\s+/g, ""), "base64");
}

export function checkedImage(bytes) {
  if (!Buffer.isBuffer(bytes) || !bytes.length) throw new Error(NOT_IMAGE);
  if (bytes.length > BOARD_IMAGE_BYTES) throw new Error(TOO_BIG);
  const extension = imageExtensionOf(bytes);
  if (!extension) throw new Error(NOT_IMAGE);
  return { bytes, extension, type: IMAGE_TYPES[extension], file: `${createHash("sha256").update(bytes).digest("hex").slice(0, 32)}.${extension}` };
}

export function imageBytesOf(value) {
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  if (typeof value !== "string" || !value.trim()) throw new Error(NOT_IMAGE);
  return bytesFromText(value.trim());
}

export function imageSize(bytes) {
  const extension = imageExtensionOf(bytes);
  try {
    if (extension === "png") return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    if (extension === "gif") return { width: bytes.readUInt16LE(6), height: bytes.readUInt16LE(8) };
    if (extension === "webp") {
      const chunk = bytes.toString("latin1", 12, 16);
      if (chunk === "VP8 ") return { width: bytes.readUInt16LE(26) & 0x3fff, height: bytes.readUInt16LE(28) & 0x3fff };
      if (chunk === "VP8L") {
        const [b0, b1, b2, b3] = bytes.subarray(21, 25);
        return { width: 1 + (((b1 & 0x3f) << 8) | b0), height: 1 + (((b3 & 0xf) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)) };
      }
      if (chunk === "VP8X") return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
      return null;
    }
    if (extension === "jpg") {
      let at = 2;
      while (at + 9 < bytes.length) {
        if (bytes[at] !== 0xff) return null;
        const marker = bytes[at + 1];
        if (marker === 0xff) {
          at += 1;
          continue;
        }
        if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
          at += 2;
          continue;
        }
        if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5) };
        at += 2 + bytes.readUInt16BE(at + 2);
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function fittedSize(bytes, { w, h } = {}) {
  const natural = imageSize(bytes);
  const ratio = natural?.width && natural?.height ? natural.width / natural.height : 4 / 3;
  const width = Number(w);
  const height = Number(h);
  if (Number.isFinite(width) && Number.isFinite(height)) return { w: width, h: height };
  if (Number.isFinite(width)) return { w: width, h: Math.round(width / ratio) };
  if (Number.isFinite(height)) return { w: Math.round(height * ratio), h: height };
  const side = Math.max(natural?.width ?? FITTED_SIDE, natural?.height ?? FITTED_SIDE);
  const scale = Math.min(1, FITTED_SIDE / side);
  const fitted = natural ? { w: natural.width * scale, h: natural.height * scale } : { w: FITTED_SIDE, h: FITTED_SIDE / ratio };
  return { w: Math.max(24, Math.round(fitted.w)), h: Math.max(24, Math.round(fitted.h)) };
}

function v4Private(address) {
  const [a, b] = address.split(".").map(Number);
  return a === 0 || a === 10 || a === 127 || a >= 224 || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0) || (a === 198 && (b === 18 || b === 19));
}

function v6Words(text) {
  let body = text;
  const dotted = body.match(/^(.*:)(\d+)\.(\d+)\.(\d+)\.(\d+)$/);
  if (dotted) {
    const [a, b, c, d] = dotted.slice(2).map(Number);
    body = `${dotted[1]}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }
  const halves = body.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const gap = 8 - left.length - right.length;
  if (halves.length === 1 ? gap !== 0 : gap < 1) return null;
  const words = [...left, ...Array(halves.length === 2 ? gap : 0).fill("0"), ...right].map((word) => parseInt(word, 16));
  return words.length === 8 && words.every((word) => Number.isInteger(word) && word >= 0 && word <= 0xffff) ? words : null;
}

function v6Private(words) {
  const [w0, w1, w2, w3, w4, w5, w6, w7] = words;
  const embedded = `${w6 >> 8}.${w6 & 255}.${w7 >> 8}.${w7 & 255}`;
  const zeroUntil = (end) => words.slice(0, end).every((word) => word === 0);
  if (zeroUntil(5) && w5 === 0xffff) return v4Private(embedded);
  if (zeroUntil(4) && w4 === 0xffff && w5 === 0) return v4Private(embedded);
  if (zeroUntil(6)) return (w6 === 0 && w7 <= 1) || v4Private(embedded);
  if (w0 === 0x64 && w1 === 0xff9b) return w2 !== 0 || w3 !== 0 || w4 !== 0 || w5 !== 0 || v4Private(embedded);
  if (w0 === 0x2002) return v4Private(`${w1 >> 8}.${w1 & 255}.${w2 >> 8}.${w2 & 255}`);
  return (w0 & 0xfe00) === 0xfc00 || (w0 & 0xffc0) === 0xfe80 || (w0 & 0xffc0) === 0xfec0 || (w0 & 0xff00) === 0xff00;
}

export function isPublicAddress(address) {
  const text = String(address ?? "").replace(/^\[|\]$/g, "").replace(/%.*$/, "").toLowerCase();
  const kind = isIP(text);
  if (kind === 4) return !v4Private(text);
  if (kind !== 6) return false;
  const words = v6Words(text);
  return words ? !v6Private(words) : false;
}

function publicLookup(hostname, options, callback) {
  dnsLookup(hostname, { ...options, all: true }, (error, addresses) => {
    if (error) return callback(error);
    const list = Array.isArray(addresses) ? addresses : [];
    if (!list.length || list.some((entry) => !isPublicAddress(entry.address))) return callback(new Error(`the image URL points to a private address (${hostname})`));
    if (options?.all) return callback(null, list);
    return callback(null, list[0].address, list[0].family);
  });
}

export function fetchImage(url, { redirects = REDIRECTS, timeout = FETCH_MS } = {}) {
  return new Promise((resolve, reject) => {
    let target;
    try {
      target = new URL(url);
    } catch {
      return reject(new Error(`"${String(url).slice(0, 80)}" is not a URL`));
    }
    if (target.protocol !== "https:") return reject(new Error("an image URL must start with https://"));
    if (isIP(target.hostname.replace(/^\[|\]$/g, "")) && !isPublicAddress(target.hostname)) return reject(new Error(`the image URL points to a private address (${target.hostname})`));
    const fail = (error) => {
      clearTimeout(timer);
      reject(error);
    };
    const request = httpsRequest(target, { method: "GET", lookup: publicLookup, headers: { Accept: "image/png,image/jpeg,image/webp,image/gif", "User-Agent": "screenbook-board" } }, (response) => {
      const status = response.statusCode ?? 0;
      if (status >= 300 && status < 400 && response.headers.location) {
        response.resume();
        clearTimeout(timer);
        if (redirects <= 0) return reject(new Error("the image URL redirects too many times"));
        return resolve(fetchImage(new URL(response.headers.location, target).href, { redirects: redirects - 1, timeout }));
      }
      if (status !== 200) {
        response.resume();
        return fail(new Error(`the image URL answered ${status}`));
      }
      if (Number(response.headers["content-length"]) > BOARD_IMAGE_BYTES) {
        response.destroy();
        return fail(new Error(TOO_BIG));
      }
      const chunks = [];
      let size = 0;
      response.on("data", (chunk) => {
        size += chunk.length;
        if (size > BOARD_IMAGE_BYTES) {
          response.destroy();
          fail(new Error(TOO_BIG));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => {
        clearTimeout(timer);
        resolve(Buffer.concat(chunks));
      });
      response.on("error", fail);
    });
    const timer = setTimeout(() => request.destroy(new Error("the image URL took too long to answer")), timeout);
    request.on("error", fail);
    request.end();
  });
}

async function readLocal(path) {
  const full = resolvePath(path.startsWith("~/") ? `${homedir()}${path.slice(1)}` : path);
  const info = await stat(full).catch(() => null);
  if (!info?.isFile()) throw new Error(`no image file at ${path}`);
  if (info.size > BOARD_IMAGE_BYTES) throw new Error(TOO_BIG);
  return readFile(full);
}

export async function readImageSource(source, { files = true, fetchUrl = fetchImage } = {}) {
  if (Buffer.isBuffer(source)) return checkedImage(source).bytes;
  const text = String(source ?? "").trim();
  if (!text) throw new Error("image is empty: pass a file path, an https URL or base64");
  if (/^https:\/\//i.test(text)) return checkedImage(await fetchUrl(text)).bytes;
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) throw new Error("an image URL must start with https://");
  if (/^data:/i.test(text)) return checkedImage(bytesFromText(text)).bytes;
  if (BASE64.test(text) && text.length >= 16) {
    const decoded = bytesFromText(text);
    if (imageExtensionOf(decoded)) return checkedImage(decoded).bytes;
  }
  if (!files) throw new Error("this chat cannot read files: pass the image as an https URL or as base64");
  return checkedImage(await readLocal(text)).bytes;
}
