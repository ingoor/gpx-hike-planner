// Best of both (Compare tab): where two routes meet, the branches between those places, and one new route
// made of the branches chosen. No React, so it can be tested on its own.
import { joinParts, sliceParts } from './surface.js';
import { analyzePointGroups } from './trail.js';
import { SAME_PATH_M, indexFrom } from './compare.js';

const SAMPLE_KM = 0.02;
const MIN_BRANCH_KM = 0.2; // shorter differences are not worth a choice (mostly GPS error)
const CLEARLY_APART_M = 60; // a branch gets at least this far from the other route, or
const CLEARLY_LONGER_KM = 0.3; // is at least this much longer
const JOIN_SEARCH_KM = 0.15; // the routes are joined where they come closest, this near to the fork
const M_PER_DEG = 111195;

// The place at a distance along the trail, between two points where needed
export function placeAt(points, km) {
  const i = Math.max(1, indexFrom(points.map((p) => p.distance), km));
  return between(points, i, km);
}
function between(points, i, km) {
  const [p, q] = [points[i - 1], points[i]];
  const span = q.distance - p.distance;
  const f = p.segment !== q.segment ? 1 : span > 0 ? Math.min(1, Math.max(0, (km - p.distance) / span)) : 0;
  const mix = (k) => p[k] + (q[k] - p[k]) * f;
  return { lat: mix('lat'), lon: mix('lon'), elevation: mix('elevation'), segment: f > 0 ? q.segment : p.segment };
}

// A place every SAMPLE_KM along the trail, the end included: [{ km, x, y (m) }]
function sampleTrail(points, cos) {
  const total = points[points.length - 1].distance;
  const n = Math.max(1, Math.ceil(total / SAMPLE_KM));
  const out = [];
  let i = 1;
  for (let k = 0; k <= n; k++) {
    const km = (total * k) / n;
    while (i < points.length - 1 && points[i].distance < km) i++;
    const { lat, lon } = between(points, i, km);
    out.push({ km, x: lon * M_PER_DEG * cos, y: lat * M_PER_DEG });
  }
  return out;
}

const apart = (p, q) => Math.hypot(p.x - q.x, p.y - q.y);

// near(p, maxM): indexes of the samples within maxM (at most `cell` metres) of a place, in trail order
function nearby(samples, cell) {
  const cells = new Map();
  const at = (v) => Math.floor(v / cell);
  samples.forEach((p, i) => {
    const key = `${at(p.x)},${at(p.y)}`;
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(i);
  });
  return (p, maxM) => {
    const out = [];
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) out.push(...(cells.get(`${at(p.x) + i},${at(p.y) + j}`) ?? []).filter((k) => apart(samples[k], p) <= maxM));
    }
    return out.sort((a, b) => a - b);
  };
}

// The longest list of pairs [i, j] of samples at the same place, with i and j both going up: the path that both
// routes walk in the same direction. (Longest increasing subsequence over all pairs close to each other.)
function commonPath(sa, near) {
  const tails = []; // tails[k]: the pair that ends the best list of k + 1 pairs so far
  sa.forEach((p, i) => {
    // From high to low j, so that one place of A is used only once
    near(p, SAME_PATH_M).reverse().forEach((j) => {
      let lo = 0;
      let hi = tails.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid].j < j) lo = mid + 1; else hi = mid; }
      tails[lo] = { i, j, prev: lo > 0 ? tails[lo - 1] : null };
    });
  });
  const pairs = [];
  for (let t = tails[tails.length - 1]; t; t = t.prev) pairs.push([t.i, t.j]);
  return pairs.reverse();
}

// Where the routes fork and meet again, in walking order.
// Returns { meets: is there any common place, branches: [{ kind: 'start' | 'middle' | 'end', a: [fromKm, toKm], b: [fromKm, toKm] }] }.
// Between the branches the routes run together.
export function findBranches(ptsA, ptsB) {
  const cos = Math.cos((ptsA[0].lat * Math.PI) / 180);
  const sa = sampleTrail(ptsA, cos);
  const sb = sampleTrail(ptsB, cos);
  const nearA = nearby(sa, CLEARLY_APART_M);
  const nearB = nearby(sb, CLEARLY_APART_M);
  const pairs = commonPath(sa, nearB);
  if (pairs.length === 0) return { meets: false, branches: [] };

  const real = ([i1, j1], [i2, j2]) => {
    const lengthA = sa[i2].km - sa[i1].km;
    const lengthB = sb[j2].km - sb[j1].km;
    if (Math.max(lengthA, lengthB) < MIN_BRANCH_KM) return false;
    if (Math.abs(lengthA - lengthB) >= CLEARLY_LONGER_KM) return true;
    const leaves = (samples, from, to, near) => samples.slice(from, to + 1).some((p) => near(p, CLEARLY_APART_M).length === 0);
    return leaves(sa, i1, i2, nearB) || leaves(sb, j1, j2, nearA);
  };
  // Stretches walked together: [first pair, last pair] as indexes in `pairs`
  const together = [[0, 0]];
  for (let k = 1; k < pairs.length; k++) {
    if (real(pairs[k - 1], pairs[k])) together.push([k, k]);
    else together[together.length - 1][1] = k;
  }
  // Each stretch is entered and left where the routes come closest near its ends, so a change of route is a small step
  const gap = (k) => apart(sa[pairs[k][0]], sb[pairs[k][1]]);
  const closest = (from, to) => { let best = from; for (let k = from; k <= to; k++) if (gap(k) < gap(best)) best = k; return best; };
  const km = (k) => sa[pairs[k][0]].km;
  const joins = together.map(([first, last]) => {
    if (km(last) - km(first) <= 2 * JOIN_SEARCH_KM) { const k = closest(first, last); return [k, k]; }
    let f = first;
    while (km(f + 1) - km(first) <= JOIN_SEARCH_KM) f++;
    let l = last;
    while (km(last) - km(l - 1) <= JOIN_SEARCH_KM) l--;
    return [closest(first, f), closest(l, last)];
  });
  const piece = (kind, p, q) => ({ kind, a: [sa[p[0]].km, sa[q[0]].km], b: [sb[p[1]].km, sb[q[1]].km] });
  const START = [0, 0];
  const END = [sa.length - 1, sb.length - 1];
  const branches = [];
  if (real(START, pairs[0])) branches.push(piece('start', START, pairs[joins[0][0]]));
  for (let s = 1; s < joins.length; s++) branches.push(piece('middle', pairs[joins[s - 1][1]], pairs[joins[s][0]]));
  if (real(pairs[pairs.length - 1], END)) branches.push(piece('end', pairs[joins[joins.length - 1][1]], END));
  return { meets: true, branches };
}

// km that the routes run together, along A
export const togetherKm = (ptsA, branches) => ptsA[ptsA.length - 1].distance - branches.reduce((t, x) => t + x.a[1] - x.a[0], 0);

// Whether the routes share clearly more path when B is walked the other way round
export function oppositeWays(ptsA, ptsB, branches, meets) {
  const total = ptsB[ptsB.length - 1].distance;
  const back = [...ptsB].reverse().map((p) => ({ ...p, distance: total - p.distance }));
  const other = findBranches(ptsA, back);
  return other.meets && togetherKm(ptsA, other.branches) > 1.5 * (meets ? togetherKm(ptsA, branches) : 0) + 0.5;
}

// The part of a trail between two distances, with its exact ends: [{ lat, lon, elevation, segment, km }]
export function cutTrail(points, [from, to]) {
  const inner = points.filter((p) => p.distance > from + 1e-6 && p.distance < to - 1e-6)
    .map(({ lat, lon, elevation, segment, distance }) => ({ lat, lon, elevation, segment, km: distance }));
  return [{ ...placeAt(points, from), km: from }, ...inner, { ...placeAt(points, to), km: to }];
}

// One route from the branches chosen. picks[i]: 'a' or 'b' for branch i. Where the routes run together it follows A.
// The two files can give the same place a different height; a branch of B is raised or lowered so that it joins
// A without a step, which would count as climbing.
// ways: { a, b } the kinds of way along both, see surface.js; the new route has them when both are known.
export function mixRoutes(ptsA, ptsB, branches, picks, ways = {}) {
  const parts = [];
  const walked = []; // the parts as [side, from km, to km]
  let km = 0; // along A
  branches.forEach((branch, i) => {
    if (branch.a[0] > km) { parts.push(cutTrail(ptsA, [km, branch.a[0]])); walked.push(['a', km, branch.a[0]]); }
    if (picks[i] === 'b') {
      const cut = cutTrail(ptsB, branch.b);
      const step = (end) => placeAt(ptsA, branch.a[end]).elevation - placeAt(ptsB, branch.b[end]).elevation;
      const after = step(1);
      const before = branch.kind === 'start' ? after : step(0);
      const rise = branch.kind === 'end' ? before : after;
      const length = branch.b[1] - branch.b[0] || 1;
      parts.push(cut.map((p) => ({ ...p, elevation: p.elevation + before + ((rise - before) * (p.km - branch.b[0])) / length })));
      walked.push(['b', ...branch.b]);
    } else if (branch.a[1] > branch.a[0]) { parts.push(cutTrail(ptsA, branch.a)); walked.push(['a', ...branch.a]); }
    km = branch.a[1];
  });
  const total = ptsA[ptsA.length - 1].distance;
  if (total > km) { parts.push(cutTrail(ptsA, [km, total])); walked.push(['a', km, total]); }

  // A gap inside one of the files stays a gap; the joins between the parts do not become gaps
  const groups = [[]];
  parts.forEach((part) => part.forEach((p, i) => {
    if (i > 0 && p.segment !== part[i - 1].segment) groups.push([]);
    const group = groups[groups.length - 1];
    const last = group[group.length - 1];
    if (last && last.lat === p.lat && last.lon === p.lon) return;
    group.push({ lat: p.lat, lon: p.lon, elevation: p.elevation, time: null });
  }));
  const out = analyzePointGroups(groups);
  if (out && ways.a && ways.b) {
    let m = 0;
    out.ways = joinParts(walked.flatMap(([side, from, to]) => {
      const start = m;
      m += (to - from) * 1000;
      return sliceParts(ways[side], from * 1000, to * 1000).map(([kind, end]) => [kind, start + end]);
    }));
  }
  return out;
}

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// The route as a plain GPX track
export function trackGpx(name, points) {
  const segments = [];
  points.forEach((p, i) => {
    if (i === 0 || p.segment !== points[i - 1].segment) segments.push([]);
    segments[segments.length - 1].push(`      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><ele>${p.elevation.toFixed(1)}</ele></trkpt>`);
  });
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="GPX Hike Planner" xmlns="http://www.topografix.com/GPX/1/1">',
    `  <metadata><name>${esc(name)}</name></metadata>`,
    `  <trk><name>${esc(name)}</name>`,
    ...segments.flatMap((s) => ['    <trkseg>', ...s, '    </trkseg>']),
    '  </trk>',
    '</gpx>',
  ].join('\n');
}
