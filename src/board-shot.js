import { createViewerServer } from "./server.js";
import { captureView } from "./render.js";

const LONG_SIDE = 1600;
const SHORT_SIDE_MIN = 560;
const PAD = 48;
const viewers = new WeakMap();

function viewerFor(store) {
  if (!viewers.has(store)) {
    viewers.set(
      store,
      new Promise((resolve, reject) => {
        const server = createViewerServer({ store, alwaysBeta: true });
        server.once("error", reject);
        server.listen(0, "127.0.0.1", () => {
          server.unref();
          resolve(`http://127.0.0.1:${server.address().port}`);
        });
      }),
    );
  }
  return viewers.get(store);
}

export function shotSize(box) {
  const width = box.right - box.left;
  const height = box.bottom - box.top;
  if (width >= height) return { width: LONG_SIDE, height: Math.max(SHORT_SIDE_MIN, Math.min(LONG_SIDE, Math.round((LONG_SIDE * height) / width))) };
  return { width: Math.max(SHORT_SIDE_MIN, Math.round((LONG_SIDE * width) / height)), height: LONG_SIDE };
}

export function paddedBox([left, top, right, bottom]) {
  return { left: left - PAD, top: top - PAD, right: right + PAD, bottom: bottom + PAD };
}

export async function shootBoard(store, { page, bounds }) {
  const origin = await viewerFor(store);
  const box = paddedBox(bounds);
  const size = shotSize(box);
  const png = await captureView(`${origin}/?page=${encodeURIComponent(page)}`, { ...size, box, ready: `#board[data-loaded="${page}"]` });
  return { png, ...size };
}
