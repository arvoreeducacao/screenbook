import { t } from "./i18n.js";

export const UNSECTIONED = { id: null, name: t("No section") };

export function baseOf(screen, byId) {
  const seen = new Set([screen.id]);
  let current = screen;
  while (current.variantOf && byId.has(current.variantOf) && !seen.has(current.variantOf)) {
    seen.add(current.variantOf);
    current = byId.get(current.variantOf);
  }
  return current;
}

export function arrange(sections, screens) {
  const byId = new Map(screens.map((screen) => [screen.id, screen]));
  const known = new Set(sections.map((section) => section.id));
  const rank = new Map();
  sections.forEach((section) => (section.screens ?? []).forEach((id, index) => rank.set(id, index)));
  const byPlace = (a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity) || a.number - b.number;
  const bases = new Map();
  for (const screen of screens) {
    const base = baseOf(screen, byId);
    if (!bases.has(base.id)) bases.set(base.id, { screen: base, variants: [] });
    if (base !== screen) bases.get(base.id).variants.push(screen);
  }
  const groups = [...bases.values()].sort((a, b) => byPlace(a.screen, b.screen));
  groups.forEach((group) => group.variants.sort(byPlace));
  const all = groups.some((group) => !known.has(group.screen.section)) ? [...sections, UNSECTIONED] : sections;
  return all
    .map((section) => ({
      section,
      groups: groups.filter((group) => (section.id ? group.screen.section === section.id : !known.has(group.screen.section))),
    }))
    .filter((entry) => entry.groups.length);
}

export function columnsPerRow(sizes, { max, gap, rowGap, ratio }) {
  let best = { count: 1, score: Infinity };
  for (let count = 1; count <= Math.min(max, sizes.length); count++) {
    let width = 0;
    let height = 0;
    for (let start = 0; start < sizes.length; start += count) {
      const row = sizes.slice(start, start + count);
      width = Math.max(width, row.reduce((sum, size) => sum + size.width + gap, 0));
      height += Math.max(...row.map((size) => size.height)) + rowGap;
    }
    const score = Math.max(width / ratio, height);
    if (score < best.score) best = { count, score };
  }
  return best.count;
}

function packInto(boxes, limit, gap) {
  let line = [{ x: 0, width: Infinity, y: 0 }];
  let right = 0;
  let bottom = 0;
  const spots = boxes.map((box) => {
    const width = box.width + gap;
    let best = null;
    line.forEach((segment, index) => {
      if (segment.x > 0 && segment.x + width > limit) return;
      let y = 0;
      for (let at = index; at < line.length && line[at].x < segment.x + width; at++) y = Math.max(y, line[at].y);
      if (!best || y < best.y) best = { x: segment.x, y };
    });
    const end = best.x + width;
    line = [
      ...line.filter((segment) => segment.x < best.x),
      { x: best.x, width, y: best.y + box.height + gap },
      ...line.filter((segment) => segment.x + segment.width > end).map((segment) => (segment.x >= end ? segment : { x: end, width: segment.x + segment.width - end, y: segment.y })),
    ];
    right = Math.max(right, best.x + box.width);
    bottom = Math.max(bottom, best.y + box.height);
    return best;
  });
  return { spots, right, bottom };
}

export function packBoxes(boxes, { gap, ratio }) {
  if (!boxes.length) return [];
  const widest = Math.max(...boxes.map((box) => box.width)) + gap;
  const side = Math.sqrt(boxes.reduce((sum, box) => sum + (box.width + gap) * (box.height + gap), 0) * ratio);
  let best = null;
  for (let step = 0; step <= 16; step++) {
    const packed = packInto(boxes, Math.max(widest, side * (0.8 + step * 0.05)), gap);
    const score = Math.max(packed.right / ratio, packed.bottom);
    if (!best || score < best.score) best = { score, spots: packed.spots };
  }
  return best.spots;
}
