const STILL_WRITABLE = /(^|\/)screens\/[\w-]+\/v\d+(\.png|\.thumb(\.[\w-]+)?\.webp)$|(^|\/)presence\/[\w.-]+\.json$|^_(keys|accounts)\//;

export function frozenStore(store, notice) {
  const refuse = (path) => {
    if (!STILL_WRITABLE.test(String(path))) throw Object.assign(new Error(notice), { status: 503 });
  };
  return {
    ...store,
    async write(path, data) {
      refuse(path);
      return store.write(path, data);
    },
    async append(path, text) {
      refuse(path);
      return store.append(path, text);
    },
  };
}
