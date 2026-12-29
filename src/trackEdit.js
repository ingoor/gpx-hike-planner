// Changing the trail of a loaded file by hand (#107). Such a trail need not run on mapped paths, so it is kept as it
// is, point by point; only the stretch around the dragged point is searched on the network and put in its place.

import { createWalked, metres, route, routeLine, snap } from './router.js';
import { hikeHours, samplePlaces, smoothHeights } from './elevation.js';
import { analyzePointGroups } from './trail.js';

const REACH_M = 400; // at least this much of the trail on each side of the dragged point is searched again
const JOIN_NEAR_M = 30; // the new stretch starts and ends where the trail is this near to a mapped path
const JOIN_MAX_M = 150; // farther from every path than this, that part of the trail cannot be changed
const JOIN_STEPS = 8; // places tried along the trail, REACH_M / 2 apart
const SAME_WAY_M = 15; // the new stretch runs over the trail itself when it is this near

// A loaded trail as a route of the planner screen, which works out the time itself. analysis: see analyzePointGroups
export function trackRoute(analysis, vias = []) {
  const { points, slopes, stats } = analysis;
  const known = stats.elevationRange > 0;
  return {
    loaded: true, points, slopes, km: stats.totalDistance, up: known ? stats.totalAscent : null, down: known ? stats.totalDescent : null,
    vias,
  };
}

// The same route walked the other way round, with everything the planner screen knows of it. pace: for its time;
// limits: { hours, up } it was looked for with
export function turnRoute(r, pace, limits = {}) {
  const { points } = r;
  const total = points[points.length - 1].distance;
  const last = points[points.length - 1].segment;
  const back = points.map((p) => ({ ...p, time: null, distance: total - p.distance, ...(last !== undefined && { segment: last - p.segment }) })).reverse();
  const slopes = r.slopes && r.slopes.map((v) => (v === null ? null : -v)).reverse();
  const [up, down] = [r.down, r.up];
  const m = total * 1000;
  const turned = {
    ...r, points: back, up, down, turned: !r.turned,
    ...(slopes && { slopes }),
    vias: r.vias.map((v) => ({ ...v, m: m - v.m, lo: m - v.hi, hi: m - v.lo })).reverse(),
  };
  if (r.loaded) return turned;
  const hours = hikeHours(back, r.km, up ?? 0, pace);
  return {
    ...turned, hours, track: r.track.map(([id, from, to]) => [id, to, from]).reverse(),
    notes: r.notes.map((n) => ({ ...n, km: Math.max(0, total - n.km) })).reverse(),
    overUpM: limits.up && up !== null ? Math.max(0, up - limits.up) : 0, overTime: Boolean(limits.hours && hours > limits.hours * 1.0001),
  };
}

// The point of the trail at a distance (metres), between two of its points
export function trackPoint(points, m) {
  const km = m / 1000;
  let i = 1;
  while (i < points.length - 1 && points[i].distance < km) i++;
  const a = points[i - 1]; const b = points[i];
  const f = b.distance > a.distance ? Math.max(0, Math.min(1, (km - a.distance) / (b.distance - a.distance))) : 0;
  const mix = (k) => a[k] + f * (b[k] - a[k]);
  return { lat: mix('lat'), lon: mix('lon'), elevation: mix('elevation'), segment: f < 0.5 ? a.segment : b.segment, distance: km };
}

// Which stretch of the trail a change concerns: { old, others, total, hold, lo, hi, prev, next }, in metres along it
export function editStretch(points, vias, { at, index = null, to }) {
  const old = index === null ? null : vias[index];
  const others = vias.filter((v) => v !== old);
  const total = points[points.length - 1].distance * 1000;
  const hold = old ? old.m : Math.max(0, Math.min(total, at));
  const place = trackPoint(points, hold);
  const reach = to ? Math.max(REACH_M, 1.2 * metres(place.lat, place.lon, ...to)) : 0;
  const prev = others.filter((v) => v.m <= hold).reduce((m, v) => Math.max(m, v.m), 0);
  const next = others.filter((v) => v.m > hold).reduce((m, v) => Math.min(m, v.m), total);
  return {
    old, others, total, hold, prev, next,
    lo: Math.max(prev, Math.min(hold - reach, old?.lo ?? hold)), hi: Math.min(next, Math.max(hold + reach, old?.hi ?? hold)),
  };
}

// Metres of `line` (from its start) that run over the trail itself, going away from the trail at `m`; dir -1: back along it, 1: on along it
function overTrail(line, points, m, dir, limit) {
  let same = 0;
  for (const p of line) {
    if (p.m > Math.abs(limit - m)) break;
    const near = trackPoint(points, m + dir * p.m);
    if (metres(near.lat, near.lon, p.lat, p.lon) > SAME_WAY_M + 0.1 * p.m) break;
    same = p.m;
  }
  return same > SAME_WAY_M ? same : 0;
}
const backwards = (line) => { const total = line[line.length - 1].m; return line.map((p) => ({ ...p, m: total - p.m })).reverse(); };

// Leads the trail through a point (`to`), or lets go of one. edit: { at } or { index }, and { to }, as in editRoute.
// heightsAt: async (places) => metres at each place, or null when unknown.
// Returns { analysis, vias } or null when there is no way.
export async function editTrack(g, points, vias, edit, costs, heightsAt) {
  const { to } = edit;
  const s = editStretch(points, vias, edit);
  // The ends of the stretch: where the trail is on, or nearly on, a mapped path
  const joint = (m, dir, limit) => {
    let best = null;
    for (let k = 0; k <= JOIN_STEPS; k++) {
      const x = dir < 0 ? Math.max(limit, m - (k * REACH_M) / 2) : Math.min(limit, m + (k * REACH_M) / 2);
      const p = trackPoint(points, x);
      const found = snap(g, to ? [to, [p.lat, p.lon]] : [[p.lat, p.lon]]);
      const off = found?.places[to ? 1 : 0].m ?? Infinity;
      if (!best || off < best.off) best = { m: x, p, off };
      if (off <= JOIN_NEAR_M || x === limit) break;
    }
    return best;
  };
  const from = joint(s.lo, -1, s.prev);
  const until = joint(s.hi, 1, s.next);
  if (from.off > JOIN_MAX_M || until.off > JOIN_MAX_M) return null;
  const places = snap(g, [from, until].map(({ p }) => [p.lat, p.lon]).concat(to ? [to] : []))?.places;
  if (!places) return null;
  const walked = createWalked(g);
  const lineOf = (a, b) => {
    const way = route(g, a, b, costs, walked, 3);
    if (!way) return null;
    walked.add(way);
    return way.length ? routeLine(g, way) : [];
  };
  const [a, b, via] = places;
  let one = lineOf(a, via ?? b);
  let two = one && via ? lineOf(via, b) : [];
  if (!one || !two) return null;
  // Where the new stretch first goes back over the trail, both are shortened
  let lo = from.m; let hi = until.m;
  if (one.length) {
    const cut = overTrail(one, points, lo, -1, s.prev);
    one = one.filter((p) => p.m >= cut); lo -= cut;
  }
  const last = via ? two : one;
  if (last.length) {
    const total = last[last.length - 1].m;
    const cut = overTrail(backwards(last), points, hi, 1, s.next);
    const kept = last.filter((p) => p.m <= total - cut);
    hi += cut;
    if (via) two = kept; else one = kept;
  }
  const start = trackPoint(points, lo); const end = trackPoint(points, hi);
  const fresh = [...one, ...two];
  // Heights of the new stretch, moved up or down so that they fit the trail at both ends
  const line = [];
  for (const p of [start, ...fresh, end]) {
    const before = line[line.length - 1];
    const m = before ? before.m + metres(before.lat, before.lon, p.lat, p.lon) : 0;
    if (!before || m > before.m + 0.05) line.push({ lat: p.lat, lon: p.lon, m });
  }
  const length = line[line.length - 1].m;
  const flat = points.every((p) => p.elevation === points[0].elevation);
  let heightOf = (m) => start.elevation + (length > 0 ? m / length : 0) * (end.elevation - start.elevation);
  if (!flat && length > 0) {
    const samples = samplePlaces(line);
    const h = await heightsAt(samples);
    if (h && !h.includes(null)) {
      const known = smoothHeights(h);
      const off0 = start.elevation - known[0]; const off1 = end.elevation - known[known.length - 1];
      heightOf = (m) => {
        const x = (m / length) * (known.length - 1);
        const i = Math.min(known.length - 2, Math.floor(x));
        return known[i] + (x - i) * (known[i + 1] - known[i]) + off0 + (m / length) * (off1 - off0);
      };
    }
  }
  // Pieces of the trail apart from each other (segments) that the new stretch joins become one
  const groups = new Map();
  const put = (segment, p, time = null) => { if (!groups.has(segment)) groups.set(segment, []); groups.get(segment).push({ lat: p.lat, lon: p.lon, elevation: p.elevation, time }); };
  points.filter((p) => p.distance * 1000 < lo - 0.05).forEach((p) => put(p.segment, p));
  line.forEach((p) => put(start.segment, { ...p, elevation: Math.round(heightOf(p.m) * 10) / 10 }));
  points.filter((p) => p.distance * 1000 > hi + 0.05).forEach((p) => put(p.segment === end.segment ? start.segment : p.segment, p));
  const analysis = analyzePointGroups([...groups.values()]);
  if (!analysis || analysis.points.length < 2) return null;
  const shift = analysis.stats.totalDistance * 1000 - s.total;
  const m = via ? lo + metres(start.lat, start.lon, one[0]?.lat ?? start.lat, one[0]?.lon ?? start.lon) + (one.length ? one[one.length - 1].m - one[0].m : 0) : null;
  const moved = (v) => ({ ...v, m: v.m + shift, lo: Math.max(v.lo + shift, 0), hi: v.hi + shift });
  return {
    analysis,
    vias: [...s.others.filter((v) => v.m <= s.hold), ...(via ? [{ m, lo, hi: lo + length }] : []), ...s.others.filter((v) => v.m > s.hold).map(moved)],
  };
}
