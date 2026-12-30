// Where the labels of the map and the elevation graph go, so that none lies on another and none is cut off.

const EDGE = 4; // px kept free at the sides
const apart = (a, b) => a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

// Labels of points on the map. items: { x, y } of the point, w and h of its label, gap between the two, rank.
// size: { x, y } of the map. top: px at the top taken by the buttons.
// -> for each { below, shift, shown }: under its point, px moved sideways, and false where a label of a higher rank is
export function placeMapLabels(items, size, top = 0) {
  const out = [];
  const taken = [];
  items.map((item, i) => [item, i]).sort(([a], [b]) => b.rank - a.rank).forEach(([{ x, y, w, h, gap }, i]) => {
    const over = y - gap - h - top;
    const under = size.y - EDGE - (y + gap + h);
    const below = over < 0 && (under >= 0 || under > over);
    const left = x - w / 2;
    // A point outside the map keeps its label with it
    const shift = x < 0 || x > size.x ? 0 : Math.round(clamp(left, EDGE, Math.max(EDGE, size.x - EDGE - w)) - left);
    const box = { x: left + shift, y: below ? y + gap : y - gap - h, w, h };
    const shown = taken.every((b) => apart(b, box));
    if (shown) taken.push(box);
    out[i] = { below, shift, shown };
  });
  return out;
}

// Labels of the graph, in a row at its top and one at its bottom. items, the most important first: { x, w, row: 'top',
// 'bottom' or undefined for either, start: begins at x instead of around it, y of its point if it has one }. plot: { x, y, width, height }.
// -> for each { x, y } of its top left corner, or null where there is no room
export function placeGraphLabels(items, plot, h) {
  const taken = items.filter((item) => item.y !== undefined).map((item) => ({ x: item.x - 7, y: item.y - 7, w: 14, h: 14 }));
  return items.map(({ x, w, row, start }) => {
    const left = clamp(start ? x : x - w / 2, plot.x, Math.max(plot.x, plot.x + plot.width - w));
    const rows = { top: plot.y + 1, bottom: plot.y + plot.height - h - 1 };
    const box = (row ? [row] : ['top', 'bottom']).map((r) => ({ x: left, y: rows[r], w, h })).find((b) => taken.every((t) => apart(t, b)));
    if (!box) return null;
    taken.push(box);
    return { x: box.x, y: box.y };
  });
}
