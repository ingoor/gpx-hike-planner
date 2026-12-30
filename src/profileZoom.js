// Zoom and pan of the elevation profile. A range is [fromKm, toKm]; null means the whole trail.

// Smallest section the profile zooms to: 200 m, or 1/500 of a very long trail
export const minSpanKm = (total) => Math.max(0.2, total / 500);

// Keeps a range inside the trail and at least the smallest span; null when it covers the whole trail
export function clampRange(from, to, total) {
  if (!(total > 0)) return null;
  let a = Math.min(from, to);
  let b = Math.max(from, to);
  const span = Math.max(b - a, minSpanKm(total));
  if (span >= total * 0.995) return null;
  if (b - a < span) { const mid = (a + b) / 2; a = mid - span / 2; b = mid + span / 2; }
  if (a < 0) { b -= a; a = 0; }
  if (b > total) { a -= b - total; b = total; }
  return [Math.max(0, a), Math.min(total, b)];
}

// Whether two ranges are the same, to the metre
export const sameRange = (a, b) => (a && b ? Math.abs(a[0] - b[0]) < 1e-3 && Math.abs(a[1] - b[1]) < 1e-3 : !a && !b);

// Zooms by factor (< 1 zooms in) so that the km at `frac` of the width stays where it is
export function zoomAround(range, total, km, frac, factor) {
  const [from, to] = range ?? [0, total];
  const span = (to - from) * factor;
  return clampRange(km - frac * span, km - frac * span + span, total);
}

// Moves the range by deltaKm, keeping its span
export function panRange(range, total, deltaKm) {
  if (!range) return null;
  const span = range[1] - range[0];
  const from = Math.min(Math.max(0, range[0] + deltaKm), total - span);
  return [from, from + span];
}

// Elevation axis for the points in a range, rounded to a step that fits the height shown
export function elevationDomain(points, from, to) {
  let lo = Infinity;
  let hi = -Infinity;
  for (const p of points) {
    if (p.distance < from || p.distance > to) continue;
    if (p.elevation < lo) lo = p.elevation;
    if (p.elevation > hi) hi = p.elevation;
  }
  if (!Number.isFinite(lo)) return null;
  const step = hi - lo > 400 ? 50 : hi - lo > 100 ? 20 : 10;
  const min = Math.floor(lo / step) * step;
  const max = Math.ceil(hi / step) * step;
  return [min, max > min ? max : min + step];
}

// Round km marks for a zoomed distance axis, about five to eight of them
export function zoomTicks(from, to) {
  const span = to - from;
  const step = [0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20, 25, 50, 100].find((x) => span / x <= 8) ?? 200;
  const ticks = [];
  for (let k = Math.ceil(from / step - 1e-9) * step; k <= to + 1e-9; k += step) ticks.push(Math.round(k * 1000) / 1000);
  return ticks;
}

// The parts of the trail inside a box on the map, as [fromKm, toKm] in order along the trail
export function partsInBox(points, { south, west, north, east }) {
  const parts = [];
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1];
    const q = points[i];
    if (p.segment !== q.segment) continue;
    // From which to which fraction of this step lies inside (Liang-Barsky)
    let t0 = 0;
    let t1 = 1;
    for (const [d, room] of [[p.lon - q.lon, p.lon - west], [q.lon - p.lon, east - p.lon], [p.lat - q.lat, p.lat - south], [q.lat - p.lat, north - p.lat]]) {
      if (d === 0) { if (room < 0) t1 = -1; } else if (d < 0) t0 = Math.max(t0, room / d); else t1 = Math.min(t1, room / d);
    }
    if (t0 > t1) continue;
    const km = q.distance - p.distance;
    const from = p.distance + t0 * km;
    const to = p.distance + t1 * km;
    const prev = parts[parts.length - 1];
    if (prev && from - prev[1] < 1e-6) prev[1] = to; else parts.push([from, to]);
  }
  return parts;
}

// The section of the profile that belongs to what the map shows. A trail can pass the same place more than once
// (a loop, there and back): then one part counts, first of all the chosen day (day), then what the profile
// showed before (range), then the longest. Short stretches outside the map are bridged.
// null: the whole trail. undefined: no trail in view, so nothing to change.
export function rangeInBox(points, box, total, { day = null, range = null } = {}) {
  const parts = [];
  for (const [from, to] of partsInBox(points, box)) {
    const prev = parts[parts.length - 1];
    if (prev && from - prev[1] < 0.2 * (prev[1] - prev[0] + to - from)) prev[1] = to; else parts.push([from, to]);
  }
  if (parts.length === 0) return undefined;
  const shared = ([a, b], other) => (other ? Math.max(0, Math.min(b, other[1]) - Math.max(a, other[0])) : 0);
  const score = (part) => part[1] - part[0] + 10 * shared(part, day) + 2 * shared(part, range);
  const [from, to] = parts.reduce((best, part) => (score(part) > score(best) ? part : best));
  return clampRange(from, to, total);
}
