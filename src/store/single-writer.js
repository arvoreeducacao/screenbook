import { AsyncLocalStorage } from "node:async_hooks";

const CACHE_BYTES = 192 * 1024 * 1024;
const METADATA_CACHE_BYTES = 64 * 1024 * 1024;
const METADATA = /\.jsonl?$/;

function lruCache(limit) {
  const entries = new Map();
  let used = 0;

  return {
    has: (path) => entries.has(path),
    get(path) {
      const data = entries.get(path);
      entries.delete(path);
      entries.set(path, data);
      return data;
    },
    set(path, data) {
      if (entries.has(path)) {
        used -= entries.get(path)?.length ?? 0;
        entries.delete(path);
      }
      if (data && data.length > limit / 8) return;
      entries.set(path, data);
      used += data?.length ?? 0;
      for (const [key, item] of entries) {
        if (used <= limit) break;
        entries.delete(key);
        used -= item?.length ?? 0;
      }
    },
  };
}

export function singleWriter(store, { cacheBytes = CACHE_BYTES, metadataCacheBytes = METADATA_CACHE_BYTES } = {}) {
  const files = lruCache(cacheBytes);
  const metadata = lruCache(metadataCacheBytes);
  const loading = new Map();
  const writing = new Map();
  let index = null;
  let chain = Promise.resolve();
  const inside = new AsyncLocalStorage();

  function cacheFor(path) {
    return METADATA.test(path) ? metadata : files;
  }

  async function keys() {
    index ??= store.list("").then((found) => new Set(found));
    return index;
  }

  async function read(path) {
    const saving = writing.get(path);
    if (saving) await saving.catch(() => {});
    const cache = cacheFor(path);
    if (cache.has(path)) return cache.get(path);
    const known = await keys();
    if (!known.has(path)) return null;
    if (loading.has(path)) return loading.get(path);
    const pending = store.read(path).then(
      (data) => {
        if (loading.get(path) === pending) {
          loading.delete(path);
          cache.set(path, data);
        }
        return data;
      },
      (error) => {
        if (loading.get(path) === pending) loading.delete(path);
        throw error;
      },
    );
    loading.set(path, pending);
    return pending;
  }

  async function write(path, data) {
    const buffer = Buffer.from(data);
    loading.delete(path);
    const previous = writing.get(path)?.catch(() => {}) ?? Promise.resolve();
    const saving = previous.then(async () => {
      await store.write(path, buffer);
      (await keys()).add(path);
      loading.delete(path);
      cacheFor(path).set(path, buffer);
    });
    writing.set(path, saving);
    try {
      await saving;
    } finally {
      if (writing.get(path) === saving) writing.delete(path);
    }
  }

  function transaction(message, work) {
    if (inside.getStore()) return work();
    const run = chain.then(() => inside.run(true, work));
    chain = run.catch(() => {});
    return run;
  }

  return {
    kind: store.kind,
    describe: () => store.describe(),
    read,
    write,
    append: (path, text) =>
      transaction(null, async () => {
        const current = (await read(path))?.toString("utf8") ?? "";
        await write(path, current + text);
      }),
    async list(prefix) {
      const known = await keys();
      const start = String(prefix ?? "").replace(/\/+$/, "");
      return [...known].filter((path) => start === "" || path === start || path.startsWith(`${start}/`)).sort();
    },
    transaction,
    canRead: store.canRead,
    token: store.token,
  };
}
