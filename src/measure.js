// Measuring between two points on the map: the straight line, and the way along the trail when both lie on it.
import { SLOPE_LEGEND, calculateDistance, computeSegmentSlopes, slopeColor } from './trail.js';

const M_PER_DEG = 111195;

// Every time the trail passes within at.m metres of a place, the nearest point of each pass: [{ km, lat, lon, elevation, off (m) }].
// There and back, or where a loop closes, there is more than one; passes clearly farther off than the nearest are left out.
export function spotsNear(points, at) {
  const c = Math.cos((at.lat * Math.PI) / 180);
  const found = [];
  let pass = null;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1]; const q = points[i];
    const dx = (q.lon - p.lon) * c * M_PER_DEG; const dy = (q.lat - p.lat) * M_PER_DEG;
    const px = (at.lon - p.lon) * c * M_PER_DEG; const py = (at.lat - p.lat) * M_PER_DEG;
    const l2 = dx * dx + dy * dy;
    const f = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
    const off = Math.hypot(px - f * dx, py - f * dy);
    if (p.segment !== q.segment || off > at.m) { pass = null; continue; }
    if (!pass || off < pass.off) {
      const between = (key) => p[key] + f * (q[key] - p[key]);
      const spot = { off, km: between('distance'), lat: between('lat'), lon: between('lon'), elevation: between('elevation') };
      if (pass) Object.assign(pass, spot); else { pass = spot; found.push(pass); }
    }
    if (Math.hypot(px - dx, py - dy) > at.m) pass = null; // this step leads away again
  }
  const best = Math.min(...found.map((x) => x.off));
  return found.filter((x) => x.off <= best + at.m / 4).sort((x, y) => x.off - y.off);
}

// Climb and descent in metres between two distances (km) along the trail, in walking direction
export function climbBetween(points, from, to) {
  let up = 0; let down = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i - 1]; const q = points[i];
    const km = q.distance - p.distance;
    if (q.distance <= from || p.distance >= to || p.segment !== q.segment || !(km > 0)) continue;
    const part = (Math.min(q.distance, to) - Math.max(p.distance, from)) / km;
    const by = (q.elevation - p.elevation) * part;
    if (by > 0) up += by; else down -= by;
  }
  return { up, down };
}

const slopesKept = new WeakMap(); // points -> slope (%) of the step from each point to the next, as in the colours of the trail
function slopesOf(points) {
  if (!slopesKept.has(points)) {
    const slopes = [];
    for (let from = 0, i = 1; i <= points.length; i++) {
      if (i < points.length && points[i].segment === points[from].segment) continue;
      slopes.push(...computeSegmentSlopes(points.slice(from, i)), 0);
      from = i;
    }
    slopesKept.set(points, slopes);
  }
  return slopesKept.get(points);
}

// Steepness of the way between two distances (km): { average (%, up and down both count), steepest (%), level, color }.
// level: the average in the classes of the map legend. null when the ends are at the same place
export function steepness(points, from, to, { up, down }) {
  if (!(to - from > 0.001)) return null;
  const average = (up + down) / (to - from) / 10;
  let steepest = average;
  slopesOf(points).forEach((x, i) => { if (points[i + 1]?.distance > from && points[i].distance < to) steepest = Math.max(steepest, Math.abs(x)); });
  const color = slopeColor(average);
  return { average, steepest, color, level: SLOPE_LEGEND.find(([c]) => c === color)[1].replace(/ \(.*/, '') };
}

// a, b: { lat, lon, m }, m: how near to the trail (metres) counts as on it. range: [fromKm, toKm] the elevation profile shows, or null.
// { ends: [a, b], straightKm, trail: { km, up, down, steep (see steepness) } | null }; an end on the trail is moved onto it and has its km and elevation
export function measure(points, a, b, range = null) {
  const [onA, onB] = [a, b].map((x) => spotsNear(points, x));
  let ends = [onA[0] ?? a, onB[0] ?? b];
  let trail = null;
  if (onA.length && onB.length) {
    // Of several passes the two in view, then the two nearest to each other along the trail
    const seen = (x) => (!range || (x.km >= range[0] && x.km <= range[1]) ? 0 : 1);
    const pairs = onA.flatMap((x) => onB.map((y) => ({ ends: [x, y], out: seen(x) + seen(y), km: Math.abs(x.km - y.km) })));
    const best = pairs.reduce((p, q) => (q.out < p.out || (q.out === p.out && q.km < p.km - 1e-6) ? q : p));
    ends = best.ends;
    const [from, to] = ends.map((x) => x.km).sort((x, y) => x - y);
    const climb = climbBetween(points, from, to);
    trail = { km: best.km, ...climb, steep: steepness(points, from, to, climb) };
  }
  return { ends, straightKm: calculateDistance(ends[0].lat, ends[0].lon, ends[1].lat, ends[1].lon), trail };
}

export const lengthText = (km) => (km < 0.9995 ? `${Math.round(km * 1000)} m` : `${km.toFixed(2)} km`);

const clamp = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));
const apart = (p, q) => Math.abs(p.x - q.x) >= (p.w + q.w) / 2 || Math.abs(p.y - q.y) >= (p.h + q.h) / 2;

// Middles of the three labels on a map of w x h pixels: the height above each end, and the figures between the ends, or
// above, below or beside them when there is no room. a, b: { x, y } of the ends; touch: fingers cover the ends
export function placeLabels(a, b, { w, h }, end, mid, touch) {
  const cover = touch ? 56 : 18;
  const gap = cover / 2 + end.h / 2 + 2;
  const [p, q] = [a, b].map((x) => ({
    x: clamp(x.x, end.w / 2 + 4, w - end.w / 2 - 4), y: x.y - gap < end.h / 2 + 4 ? x.y + gap : x.y - gap, w: end.w, h: end.h,
  }));
  if (!apart(p, q)) { // side by side
    const [left, right] = a.x <= b.x ? [p, q] : [q, p];
    const middle = clamp((p.x + q.x) / 2, end.w + 5, w - end.w - 5);
    left.x = middle - end.w / 2 - 1;
    right.x = middle + end.w / 2 + 1;
  }
  const taken = [p, q, ...[a, b].map((x) => ({ x: x.x, y: x.y, w: cover, h: cover }))];
  const top = Math.min(...taken.map((x) => x.y - x.h / 2)); const bottom = Math.max(...taken.map((x) => x.y + x.h / 2));
  // Clear of the buttons at the sides of the map
  const x = clamp((a.x + b.x) / 2, 50 + mid.w / 2, w - 50 - mid.w / 2);
  const left = Math.min(...taken.map((t) => t.x - t.w / 2)); const right = Math.max(...taken.map((t) => t.x + t.w / 2));
  const beside = clamp((a.y + b.y) / 2, 50 + mid.h / 2, h - 24 - mid.h / 2);
  // One end above the other: the lower one's height takes some of the room between them
  const [upper, lower] = a.y <= b.y ? [a, b] : [b, a];
  const between = (upper.y + cover / 2 + lower.y - gap - end.h / 2) / 2;
  const spots = [[x, (a.y + b.y) / 2], [x, between], [x, top - mid.h / 2 - 4], [x, bottom + mid.h / 2 + 4], [right + mid.w / 2 + 4, beside], [left - mid.w / 2 - 4, beside]]
    .map(([sx, y]) => ({ x: sx, y, w: mid.w, h: mid.h }));
  const fits = (s) => s.x - s.w / 2 >= 50 && s.x + s.w / 2 <= w - 50 && s.y - s.h / 2 >= 50 && s.y + s.h / 2 <= h - 24;
  const m = spots.find((s) => fits(s) && taken.every((t) => apart(s, t))) ?? { ...spots[1], y: clamp(spots[1].y, 50 + mid.h / 2, h - 24 - mid.h / 2) };
  return { ends: [p, q].map(({ x: px, y }) => ({ x: px, y })), mid: { x: m.x, y: m.y } };
}
