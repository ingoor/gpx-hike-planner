// Changing the trail of a loaded file by hand (#107). Such a trail need not run on mapped paths, so it is kept as it
// is, point by point; only the stretch around the dragged point is searched on the network and put in its place.

import { createWalked, drawSpots, drawStretch, drawnAt, marksOf, metres, nearestOnLine, route, routeLine, snap, viaEnd, viaMover, viaStart, viasAround } from './router.js';
import { hikeHours, samplePlaces, smoothHeights } from './elevation.js';
import { analyzePointGroups } from './trail.js';
import { turnParts as turnWays } from './surface.js';

const REACH_M = 400; // at least this much of the trail on each side of the dragged point is searched again
const JOIN_NEAR_M = 30; // the new stretch starts and ends where the trail is this near to a mapped path
const JOIN_MAX_M = 150; // farther from every path than this, that part of the trail cannot be changed
const JOIN_STEPS = 8; // places tried along the trail, REACH_M / 2 apart
const SAME_WAY_M = 15; // the new stretch runs over the trail itself when it is this near

// A loaded trail as a route of the planner screen, which works out the time itself. analysis: see analyzePointGroups
// marks: the parts changed by hand, see marksOf in router.js
export function trackRoute(analysis, vias = [], marks = null) {
  const { points, slopes, stats } = analysis;
  const known = stats.elevationRange > 0;
  return {
    loaded: true, points, slopes, km: stats.totalDistance, up: known ? stats.totalAscent : null, down: known ? stats.totalDescent : null,
    vias, marks,
  };
}

const turnParts = (parts, m) => parts.map(([a, b]) => [m - b, m - a]).reverse();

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
    ...(r.ways && { ways: turnWays(r.ways) }),
    vias: r.vias.map((v) => ({ ...v, m: m - v.m, lo: m - v.hi, hi: m - v.lo })).reverse(),
    ...(r.towns && { towns: r.towns.map((x) => ({ ...x, lo: m - x.hi, hi: m - x.lo })).reverse() }),
    ...(r.marks && { marks: { road: turnParts(r.marks.road, m), drawn: turnParts(r.marks.drawn, m) } }),
  };
  if (r.loaded) return turned;
  const hours = hikeHours(back, r.km, up ?? 0, pace, undefined, turned.ways);
  return {
    ...turned, hours, track: r.track.map(([id, from, to, ...hand]) => [id, to, from, ...hand]).reverse(),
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
  const old = index === null ? drawnAt(vias, at) : vias[index];
  const others = vias.filter((v) => v !== old);
  const total = points[points.length - 1].distance * 1000;
  const hold = index !== null ? old.m : Math.max(0, Math.min(total, at));
  const place = trackPoint(points, hold);
  const reach = to ? Math.max(REACH_M, 1.2 * metres(place.lat, place.lon, ...to)) : 0;
  const prev = others.filter((v) => v.m <= hold).reduce((m, v) => Math.max(m, viaEnd(v)), 0);
  const next = others.filter((v) => v.m > hold).reduce((m, v) => Math.min(m, viaStart(v)), total);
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

// Where the trail is on, or nearly on, a mapped path, from m on in one direction: { m, p, off }, off > JOIN_MAX_M: nowhere near.
// to: a point that can be reached from there
function joint(g, points, m, dir, limit, to) {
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
}

// The way from place a to place b: { line, road (its parts on roads) } or null
function wayBetween(g, a, b, costs, walked) {
  const way = route(g, a, b, costs, walked, 3);
  if (!way) return null;
  walked.add(way);
  return { line: way.length ? routeLine(g, way) : [], road: marksOf(g, way.map((x) => ({ ...x, hand: 1 }))).road };
}
// Where the way goes back over the trail that ends at lo, or begins at hi, both are shortened: { line, road, m (instead of lo or hi) }
function trimStart({ line, road }, points, lo, limit) {
  if (!line.length) return { line, road, m: lo };
  const cut = overTrail(line, points, lo, -1, limit);
  return { line: line.filter((p) => p.m >= cut), road, m: lo - cut };
}
function trimEnd({ line, road }, points, hi, limit) {
  if (!line.length) return { line, road, m: hi };
  const total = line[line.length - 1].m;
  const cut = overTrail(backwards(line), points, hi, 1, limit);
  return { line: line.filter((p) => p.m <= total - cut), road, m: hi + cut };
}

// Puts new parts, [{ line: [{ lat, lon, m }], road, drawn }], in the place of lo to hi (metres) of the trail.
// Returns { analysis, marks, shift (metres longer), at (metres along the new trail where each part ends), end } or null
async function replaceStretch(points, marks, lo, hi, parts, heightsAt) {
  const start = trackPoint(points, lo); const end = trackPoint(points, hi);
  const line = [{ lat: start.lat, lon: start.lon, m: 0 }];
  const add = (p) => {
    const before = line[line.length - 1];
    const m = before.m + metres(before.lat, before.lon, p.lat, p.lon);
    if (m > before.m + 0.05) line.push({ lat: p.lat, lon: p.lon, m });
  };
  const ends = []; const road = []; const drawn = [];
  for (const part of parts) {
    const own = part.line;
    if (own.length) {
      add(own[0]);
      const from = lo + line[line.length - 1].m - own[0].m;
      const last = own[own.length - 1].m;
      road.push(...(part.road ?? []).map(([a, b]) => [Math.max(a, own[0].m) + from, Math.min(b, last) + from]).filter(([a, b]) => b > a));
      own.slice(1).forEach(add);
      if (part.drawn) drawn.push([ends.length ? ends[ends.length - 1] : lo, lo + line[line.length - 1].m]);
    }
    ends.push(lo + line[line.length - 1].m);
  }
  add(end);
  const length = line[line.length - 1].m;
  const flat = points.every((p) => p.elevation === points[0].elevation);
  let heightOf = (m) => start.elevation + (length > 0 ? m / length : 0) * (end.elevation - start.elevation);
  // Heights of the new stretch, moved up or down so that they fit the trail at both ends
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
  const shift = analysis.stats.totalDistance * 1000 - points[points.length - 1].distance * 1000;
  // Marks from before stay outside the new stretch
  const outside = (list = []) => [
    list.filter(([a]) => a < lo).map(([a, b]) => [a, Math.min(b, lo)]),
    list.filter(([, b]) => b > hi).map(([a, b]) => [Math.max(a, hi) + shift, b + shift]),
  ];
  const joined = (list) => list.reduce((out, [a, b]) => {
    const last = out[out.length - 1];
    if (last && a - last[1] < 1) last[1] = Math.max(last[1], b); else out.push([a, b]);
    return out;
  }, []);
  // Two drawn lines after each other stay two, but a road goes on
  const mix = (list, fresh) => { const [before, after] = outside(list); return [...before, ...fresh, ...after].filter(([a, b]) => b - a > 1); };
  return { analysis, shift, at: ends, end: lo + length, marks: { road: joined(mix(marks?.road, road)), drawn: mix(marks?.drawn, drawn) } };
}

// The stretch of the trail beside a drawn line, to know which part of the map is needed: { lo, hi, hold }
export function trackSpots(points, line) {
  const way = points.map((p) => ({ lat: p.lat, lon: p.lon, m: p.distance * 1000 }));
  const [a, b] = [line[0], line[line.length - 1]].map((p) => nearestOnLine(way, p).m);
  return { lo: Math.min(a, b) - REACH_M, hi: Math.max(a, b) + REACH_M, hold: (a + b) / 2 };
}

// Puts a line drawn by hand into the trail, as drawRoute does for a route. draw: { line: [[lat, lon]], ends }
export async function drawTrack(g, points, vias, marks, draw, costs, heightsAt) {
  const total = points[points.length - 1].distance * 1000;
  const way = points.map((p) => ({ lat: p.lat, lon: p.lon, m: p.distance * 1000 }));
  const spots = drawSpots(way, vias, draw.line, draw.ends);
  if (!spots) return { why: 'onDrawn' };
  let best = null;
  let why = 'noWay';
  for (const back of [false, true]) {
    const [s, t] = back ? [spots[1], spots[0]] : spots;
    const around = drawStretch(vias, s, t, total);
    if (!around) continue;
    let { lo, hi } = around;
    if (drawnAt(vias, lo) || drawnAt(vias, hi)) { why = 'onDrawn'; continue; }
    const walked = createWalked(g);
    let one = { line: [], road: [] }; let two = one;
    // An end that is not on the trail: along the paths from the trail, or back to it
    const join = (x, m, dir, limit) => {
      const near = joint(g, points, m, dir, limit, x.p);
      if (near.off > JOIN_MAX_M) return null;
      const places = snap(g, [[near.p.lat, near.p.lon], x.p])?.places;
      if (!places || places[1].m > draw.ends) { why = 'ends'; return null; }
      const found = dir < 0 ? wayBetween(g, ...places, costs, walked) : wayBetween(g, places[1], places[0], costs, walked);
      return found && (dir < 0 ? trimStart(found, points, near.m, limit) : trimEnd(found, points, near.m, limit));
    };
    if (!s.on) { one = join(s, lo, -1, around.prev); if (!one) continue; lo = one.m; }
    if (!t.on) { two = join(t, hi, 1, around.next); if (!two) continue; hi = two.m; }
    if (drawnAt(vias, lo) || drawnAt(vias, hi)) { why = 'onDrawn'; continue; }
    const first = one.line[one.line.length - 1] ?? trackPoint(points, lo);
    const last = two.line[0] ?? trackPoint(points, hi);
    const inner = back ? [...draw.line].reverse() : draw.line;
    const line = [];
    for (const [lat, lon] of [[first.lat, first.lon], ...inner, [last.lat, last.lon]]) {
      const p = line[line.length - 1];
      line.push({ lat, lon, m: p ? p.m + metres(p.lat, p.lon, lat, lon) : 0 });
    }
    const long = (x) => (x.length ? x[x.length - 1].m - x[0].m : 0);
    const length = lo + long(one.line) + long(two.line) + total - hi;
    if (!best || length < best.length) best = { length, lo, hi, parts: [one, { line, drawn: true }, two] };
  }
  if (!best) return { why };
  const { lo, hi, parts } = best;
  const done = await replaceStretch(points, marks, lo, hi, parts, heightsAt);
  if (!done) return { why: 'noWay' };
  const [from, until] = done.at;
  return { analysis: done.analysis, marks: done.marks, vias: viasAround(vias, lo, hi, { m: (from + until) / 2, lo: from, hi: until, drawn: true }, viaMover(done.shift)) };
}

// Leads the trail through a point (`to`), or lets go of one. edit: { at } or { index }, and { to }, as in editRoute.
// heightsAt: async (places) => metres at each place, or null when unknown.
// Returns { analysis, vias, marks } or null when there is no way.
export async function editTrack(g, points, vias, marks, edit, costs, heightsAt) {
  const { to } = edit;
  const s = editStretch(points, vias, edit);
  // The ends of the stretch: where the trail is on, or nearly on, a mapped path
  const from = joint(g, points, s.lo, -1, s.prev, to);
  const until = joint(g, points, s.hi, 1, s.next, to);
  if (from.off > JOIN_MAX_M || until.off > JOIN_MAX_M) return null;
  const places = snap(g, [from, until].map(({ p }) => [p.lat, p.lon]).concat(to ? [to] : []))?.places;
  if (!places) return null;
  const walked = createWalked(g);
  const [a, b, via] = places;
  let one = wayBetween(g, a, via ?? b, costs, walked);
  let two = one && via ? wayBetween(g, via, b, costs, walked) : { line: [], road: [] };
  if (!one || !two) return null;
  // Where the new stretch first goes back over the trail, both are shortened
  one = trimStart(one, points, from.m, s.prev);
  const lo = one.m;
  const last = trimEnd(via ? two : one, points, until.m, s.next);
  const hi = last.m;
  if (via) two = last; else one = last;
  // What was not asked for by hand is not marked
  const done = await replaceStretch(points, marks, lo, hi, via ? [one, two] : [{ ...one, road: [] }], heightsAt);
  if (!done) return null;
  const move = viaMover(done.shift);
  return {
    analysis: done.analysis, marks: done.marks,
    vias: [...s.others.filter((v) => v.m <= s.hold), ...(via ? [{ m: done.at[0], lo, hi: done.end }] : []), ...s.others.filter((v) => v.m > s.hold).map(move)],
  };
}
