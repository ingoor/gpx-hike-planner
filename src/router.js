// Route engine for planning a hike in the app (#107, #110): a walking network from OpenStreetMap data,
// routes from A to B, and loops. Runs in the planner's worker. No network access in here.
//
// Every way gets a class: T trail or dirt, U probably paved track, F pavement, R quiet road, B larger road,
// P private, X not for walking. Each class and option turns into a cost factor: 1 is wanted, more is avoided.
// Private ways, locked or private gates and mapped military areas are never used.

import { UNKNOWN, joinParts, kindOfWay } from './surface.js';
import { isPowerLine, isTownName, loudArea, loudness, townNameOf } from './wild.js';

const M_PER_DEG = 111195;
const RAD = Math.PI / 180;
const CROSSING_M = 30; // a road touched for no more than this is a crossing, not walking along it

// ---------- Collected map data ----------

export function createStore() {
  return { index: new Map(), lat: [], lon: [], nodeTags: new Map(), ways: new Map(), hiking: new Map(), relations: new Set(), military: new Map(), barred: new Map(), loud: new Map(), power: new Map(), places: new Map() };
}

const MILITARY = /^(danger_area|training_area|range|base|naval_base|airfield|barracks|ammunition|nuclear_explosion_site)$/;
const isMilitary = (t) => t?.landuse === 'military' || MILITARY.test(t?.military || '');

// Adds the elements of one Overpass answer; what is there already is kept
export function addElements(store, elements) {
  for (const el of elements) {
    if (el.type !== 'node') continue;
    if (isTownName(el.tags)) { store.places.set(`node/${el.id}`, { lat: el.lat, lon: el.lon, ...townNameOf(el.tags) }); continue; }
    let i = store.index.get(el.id);
    if (i === undefined) {
      i = store.lat.length;
      store.index.set(el.id, i);
      store.lat.push(el.lat);
      store.lon.push(el.lon);
    }
    if (el.tags) store.nodeTags.set(i, el.tags);
  }
  for (const el of elements) {
    const tags = el.tags || {};
    if (el.type === 'relation' && /^(hiking|foot)$/.test(tags.route || '')) {
      if (store.relations.has(el.id)) continue;
      store.relations.add(el.id);
      const name = tags['name:en'] || tags.name || tags.ref || 'Marked trail';
      for (const m of el.members || []) {
        if (m.type !== 'way') continue;
        if (store.hiking.has(m.ref)) store.hiking.get(m.ref).push(name); else store.hiking.set(m.ref, [name]);
      }
    } else if (el.type === 'way' && isPowerLine(tags) && el.geometry) {
      store.power.set(el.id, el.geometry.filter(Boolean));
    } else if ((isMilitary(tags) || loudArea(tags)) && !tags.highway && el.type !== 'node') {
      const key = `${el.type}/${el.id}`;
      const lines = el.type === 'way' ? [el.geometry] : (el.members || []).map((m) => m.geometry);
      const segs = [];
      const box = [90, 180, -90, -180];
      for (const line of lines) {
        const pts = (line || []).filter(Boolean);
        for (let k = 0; k < pts.length; k++) {
          const p = pts[k];
          box[0] = Math.min(box[0], p.lat); box[1] = Math.min(box[1], p.lon);
          box[2] = Math.max(box[2], p.lat); box[3] = Math.max(box[3], p.lon);
          if (k > 0) segs.push(pts[k - 1].lat, pts[k - 1].lon, p.lat, p.lon);
        }
      }
      if (segs.length && isMilitary(tags)) store.military.set(key, { segs, box });
      if (segs.length && loudArea(tags)) store.loud.set(key, { segs, kind: loudArea(tags) });
      if (segs.length && loudArea(tags) && isTownName(tags)) store.places.set(key, { lat: (box[0] + box[2]) / 2, lon: (box[1] + box[3]) / 2, ...townNameOf(tags) });
    } else if (el.type === 'way' && tags.highway && el.geometry) {
      // Motorways, and ways where walking is forbidden: only to tell why the route cannot go there
      store.barred.set(el.id, { tags, line: el.geometry.filter(Boolean) });
    } else if (el.type === 'way' && tags.highway && el.nodes && !store.ways.has(el.id)) {
      const nodes = el.nodes.map((id) => store.index.get(id));
      if (nodes.length > 1 && !nodes.includes(undefined)) store.ways.set(el.id, { id: el.id, nodes: Int32Array.from(nodes), tags });
    }
  }
}

// Even-odd rule over all the outline's lines, so outlines cut into several ways and holes work too
function insideArea({ segs, box }, lat, lon) {
  if (lat < box[0] || lat > box[2] || lon < box[1] || lon > box[3]) return false;
  let inside = false;
  for (let k = 0; k < segs.length; k += 4) {
    const aLat = segs[k]; const bLat = segs[k + 2];
    if ((aLat > lat) !== (bLat > lat) && lon < ((segs[k + 3] - segs[k + 1]) * (lat - aLat)) / (bLat - aLat) + segs[k + 1]) inside = !inside;
  }
  return inside;
}
export const inMilitaryArea = (store, lat, lon) => [...store.military.values()].some((a) => insideArea(a, lat, lon));

// ---------- Network ----------

const FOOT_OK = /^(yes|designated|permissive)$/;
const PAVED = /^(asphalt|paved|concrete.*|paving_stones.*|sett|cobblestone.*|bricks|metal)$/;
const SOFT = /^(unpaved|dirt|ground|gravel|fine_gravel|compacted|earth|rock|stone|sand|grass|pebblestone|mud|soil|woodchips)/;

export function wayClass(tags, marked) {
  const h = tags.highway;
  const s = tags.surface || '';
  if (tags.foot === 'no' || tags.access === 'military' || /^(motorway|motorway_link|construction|proposed|raceway|abandoned|razed|platform|elevator|corridor|via_ferrata)$/.test(h)) return 'X';
  if (/^(private|no)$/.test(tags.access || '') && !FOOT_OK.test(tags.foot || '')) return 'P';
  if (tags.foot === 'private') return 'P';
  if (/^(trunk|primary|secondary|tertiary)/.test(h)) return 'B';
  if (PAVED.test(s)) return 'R';
  if (/^(path|track|bridleway)$/.test(h)) return h === 'track' && tags.tracktype === 'grade1' && !SOFT.test(s) ? 'U' : 'T';
  if (SOFT.test(s)) return 'T';
  if (/^(footway|steps|pedestrian|cycleway)$/.test(h)) return marked ? 'T' : 'F';
  return 'R';
}

const closedNode = (t) => t.foot === 'no' || t.foot === 'private'
  || ((/^(no|private|military)$/.test(t.access || '') || t.locked === 'yes') && !FOOT_OK.test(t.foot || ''));

// Junctions become vertices; the pieces of way between them become edges
export function buildGraph(store) {
  const nNodes = store.lat.length;
  const lat = Float64Array.from(store.lat);
  const lon = Float64Array.from(store.lon);
  const ways = [];
  const use = new Uint8Array(nNodes);
  const touch = (i) => { if (use[i] < 2) use[i]++; };
  for (const w of store.ways.values()) {
    const c = wayClass(w.tags, store.hiking.has(w.id));
    if (c === 'X') continue;
    ways.push({ ...w, c, trails: store.hiking.get(w.id) || null });
    w.nodes.forEach(touch);
    use[w.nodes[0]] = 2;
    use[w.nodes[w.nodes.length - 1]] = 2;
  }
  const closed = new Uint8Array(nNodes);
  for (const [i, t] of store.nodeTags) if (closedNode(t)) closed[i] = 1;
  const areas = [...store.military.values()];
  let military = 0;
  let walked = 0;
  for (let i = 0; i < nNodes; i++) {
    if (!use[i]) continue;
    walked++;
    if (areas.some((a) => insideArea(a, lat[i], lon[i]))) { closed[i] = 1; military++; }
  }

  const cosLat = Math.cos((nNodes ? lat.reduce((s, v) => s + v, 0) / nNodes : 0) * RAD);
  const vOf = new Int32Array(nNodes).fill(-1);
  const vNode = [];
  const vertex = (i) => { if (vOf[i] < 0) { vOf[i] = vNode.length; vNode.push(i); } return vOf[i]; };
  const v1 = []; const v2 = []; const eWay = []; const eA = []; const eB = []; const eLen = []; const eShut = [];
  const bigNodes = new Map(); // node on a larger road -> its name
  ways.forEach((w, wi) => {
    const n = w.nodes;
    const cum = new Float32Array(n.length); // metres along the way
    let a = 0;
    let shut = closed[n[0]];
    for (let k = 1; k < n.length; k++) {
      cum[k] = cum[k - 1] + metres(lat[n[k - 1]], lon[n[k - 1]], lat[n[k]], lon[n[k]]);
      if (closed[n[k]]) shut = 1;
      if (use[n[k]] < 2) continue;
      v1.push(vertex(n[a])); v2.push(vertex(n[k])); eWay.push(wi); eA.push(a); eB.push(k); eLen.push(cum[k] - cum[a]);
      eShut.push(w.c === 'P' || shut ? 1 : 0);
      a = k;
      shut = closed[n[k]];
    }
    w.cum = cum;
    if (w.c === 'B') {
      const name = [w.tags.ref, w.tags['name:en'] || w.tags.name].filter(Boolean).join(' ') || w.tags.highway;
      n.forEach((i) => bigNodes.set(i, name));
    }
  });
  const nV = vNode.length;
  const nE = v1.length;
  // Edges at each vertex: adj[first[v] .. first[v + 1]] = edge * 2 + (1 when leaving from its far end)
  const first = new Int32Array(nV + 1);
  for (let e = 0; e < nE; e++) { first[v1[e] + 1]++; first[v2[e] + 1]++; }
  for (let v = 0; v < nV; v++) first[v + 1] += first[v];
  const at = first.slice();
  const adj = new Int32Array(nE * 2);
  for (let e = 0; e < nE; e++) { adj[at[v1[e]]++] = e * 2; adj[at[v2[e]]++] = e * 2 + 1; }
  // Connected parts of the open network, with their length: a stray path cannot be a start
  const part = new Int32Array(nV).fill(-1);
  const partLen = [];
  const stack = [];
  for (let v = 0; v < nV; v++) {
    if (part[v] >= 0) continue;
    const id = partLen.length;
    let sum = 0;
    part[v] = id;
    stack.push(v);
    while (stack.length) {
      const u = stack.pop();
      for (let k = first[u]; k < first[u + 1]; k++) {
        const e = adj[k] >> 1;
        if (eShut[e]) continue;
        sum += eLen[e] / 2;
        const t = adj[k] & 1 ? v1[e] : v2[e];
        if (part[t] < 0) { part[t] = id; stack.push(t); }
      }
    }
    partLen.push(sum);
  }
  return {
    loudAt: loudness(store), // what is loud at a place, see wild.js
    militaryShare: walked ? military / walked : 0, wayIndex: new Map(ways.map((w, i) => [w.id, i])),
    store, ways, lat, lon, cosLat, closed, bigNodes, nV, nE, vNode: Int32Array.from(vNode), first, adj, part, partLen,
    v1: Int32Array.from(v1), v2: Int32Array.from(v2), eWay: Int32Array.from(eWay), eA: Int32Array.from(eA), eB: Int32Array.from(eB),
    eLen: Float32Array.from(eLen), eShut: Uint8Array.from(eShut),
    dist: new Float64Array(nV + 1), prev: new Int32Array(nV + 1), seen: new Uint32Array(nV + 1), done: new Uint32Array(nV + 1), round: 0,
  };
}

export function metres(aLat, aLon, bLat, bLon) {
  return Math.hypot((bLon - aLon) * Math.cos(((aLat + bLat) / 2) * RAD), bLat - aLat) * M_PER_DEG;
}

// ---------- Costs ----------

// The kinds of path a person can ask for, any number of them. With none, every unpaved path is as good as another;
// otherwise paths of no chosen kind are used only if needed.
const KINDS = {
  track: (w) => w.tags.highway === 'track',
  path: (w) => w.tags.highway !== 'track',
  marked: (w) => Boolean(w.trails),
};
const NOT_CHOSEN = 5;
export const isWanted = (w, kinds) => w.c === 'T' && (!kinds.length || kinds.some((k) => KINDS[k](w)));

// Footpaths: everything unpaved that is not a track for vehicles
export const isFootpath = (w) => w.c === 'T' && w.tags.highway !== 'track';
const FOOTPATH = 0.45; // with footpaths preferred: how much a footpath costs of a dirt track

// Difficulty on the hiking scale of OpenStreetMap (sac_scale): 1 (T1) to 6 (T6), 0 = not rated
const SAC = ['hiking', 'mountain_hiking', 'demanding_mountain_hiking', 'alpine_hiking', 'demanding_alpine_hiking', 'difficult_alpine_hiking'];
export const sacOf = (w) => (w.tags.sac_scale === 'strolling' ? 1 : SAC.indexOf(w.tags.sac_scale) + 1);
// The most difficult grade allowed. Harder ways, and hardly visible ones, are used only if there is nothing else.
// Ways without a grade count as easy.
export const DIFFICULTIES = { any: 0, demanding: 3, noDifficult: 2, easy: 1 };
const TOO_HARD = 20;

export const isTooHard = (w, hardest) => hardest > 0
  && (sacOf(w) > hardest || /bad|horrible|no/.test(w.tags.trail_visibility || '') || (hardest === 1 && w.tags.highway === 'steps'));

function factor(w, o) {
  let f;
  if (w.c === 'T') f = (isWanted(w, o.kinds) ? 1 : NOT_CHOSEN) * (!w.trails ? 1 : o.kinds.includes('marked') ? 0.8 : 0.9) * (o.footpaths && isFootpath(w) ? FOOTPATH : 1);
  else if (w.c === 'U') f = Math.min(o.road, 3);
  else if (w.c === 'B') f = o.big;
  else f = o.road;
  if (isTooHard(w, o.hardest)) f *= TOO_HARD;
  return f;
}

// Cost of each whole edge, and the smallest factor (for the search's distance estimate)
export function edgeCosts(g, o) {
  const perWay = g.ways.map((w) => factor(w, o));
  const cost = new Float32Array(g.nE);
  for (let e = 0; e < g.nE; e++) cost[e] = g.eLen[e] * perWay[g.eWay[e]];
  return { cost, min: perWay.reduce((m, v) => Math.min(m, v), Infinity) };
}

// ---------- Places on the network ----------
// A place is { e, p }: edge e at position p, counted in the way's nodes (2.5 = halfway between node 2 and 3).

const along = (g, e, p) => {
  const { cum } = g.ways[g.eWay[e]];
  const k = Math.floor(p);
  return k >= cum.length - 1 ? cum[cum.length - 1] : cum[k] + (p - k) * (cum[k + 1] - cum[k]);
};

export function pointAt(g, e, p) {
  const n = g.ways[g.eWay[e]].nodes;
  const k = Math.floor(p);
  const f = p - k;
  if (f < 1e-9 || k >= n.length - 1) { const i = n[Math.min(k, n.length - 1)]; return [g.lat[i], g.lon[i]]; }
  return [g.lat[n[k]] + f * (g.lat[n[k + 1]] - g.lat[n[k]]), g.lon[n[k]] + f * (g.lon[n[k + 1]] - g.lon[n[k]])];
}

// Calls found(part, place) with the nearest place on every way: { e, p, m (metres away) }
function nearestOnEach(g, lat, lon, only, found) {
  for (let e = 0; e < g.nE; e++) {
    if ((g.eShut[e] && g.ways[g.eWay[e]].c === 'P') || (only && !only(e))) continue;
    const n = g.ways[g.eWay[e]].nodes;
    let hit = null;
    for (let k = g.eA[e]; k < g.eB[e]; k++) {
      const i = n[k]; const j = n[k + 1];
      if (g.closed[i] || g.closed[j]) continue;
      const ax = (g.lon[i] - lon) * g.cosLat; const ay = g.lat[i] - lat;
      const dx = (g.lon[j] - g.lon[i]) * g.cosLat; const dy = g.lat[j] - g.lat[i];
      const l2 = dx * dx + dy * dy;
      const f = l2 > 0 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
      const d = Math.hypot(ax + f * dx, ay + f * dy);
      if (!hit || d < hit.d) hit = { e, p: k + f, d };
    }
    if (!hit) continue;
    // An edge cut by a closed gate belongs to the part on this side of the gate
    let id = g.part[g.v1[e]];
    if (g.eShut[e]) {
      if (openBetween(g, e, hit.p, g.eA[e])) id = g.part[g.v1[e]];
      else if (openBetween(g, e, hit.p, g.eB[e])) id = g.part[g.v2[e]];
      else continue;
    }
    found(id, { e, p: hit.p, m: hit.d * M_PER_DEG });
  }
}
// The nearest place on every connected part: Map part -> place
function nearestByPart(g, lat, lon, only = null) {
  const best = new Map();
  nearestOnEach(g, lat, lon, only, (id, place) => { if (!(best.get(id)?.m <= place.m)) best.set(id, place); });
  return best;
}
// The nearest places on several ways of one part, the nearest first: a point set beside a street may be meant for the
// path next to it. Only places up to `more` metres farther away than the nearest one.
export function placesNear(g, [lat, lon], part, more, count) {
  const list = [];
  nearestOnEach(g, lat, lon, null, (id, place) => { if (id === part) list.push(place); });
  list.sort((a, b) => a.m - b.m);
  const out = [];
  for (const x of list) {
    if (out.length === count || x.m > list[0].m + more) break;
    const at = pointAt(g, x.e, x.p);
    if (out.every((y) => metres(...at, ...y.at) > 1)) out.push({ ...x, at });
  }
  return out;
}

// Places for all the given points on one connected part of the network, moved as little as possible.
// minLen: the part needs at least this many metres of ways, if there is such a part nearby.
export function snap(g, points, minLen = 0) {
  const near = points.map(([lat, lon]) => nearestByPart(g, lat, lon));
  let best = null;
  for (const [id] of near[0] ?? []) {
    if (near.some((m) => !m.has(id))) continue;
    const places = near.map((m) => m.get(id));
    const score = places.reduce((s, x) => s + x.m, 0) + (g.partLen[id] < minLen ? 5000 : 0);
    if (!best || score < best.score) best = { places, score, part: id };
  }
  return best;
}

// The place nearest to a point on the part of the network that place `like` is on, or null
export function snapNear(g, [lat, lon], like) {
  const e = like.e;
  const part = openBetween(g, e, like.p, g.eA[e]) ? g.part[g.v1[e]] : g.part[g.v2[e]];
  return nearestByPart(g, lat, lon).get(part) ?? null;
}

// The place at a vertex
export function vertexPlace(g, v) {
  for (let k = g.first[v]; k < g.first[v + 1]; k++) {
    const e = g.adj[k] >> 1;
    if (!g.eShut[e]) return { e, p: g.adj[k] & 1 ? g.eB[e] : g.eA[e], m: 0 };
  }
  return null;
}

// No closed gate or area strictly between position `from` and position `to` (inclusive)
function openBetween(g, e, from, to) {
  if (!g.eShut[e]) return true;
  const w = g.ways[g.eWay[e]];
  if (w.c === 'P') return false;
  const lo = Math.ceil(Math.min(from, to));
  const hi = Math.floor(Math.max(from, to));
  for (let k = lo; k <= hi; k++) if (g.closed[w.nodes[k]]) return false;
  return true;
}

// Good starts within `radius` metres of a point (#109): where a trail meets a road, best near a car park and on a
// marked trail, and spread out. parking: [[lat, lon]]. Only on parts of the network with at least minLen metres of ways;
// onLoops: counting only ways that belong to loops.
export function trailheads(g, [lat, lon], radius, parking, minLen, onLoops, n = 8) {
  const list = [];
  const loops = onLoops ? loopParts(g) : null;
  for (let v = 0; v < g.nV; v++) {
    const i = g.vNode[v];
    if (g.closed[i] || (loops ? loops.length[loops.core[v]] : g.partLen[g.part[v]]) < minLen || metres(g.lat[i], g.lon[i], lat, lon) > radius) continue;
    let trail = false; let road = false; let marked = false;
    for (let k = g.first[v]; k < g.first[v + 1]; k++) {
      const e = g.adj[k] >> 1;
      if (g.eShut[e]) continue;
      const w = g.ways[g.eWay[e]];
      if (w.c === 'T') trail = true; else road = true;
      if (w.trails) marked = true;
    }
    if (!trail || !road) continue;
    const park = parking.reduce((m, p) => Math.min(m, metres(g.lat[i], g.lon[i], ...p)), Infinity);
    list.push({ v, lat: g.lat[i], lon: g.lon[i], part: g.part[v], parkingM: park <= 500 ? park : null, score: Math.min(park, 400) / 400 + (marked ? 0 : 0.5) });
  }
  list.sort((a, b) => a.score - b.score);
  const out = [];
  for (const gap of [radius / 2, radius / 4]) {
    for (const x of list) if (out.length < n && out.every((y) => metres(x.lat, x.lon, y.lat, y.lon) > gap)) out.push(x);
  }
  return out.map((x) => ({ ...x, place: vertexPlace(g, x.v) }));
}

// ---------- Search ----------

// Smallest key first
function createHeap() {
  const heapK = []; const heapV = [];
  const push = (k, v) => {
    let i = heapK.length;
    heapK.push(k); heapV.push(v);
    while (i) {
      const q = (i - 1) >> 1;
      if (heapK[q] <= k) break;
      heapK[i] = heapK[q]; heapV[i] = heapV[q]; i = q;
    }
    heapK[i] = k; heapV[i] = v;
  };
  const pop = () => {
    const v = heapV[0]; // undefined when empty
    const k = heapK.pop(); const x = heapV.pop();
    const n = heapK.length;
    if (n) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && heapK[c + 1] < heapK[c]) c++;
        if (heapK[c] >= k) break;
        heapK[i] = heapK[c]; heapV[i] = heapV[c]; i = c;
      }
      heapK[i] = k; heapV[i] = x;
    }
    return v;
  };
  return { push, pop };
}

// Ways a route has already, so that the next part of it can keep off them. Of an edge walked only in part
// (at the start or a waypoint) just that part counts, so going on along the same way is not going back.
export function createWalked(g) {
  const edges = new Uint8Array(g.eLen.length);
  const parts = new Map(); // edge -> [[from, to]] when only parts of it are walked
  return {
    edges,
    parts,
    has: ({ e, p }) => Boolean(edges[e]) && (!parts.has(e) || parts.get(e).some(([a, b]) => p >= a - 1e-9 && p <= b + 1e-9)),
    add(pieces) {
      for (const x of pieces) {
        const lo = Math.min(x.from, x.to); const hi = Math.max(x.from, x.to);
        if (lo <= g.eA[x.e] && hi >= g.eB[x.e]) parts.delete(x.e);
        else if (!edges[x.e]) parts.set(x.e, [[lo, hi]]);
        else parts.get(x.e)?.push([lo, hi]);
        edges[x.e] = 1;
      }
    },
  };
}

// Cheapest way from place s to place t (A*). walked: ways to keep off if possible (they cost usedFactor times more).
// Returns pieces [{ e, from, to }] in walking order, or null.
export function route(g, s, t, { cost, min }, walked = null, usedFactor = 5) {
  const used = walked?.edges;
  const { dist, prev, seen, done, first, adj, v1, v2, eShut, lat, lon, vNode, cosLat } = g;
  const round = ++g.round;
  const END = g.nV;
  const [tLat, tLon] = pointAt(g, t.e, t.p);
  const scale = M_PER_DEG * min * 0.98;
  const h = (v) => (v === END ? 0 : Math.hypot((lon[vNode[v]] - tLon) * cosLat, lat[vNode[v]] - tLat) * scale);
  const part = (e, from, to) => {
    const whole = g.eLen[e];
    const c = whole > 0 ? (Math.abs(along(g, e, from) - along(g, e, to)) / whole) * cost[e] : 0;
    if (!used?.[e]) return c;
    const cut = walked.parts.get(e);
    const lo = Math.min(from, to); const hi = Math.max(from, to);
    return cut && !cut.some(([a, b]) => a < hi - 1e-9 && b > lo + 1e-9) ? c : c * usedFactor;
  };

  const heap = createHeap();
  const reach = (v, d, from) => {
    if (seen[v] === round && dist[v] <= d) return;
    seen[v] = round; dist[v] = d; prev[v] = from;
    heap.push(d + h(v), v);
  };
  // prev: edge * 2 + direction, or one of these
  const DIRECT = -1; const START = -2; const VIA1 = -3; const VIA2 = -4;
  if (openBetween(g, s.e, s.p, g.eA[s.e])) reach(v1[s.e], part(s.e, s.p, g.eA[s.e]), START);
  let startEnd2 = false;
  if (openBetween(g, s.e, s.p, g.eB[s.e])) {
    const v = v2[s.e]; const d = part(s.e, s.p, g.eB[s.e]);
    if (seen[v] !== round || d < dist[v]) { if (v === v1[s.e]) startEnd2 = true; reach(v, d, START); }
  }
  if (s.e === t.e && openBetween(g, s.e, s.p, t.p)) reach(END, part(s.e, s.p, t.p), DIRECT);
  const tOpen1 = openBetween(g, t.e, t.p, g.eA[t.e]);
  const tOpen2 = openBetween(g, t.e, t.p, g.eB[t.e]);
  for (let u = heap.pop(); u !== undefined; u = heap.pop()) {
    if (u === END) break;
    if (done[u] === round) continue;
    done[u] = round;
    const d = dist[u];
    if (tOpen1 && u === v1[t.e]) reach(END, d + part(t.e, g.eA[t.e], t.p), VIA1);
    if (tOpen2 && u === v2[t.e]) reach(END, d + part(t.e, g.eB[t.e], t.p), VIA2);
    for (let k = first[u]; k < first[u + 1]; k++) {
      const a = adj[k];
      const e = a >> 1;
      if (eShut[e]) continue;
      reach(a & 1 ? v1[e] : v2[e], d + cost[e] * (used?.[e] ? usedFactor : 1), a);
    }
  }
  if (seen[END] !== round) return null;
  if (prev[END] === DIRECT) return [{ e: s.e, from: s.p, to: t.p }];
  const out = [{ e: t.e, from: prev[END] === VIA1 ? g.eA[t.e] : g.eB[t.e], to: t.p }];
  let v = prev[END] === VIA1 ? v1[t.e] : v2[t.e];
  while (prev[v] !== START) {
    const e = prev[v] >> 1;
    const back = prev[v] & 1;
    out.push({ e, from: back ? g.eB[e] : g.eA[e], to: back ? g.eA[e] : g.eB[e] });
    v = back ? v2[e] : v1[e];
  }
  out.push({ e: s.e, from: s.p, to: v === v1[s.e] && !startEnd2 ? g.eA[s.e] : g.eB[s.e] });
  return out.reverse().filter((x) => x.from !== x.to);
}

// Parts of the network where every way belongs to some loop: what is left without the dead ends and the ways that are
// the only link between two parts. Returns { core (part of each vertex), length (metres of ways in each part) }.
export function loopParts(g) {
  if (g.loopParts) return g.loopParts;
  const { nV, nE, first, adj, v1, v2, eShut, eLen } = g;
  const order = new Int32Array(nV).fill(-1);
  const low = new Int32Array(nV);
  const via = new Int32Array(nV).fill(-1);
  const next = first.slice(0, nV);
  const link = new Uint8Array(nE); // 1 = the only link between two parts
  let count = 0;
  for (let root = 0; root < nV; root++) {
    if (order[root] >= 0) continue;
    const path = [root];
    order[root] = low[root] = count++;
    while (path.length) {
      const u = path[path.length - 1];
      if (next[u] < first[u + 1]) {
        const a = adj[next[u]++];
        const e = a >> 1;
        if (eShut[e] || e === via[u]) continue;
        const v = a & 1 ? v1[e] : v2[e];
        if (order[v] >= 0) low[u] = Math.min(low[u], order[v]);
        else { order[v] = low[v] = count++; via[v] = e; path.push(v); }
      } else {
        path.pop();
        if (!path.length) continue;
        const parent = path[path.length - 1];
        low[parent] = Math.min(low[parent], low[u]);
        if (low[u] > order[parent]) link[via[u]] = 1;
      }
    }
  }
  const core = new Int32Array(nV).fill(-1);
  const length = [];
  for (let root = 0; root < nV; root++) {
    if (core[root] >= 0) continue;
    const id = length.length;
    let sum = 0;
    const stack = [root];
    core[root] = id;
    while (stack.length) {
      const u = stack.pop();
      for (let k = first[u]; k < first[u + 1]; k++) {
        const e = adj[k] >> 1;
        if (eShut[e] || link[e]) continue;
        sum += eLen[e] / 2;
        const v = adj[k] & 1 ? v1[e] : v2[e];
        if (core[v] < 0) { core[v] = id; stack.push(v); }
      }
    }
    length.push(sum);
  }
  g.loopParts = { core, length, link };
  return g.loopParts;
}

// The way from place s to the nearest place on a loop part with at least minLen metres of ways:
// { place, stem (pieces, empty when s is on a loop already), core } or null. want: only this loop part will do.
export function wayToLoops(g, s, minLen, costs, want = null) {
  const { core, length, link } = loopParts(g);
  const good = (v) => (want === null ? length[core[v]] >= minLen : core[v] === want);
  if (!g.eShut[s.e] && !link[s.e] && good(g.v1[s.e])) return { place: s, stem: [], core: core[g.v1[s.e]] };
  const dist = new Map();
  const done = new Set();
  const heap = createHeap();
  const add = (v, d) => { if (d < (dist.get(v) ?? Infinity)) { dist.set(v, d); heap.push(d, v); } };
  if (openBetween(g, s.e, s.p, g.eA[s.e])) add(g.v1[s.e], pieceLength(g, { e: s.e, from: s.p, to: g.eA[s.e] }));
  if (openBetween(g, s.e, s.p, g.eB[s.e])) add(g.v2[s.e], pieceLength(g, { e: s.e, from: s.p, to: g.eB[s.e] }));
  for (let u = heap.pop(); u !== undefined; u = heap.pop()) {
    if (done.has(u)) continue;
    done.add(u);
    if (good(u)) {
      const place = vertexPlace(g, u);
      const stem = route(g, s, place, costs);
      return stem && { place, stem, core: core[u] };
    }
    for (let k = g.first[u]; k < g.first[u + 1]; k++) {
      const e = g.adj[k] >> 1;
      if (!g.eShut[e]) add(g.adj[k] & 1 ? g.v1[e] : g.v2[e], dist.get(u) + g.eLen[e]);
    }
  }
  return null;
}

// The place where a loop on loop part `core` can touch a point: on the loop part itself when that is hardly farther
// away than the nearest way of all, otherwise at the end of a dead end, with the way there (stem). like: a place on
// the same connected part of the network. Returns { place, stem, m (metres from the point) } or null.
const TOUCH_M = 100;
export function placeOnLoops(g, point, like, core, costs) {
  const { core: cores, link } = loopParts(g);
  const near = snapNear(g, point, like);
  if (!near) return null;
  const on = nearestByPart(g, ...point, (e) => !g.eShut[e] && !link[e] && cores[g.v1[e]] === core).values().next().value;
  if (on && on.m <= near.m + TOUCH_M) return { place: on, stem: [], m: on.m };
  const way = wayToLoops(g, near, 0, costs, core);
  return way && { place: way.place, stem: reversePieces(way.stem), m: near.m };
}

// Joins the legs of a loop that must touch its stops, and takes out every branch and ring on which no stop lies.
// legs: [{ pieces, stop (index of the stop at its end, or null) }], the last one ends at the start.
// Returns [{ x (piece), stops (indexes of the stops touched at its end) }]
export function tidyLoop(g, legs) {
  const vertexAt = (e, p) => (p === g.eA[e] ? g.v1[e] : p === g.eB[e] ? g.v2[e] : -1);
  const all = legs.flatMap(({ pieces, stop }, li) => pieces.map((x, i) => ({ x, li, stops: i === pieces.length - 1 && stop !== null ? [stop] : [] })));
  if (!all.length) return [];
  // A leg without pieces ends where the one before it ended
  legs.forEach(({ pieces, stop }, li) => {
    if (pieces.length || stop === null) return;
    all.findLast((y) => y.li < li)?.stops.push(stop);
  });
  const start = vertexAt(all[0].x.e, all[0].x.from);
  const at = new Map([[start, 0]]); // place -> number of pieces up to there
  const walk = [];
  all.forEach((y, i) => {
    walk.push(y);
    let v = i === all.length - 1 ? start : vertexAt(y.x.e, y.x.to);
    if (v === -1) v = -2 - y.li; // a stop halfway along a way
    const back = at.get(v);
    if (back !== undefined && i < all.length - 1 && !walk.slice(back, -1).some((z) => z.stops.length)) {
      walk.length = back;
      for (const [u, n] of at) if (n > back) at.delete(u);
      if (back) walk[back - 1].stops.push(...y.stops);
    } else at.set(v, walk.length);
  });
  return walk;
}

// Metres climbed along each edge, the mean of both directions, to look for flatter routes
export function edgeClimbs(g, heightAt) {
  const out = new Float32Array(g.nE);
  const h = Float32Array.from(g.lat, (la, i) => heightAt(la, g.lon[i]) ?? 0);
  const STEP = 80; // nearer points would add up the height data's noise
  for (let e = 0; e < g.nE; e++) {
    const { nodes, cum } = g.ways[g.eWay[e]];
    let last = g.eA[e]; let sum = 0;
    for (let k = last + 1; k <= g.eB[e]; k++) {
      if (k < g.eB[e] && cum[k] - cum[last] < STEP) continue;
      sum += Math.abs(h[nodes[k]] - h[nodes[last]]);
      last = k;
    }
    out[e] = sum / 2;
  }
  return out;
}

// Round trips from place s that use no way twice (Suurballe's algorithm). Returns a function: vertex -> pieces of the
// cheapest round trip through it, or null when every way there leads back over itself.
export function roundTrips(g, s, { cost }) {
  const { nV, nE, first, adj, v1, v2, eShut } = g;
  const N = nV; // the start, joined to both ends of its edge by the extra edges nE and nE + 1
  const whole = g.eLen[s.e];
  const half = [g.eA[s.e], g.eB[s.e]].map((end) => (openBetween(g, s.e, s.p, end) ? (whole > 0 ? Math.abs(along(g, s.e, s.p) - along(g, s.e, end)) / whole : 0) * cost[s.e] : Infinity));
  const ends = [v1[s.e], v2[s.e]];
  const arcs = (u, visit) => {
    if (u === N) { ends.forEach((v, i) => { if (half[i] < Infinity) visit(nE + i, 0, v, half[i]); }); return; }
    for (let k = first[u]; k < first[u + 1]; k++) {
      const e = adj[k] >> 1;
      if (!eShut[e] && e !== s.e) visit(e, adj[k] & 1, adj[k] & 1 ? v1[e] : v2[e], cost[e]);
    }
    ends.forEach((v, i) => { if (v === u && half[i] < Infinity) visit(nE + i, 1, N, half[i]); });
  };
  const search = (price, goal, dist, prev, from) => {
    const heap = createHeap();
    const done = new Uint8Array(nV + 1);
    dist.fill(Infinity);
    dist[N] = 0;
    heap.push(0, N);
    for (let u = heap.pop(); u !== undefined; u = heap.pop()) {
      if (done[u]) continue;
      done[u] = 1;
      if (u === goal) return;
      arcs(u, (e, back, v, c) => {
        const d = dist[u] + price(e, back, u, v, c);
        if (d < dist[v]) { dist[v] = d; prev[v] = e * 2 + back; from[v] = u; heap.push(d, v); }
      });
    }
  };
  const tree = { dist: new Float64Array(nV + 1), prev: new Int32Array(nV + 1), from: new Int32Array(nV + 1) };
  search((e, back, u, v, c) => c, -1, tree.dist, tree.prev, tree.from);
  const second = { dist: new Float64Array(nV + 1), prev: new Int32Array(nV + 1), from: new Int32Array(nV + 1) };
  const piece = (a) => {
    const e = a >> 1;
    const back = a & 1;
    const p = e >= nE ? { e: s.e, from: s.p, to: e === nE ? g.eA[s.e] : g.eB[s.e] } : { e, from: g.eA[e], to: g.eB[e] };
    return back ? { e: p.e, from: p.to, to: p.from } : p;
  };
  return (goal) => {
    if (goal === N || tree.dist[goal] === Infinity) return null;
    const out = new Map(); // arc -> [from, to] of the two ways there
    for (let v = goal; v !== N; v = tree.from[v]) out.set(tree.prev[v], [tree.from[v], v]);
    search((e, back, u, v, c) => {
      if (out.has(e * 2 + back)) return Infinity;
      if (out.has(e * 2 + 1 - back)) return 0;
      return Math.max(0, c + tree.dist[u] - tree.dist[v]);
    }, goal, second.dist, second.prev, second.from);
    if (second.dist[goal] === Infinity) return null;
    for (let v = goal; v !== N; v = second.from[v]) {
      const a = second.prev[v];
      if (out.has(a ^ 1)) out.delete(a ^ 1); else out.set(a, [second.from[v], v]);
    }
    const next = new Map();
    for (const [a, [u, v]] of out) { if (next.has(u)) next.get(u).push([a, v]); else next.set(u, [[a, v]]); }
    const way = () => {
      const list = [];
      for (let u = N; u !== goal;) { const [a, v] = next.get(u).pop(); list.push(piece(a)); u = v; }
      return list;
    };
    return [...way(), ...reversePieces(way())].filter((x) => x.from !== x.to);
  };
}

// Joins pieces that go on along the same edge; cuts spurs walked in and straight back out
export function trimSpurs(pieces) {
  const out = [];
  for (const x of pieces) {
    let cur = x;
    for (;;) {
      const last = out[out.length - 1];
      if (!last || last.e !== cur.e || last.to !== cur.from) break;
      out.pop();
      cur = { e: cur.e, from: last.from, to: cur.to };
      if (cur.from === cur.to) { cur = null; break; }
    }
    if (cur) out.push(cur);
  }
  return out;
}

// Takes a walk from the start back to the start apart into real loops, where no place is passed twice. Branches walked
// in and back out, with or without a small ring at the end, fall away. Returns [{ pieces, stem }], stem: the pieces
// from the start to the loop when the start is not on it; they are walked both ways.
export function realLoops(g, pieces) {
  const vertexAt = (e, p) => (p === g.eA[e] ? g.v1[e] : p === g.eB[e] ? g.v2[e] : -1);
  const start = vertexAt(pieces[0].e, pieces[0].from);
  const walk = []; // the walk so far without the parts taken out
  const places = [start];
  const at = new Map([[start, 0]]);
  const loops = [];
  pieces.forEach((x, i) => {
    walk.push(x);
    const v = i === pieces.length - 1 ? start : vertexAt(x.e, x.to);
    const back = at.get(v);
    if (back === undefined) { at.set(v, places.length); places.push(v); return; }
    const ring = walk.splice(back);
    places.splice(back + 1).forEach((y) => at.delete(y));
    const [a, b] = ring;
    if (ring.length === 2 && a.e === b.e && a.from === b.to && a.to === b.from) return; // out and straight back
    const stem = walk.slice();
    loops.push({ pieces: [...stem, ...ring, ...reversePieces(stem)], stem });
  });
  return loops;
}

// ---------- Editing a route ----------

// Pieces named by way and position. Unlike edges they stay the same when more of the map is loaded.
// A fourth value of 1: the person led the route over this way by hand.
export const toTrack = (g, pieces) => pieces.map((x) => [g.ways[g.eWay[x.e]].id, x.from, x.to, ...(x.hand ? [1] : [])]);

// Back to pieces of this network; null when a way is not loaded
export function fromTrack(g, track) {
  if (!g.wayEdges) {
    g.wayEdges = g.ways.map(() => []);
    for (let e = 0; e < g.nE; e++) g.wayEdges[g.eWay[e]].push(e); // in order along the way
  }
  const out = [];
  for (const [id, from, to, hand] of track) {
    // A line drawn by hand; left out where only the ways of the map count
    if (id < 0) { if (g.drawn?.has(id)) out.push({ e: g.drawn.get(id), from, to }); continue; }
    const wi = g.wayIndex.get(id);
    if (wi === undefined) return null;
    const lo = Math.min(from, to); const hi = Math.max(from, to);
    const cut = g.wayEdges[wi].filter((e) => g.eB[e] > lo && g.eA[e] < hi)
      .map((e) => { const a = Math.max(lo, g.eA[e]); const b = Math.min(hi, g.eB[e]); return { e, ...(to > from ? { from: a, to: b } : { from: b, to: a }), ...(hand && { hand }) }; });
    out.push(...(to > from ? cut : cut.reverse()));
  }
  return out;
}

export const reversePieces = (pieces) => pieces.map((x) => ({ ...x, from: x.to, to: x.from })).reverse();
const lengthOf = (g, pieces) => pieces.reduce((s, x) => s + pieceLength(g, x), 0);

// The pieces before and after `m` metres
export function splitAt(g, pieces, m) {
  let at = 0;
  for (let i = 0; i < pieces.length; i++) {
    const x = pieces[i];
    const l = pieceLength(g, x);
    if (at + l >= m) {
      const { cum } = g.ways[g.eWay[x.e]];
      const want = along(g, x.e, x.from) + (x.to > x.from ? 1 : -1) * Math.max(0, m - at);
      let k = Math.floor(Math.min(x.from, x.to));
      while (k + 1 < cum.length - 1 && cum[k + 1] < want) k++;
      const step = cum[k + 1] - cum[k];
      const p = Math.max(Math.min(x.from, x.to), Math.min(Math.max(x.from, x.to), k + (step > 0 ? Math.min(1, Math.max(0, (want - cum[k]) / step)) : 0)));
      return [
        [...pieces.slice(0, i), { ...x, to: p }].filter((y) => y.from !== y.to),
        [{ ...x, from: p }, ...pieces.slice(i + 1)].filter((y) => y.from !== y.to),
        { e: x.e, p, m: 0 },
      ];
    }
    at += l;
  }
  const last = pieces[pieces.length - 1];
  return [pieces, [], { e: last.e, p: last.to, m: 0 }];
}

// Where b goes back over the end of a, both are shortened. Changes the two lists.
export function cutTurnBack(a, b) {
  while (a.length && b.length) {
    const x = a[a.length - 1]; const y = b[0];
    if (x.e !== y.e || Math.abs(x.to - y.from) > 1e-9 || (x.to > x.from) === (y.to > y.from)) return;
    a.pop(); b.shift();
    const rest = { e: x.e, from: x.from, to: y.to };
    if (Math.abs(rest.from - rest.to) < 1e-9) continue;
    if ((rest.to > rest.from) === (x.to > x.from)) a.push({ ...x, ...rest }); else b.unshift({ ...y, ...rest });
  }
}

const EDIT_REACH_M = 400; // at least this much of the route on each side of a dragged point is searched again

// Points set on the route by hand (vias) are { m, lo, hi }; a line drawn by hand is one with `drawn`, its id, and runs
// from lo to hi exactly. A change next to a drawn line ends where that line begins.
export const viaEnd = (v) => (v.drawn ? v.hi : v.m);
export const viaStart = (v) => (v.drawn ? v.lo : v.m);
export const drawnAt = (vias, m) => vias.find((v) => v.drawn && m > v.lo && m < v.hi) ?? null;
export const viaMover = (shift) => (v) => ({ ...v, m: v.m + shift, lo: Math.max(v.lo + shift, 0), hi: v.hi + shift });

// The place on the network `m` metres along the route. Where a drawn line begins or ends that is on the way beside it
export function placeAt(g, pieces, m) {
  const [head, tail, place] = splitAt(g, pieces, m);
  if (place.e < g.nE) return place;
  const last = head[head.length - 1]; const next = tail[0];
  if (last?.e < g.nE) return { e: last.e, p: last.to, m: 0 };
  if (next?.e < g.nE) return { e: next.e, p: next.from, m: 0 };
  return snap(g, [pointAt(g, place.e, place.p)])?.places[0] ?? null;
}

// Marks the pieces that the route did not have before as led there by the person
function markByHand(g, fresh, before) {
  const had = new Map();
  for (const x of before) had.set(x.e, [...(had.get(x.e) ?? []), x]);
  return fresh.map((x) => {
    const mid = (x.from + x.to) / 2;
    const old = had.get(x.e)?.find((y) => mid >= Math.min(y.from, y.to) && mid <= Math.max(y.from, y.to));
    return old && !old.hand ? x : { ...x, hand: 1 };
  });
}

// ---------- Lines drawn by hand ----------

// The network with lines drawn by hand: { id (below 0): [[lat, lon]] }. Each becomes a way of class H that is joined to
// nothing, so a route can have it as a piece but no search ever uses it.
export function withDrawn(g, lines) {
  const list = Object.entries(lines);
  if (!list.length) return g;
  fromTrack(g, []); // its index of edges is shared
  const lat = [...list.flatMap(([, line]) => line.map((p) => p[0]))];
  const lon = [...list.flatMap(([, line]) => line.map((p) => p[1]))];
  const add = (A, old, more) => { const out = new A(old.length + more.length); out.set(old); out.set(more, old.length); return out; };
  const drawn = new Map();
  let node = g.lat.length;
  const ways = list.map(([id, line], i) => {
    const cum = new Float32Array(line.length);
    for (let k = 1; k < line.length; k++) cum[k] = cum[k - 1] + metres(...line[k - 1], ...line[k]);
    drawn.set(Number(id), g.nE + i);
    const nodes = Int32Array.from(line, (_, k) => node + k);
    node += line.length;
    return { id: Number(id), nodes, tags: {}, c: 'H', trails: null, cum };
  });
  const none = ways.map(() => -1);
  return {
    ...g, drawn, ways: [...g.ways, ...ways], lat: add(Float64Array, g.lat, lat), lon: add(Float64Array, g.lon, lon),
    eWay: add(Int32Array, g.eWay, ways.map((_, i) => g.ways.length + i)), eA: add(Int32Array, g.eA, ways.map(() => 0)),
    eB: add(Int32Array, g.eB, ways.map((w) => w.nodes.length - 1)), eLen: add(Float32Array, g.eLen, ways.map((w) => w.cum[w.cum.length - 1])),
    v1: add(Int32Array, g.v1, none), v2: add(Int32Array, g.v2, none), eShut: add(Uint8Array, g.eShut, ways.map(() => 1)),
    // The search counts its rounds in these
    dist: new Float64Array(g.nV + 1), prev: new Int32Array(g.nV + 1), seen: new Uint32Array(g.nV + 1), done: new Uint32Array(g.nV + 1), round: 0,
  };
}

// The point of a line [{ lat, lon, m }] nearest to a place: { m, off (metres away), at: [lat, lon] }
export function nearestOnLine(line, [lat, lon]) {
  const c = Math.cos(lat * RAD);
  let best = { off: Infinity, m: 0, at: null };
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]; const b = line[i];
    const dx = (b.lon - a.lon) * c; const dy = b.lat - a.lat;
    const px = (lon - a.lon) * c; const py = lat - a.lat;
    const l2 = dx * dx + dy * dy;
    const f = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
    const off = Math.hypot(px - f * dx, py - f * dy) * M_PER_DEG;
    if (off < best.off) best = { off, m: a.m + f * (b.m - a.m), at: [a.lat + f * (b.lat - a.lat), a.lon + f * (b.lon - a.lon)] };
  }
  return best;
}

// A drawn line without the points a hand adds: only bends of more than `limit` metres stay
export function simplify(line, limit = 2) {
  if (line.length < 3) return line;
  const [a, b] = [line[0], line[line.length - 1]];
  const chord = [{ lat: a[0], lon: a[1], m: 0 }, { lat: b[0], lon: b[1], m: 1 }];
  let far = 0; let at = 0;
  for (let i = 1; i < line.length - 1; i++) { const { off } = nearestOnLine(chord, line[i]); if (off > far) { far = off; at = i; } }
  return far <= limit ? [a, b] : [...simplify(line.slice(0, at + 1), limit).slice(0, -1), ...simplify(line.slice(at), limit)];
}

// Where the two ends of a drawn line are along the route: [{ p, on (the route), m, off }], or null when one is in the
// middle of another drawn line. Near the end of such a line it goes on from there
export function drawSpots(way, vias, line, ends) {
  const spots = [line[0], line[line.length - 1]].map((p) => {
    const { m, off } = nearestOnLine(way, p);
    const on = off <= ends;
    const other = on ? drawnAt(vias, m) : null;
    const end = !other ? m : m - other.lo < other.hi - m ? other.lo : other.hi;
    return { p, on, off, m: end, stuck: Math.abs(m - end) > ends };
  });
  return spots.some((x) => x.stuck) ? null : spots;
}
// The stretch of the route that a line walked from s to t concerns: { lo, hi, prev, next (the points set before and after) }
export function drawStretch(vias, s, t, total) {
  if (s.on && t.on && s.m > t.m) return null;
  const low = Math.min(s.m, t.m); const high = Math.max(s.m, t.m);
  const reach = Math.max(EDIT_REACH_M, 1.2 * s.off, 1.2 * t.off);
  const prev = vias.filter((v) => viaEnd(v) <= low).reduce((m, v) => Math.max(m, viaEnd(v)), 0);
  const next = vias.filter((v) => viaStart(v) >= high).reduce((m, v) => Math.min(m, viaStart(v)), total);
  const lo = s.on ? s.m : Math.max(prev, low - reach);
  const hi = t.on ? t.m : Math.min(next, high + reach);
  return lo > hi ? null : { lo, hi, prev, next };
}
// The points set by hand after lo to hi was replaced, with the new one in between
export function viasAround(vias, lo, hi, fresh, move) {
  const before = vias.filter((v) => viaEnd(v) <= lo + 0.5);
  return [...before, fresh, ...vias.filter((v) => !before.includes(v) && viaStart(v) >= hi - 0.5).map(move)];
}

// Puts a drawn line into the route. ends: how near (metres) its ends must be to the route or to a path.
// Between two places on the route it takes the place of what was there; an end on another path is joined to the route
// along the paths, the shorter way round. g must have the line's edge already (id), see withDrawn: `make(line)` gives it.
// Returns { g, pieces, vias, line } or { why: 'ends' | 'onDrawn' | 'noWay' }.
export function drawRoute(g0, pieces, vias, drawnLine, ends, costs, make) {
  const total = lengthOf(g0, pieces);
  const spots = drawSpots(routeLine(g0, pieces), vias, drawnLine, ends);
  if (!spots) return { why: 'onDrawn' };
  let best = null;
  let why = 'noWay';
  for (const back of [false, true]) {
    const [s, t] = back ? [spots[1], spots[0]] : spots;
    const around = drawStretch(vias, s, t, total);
    if (!around) continue;
    const { prev, next, lo, hi } = around;
    if (drawnAt(vias, lo) || drawnAt(vias, hi)) { why = 'onDrawn'; continue; }
    const [head] = splitAt(g0, pieces, lo);
    const [, tail] = splitAt(g0, pieces, hi);
    // Points set before stay where they are
    const [kept, near] = prev > 0 ? splitAt(g0, head, Math.min(prev, lo)) : [[], head];
    const [far, rest] = next < total ? splitAt(g0, tail, Math.max(0, next - hi)) : [tail, []];
    let one = []; let two = [];
    let [first, last] = [splitAt(g0, pieces, lo)[2], splitAt(g0, pieces, hi)[2]];
    const avoid = createWalked(g0);
    avoid.add([...head, ...tail]);
    if (!s.on) {
      const from = placeAt(g0, pieces, lo);
      first = from && snapNear(g0, s.p, from);
      if (!first || first.m > ends) { why = 'ends'; continue; }
      one = route(g0, from, first, costs, avoid, 3);
      if (!one) continue;
      avoid.add(one);
    }
    if (!t.on) {
      const until = placeAt(g0, pieces, hi);
      last = until && snapNear(g0, t.p, until);
      if (!last || last.m > ends) { why = 'ends'; continue; }
      two = route(g0, last, until, costs, avoid, 3);
      if (!two) continue;
    }
    one = markByHand(g0, one, pieces);
    two = markByHand(g0, two, pieces);
    cutTurnBack(near, one);
    cutTurnBack(two, far);
    const inner = (back ? [...drawnLine].reverse() : drawnLine).slice();
    const line = [pointAt(g0, first.e, first.p), ...inner, pointAt(g0, last.e, last.p)]
      .filter((p, i, all) => i === 0 || metres(...p, ...all[i - 1]) > 0.5);
    if (line.length < 2) continue;
    const [start, end] = [[...kept, ...near, ...one], [...two, ...far, ...rest]];
    const length = lengthOf(g0, start) + lengthOf(g0, end);
    if (!best || length < best.length) best = { length, start, end, line, lo, hi };
  }
  if (!best) return { why };
  const { g, piece, id } = make(best.line);
  const out = [...best.start, piece, ...best.end];
  const from = lengthOf(g, best.start);
  const until = from + pieceLength(g, piece);
  const move = viaMover(lengthOf(g, out) - total);
  return {
    g, pieces: out,
    vias: viasAround(vias, best.lo, best.hi, { m: (from + until) / 2, lo: from, hi: until, drawn: id }, move),
  };
}

// Parts of the route, as [from, to] in metres: the roads the person led it over, and the lines drawn by hand
export function marksOf(g, pieces) {
  const road = []; const drawn = [];
  let m = 0;
  for (const x of pieces) {
    const l = pieceLength(g, x);
    const { c } = g.ways[g.eWay[x.e]];
    const list = c === 'H' ? drawn : x.hand && c !== 'T' ? road : null;
    const last = list?.[list.length - 1];
    if (last && m - last[1] < 0.01) last[1] = m + l; else list?.push([m, m + l]);
    m += l;
  }
  return { road: road.filter(([a, b]) => b - a > CROSSING_M), drawn };
}

// ---------- Where the route may not go ----------

const barredBy = (t) => (/^motorway/.test(t.highway) ? 'motorway' : 'noWalking');
const offSegment = (g, [lat, lon], a, b) => nearestOnLine([{ lat: a[0], lon: a[1], m: 0 }, { lat: b[0], lon: b[1], m: 1 }], [lat, lon]).off;

// Closed stretches of the map near a box: [{ a, b, why, tags }]. why: 'private', 'gate', 'military', 'motorway' or 'noWalking'
function closedNear(g, points, reach) {
  const d = reach / M_PER_DEG;
  const lats = points.map((p) => p[0]); const lons = points.map((p) => p[1]);
  const box = [Math.min(...lats) - d, Math.min(...lons) - d / g.cosLat, Math.max(...lats) + d, Math.max(...lons) + d / g.cosLat];
  const out = [];
  const add = (a, b, why, tags) => {
    if (Math.max(a[0], b[0]) < box[0] || Math.min(a[0], b[0]) > box[2] || Math.max(a[1], b[1]) < box[1] || Math.min(a[1], b[1]) > box[3]) return;
    out.push({ a, b, why, tags });
  };
  for (const w of g.ways) {
    if (w.c === 'H') continue;
    for (let k = 1; k < w.nodes.length; k++) {
      const [i, j] = [w.nodes[k - 1], w.nodes[k]];
      if (w.c !== 'P' && !g.closed[i] && !g.closed[j]) continue;
      const shut = g.closed[i] ? i : j;
      const t = g.store.nodeTags.get(shut);
      add([g.lat[i], g.lon[i]], [g.lat[j], g.lon[j]], w.c === 'P' ? 'private' : t && closedNode(t) ? 'gate' : 'military', w.tags);
    }
  }
  for (const { tags, line } of g.store.barred.values()) for (let k = 1; k < line.length; k++) add([line[k - 1].lat, line[k - 1].lon], [line[k].lat, line[k].lon], barredBy(tags), tags);
  return out;
}

// Why the route cannot go to a point: the way it was put on is closed, and the nearest open one (openM metres away) is
// clearly another one. Returns a reason (see closedNear) or null. reach: how exactly the person can point, in metres
export function closedAt(g, point, openM, reach) {
  if (inMilitaryArea(g.store, ...point)) return 'military';
  let best = null;
  for (const x of closedNear(g, [point], reach)) {
    const off = offSegment(g, point, x.a, x.b);
    if (off <= reach && (!best || off < best.off)) best = { off, why: x.why };
  }
  return best && openM > best.off + 3 ? best.why : null;
}

// Why a drawn line is not possible: through a military area, over a motorway, or along a closed way
const ALONG_M = 8; const ALONG_MAX_M = 30;
export function closedAlong(g, line) {
  const closed = closedNear(g, line, ALONG_M);
  const side = (p, q, r) => Math.sign((q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]));
  const run = {}; // metres along closed ways without a break, by reason
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    if (closed.some((x) => x.why === 'motorway' && !(x.tags.bridge > '' && x.tags.bridge !== 'no') && !(x.tags.tunnel > '' && x.tags.tunnel !== 'no')
      && side(a, b, x.a) !== side(a, b, x.b) && side(x.a, x.b, a) !== side(x.a, x.b, b))) return 'motorway';
    const l = metres(...a, ...b);
    const n = Math.max(1, Math.ceil(l / 5));
    for (let k = 0; k < n; k++) {
      const p = [a[0] + ((k + 0.5) / n) * (b[0] - a[0]), a[1] + ((k + 0.5) / n) * (b[1] - a[1])];
      if (inMilitaryArea(g.store, ...p)) return 'military';
      for (const why of ['private', 'noWalking', 'motorway']) {
        run[why] = closed.some((x) => x.why === why && offSegment(g, p, x.a, x.b) <= ALONG_M) ? (run[why] ?? 0) + l / n : 0;
        if (run[why] > ALONG_MAX_M) return why;
      }
    }
  }
  return null;
}

// Leads the route through a point (`to`), or lets go of one. Only the stretch around it changes.
// vias: [{ m, lo, hi }] points added before, in walking order: metres along the route, and of the stretch each one changed.
// at: metres along the route where it was taken hold of; or index: the via that is moved, or removed when `to` is null.
// Returns { pieces, vias, via (index of the point just set) } or null when there is no way.
// usedFactor: how much dearer ways the route has already are, 1 for the shortest way in any case.
export function editRoute(g, pieces, vias, { at, index = null, to }, costs, usedFactor = 3) {
  const old = index === null ? drawnAt(vias, at) : vias[index];
  const others = vias.filter((v) => v !== old);
  const total = lengthOf(g, pieces);
  const hold = index !== null ? old.m : Math.max(0, Math.min(total, at));
  const place = splitAt(g, pieces, hold)[2];
  let via = null;
  let reach = EDIT_REACH_M;
  if (to) {
    const like = placeAt(g, pieces, old?.drawn ? old.lo : hold);
    via = like && snapNear(g, to, like);
    if (!via) return null;
    reach = Math.max(reach, 1.2 * metres(...pointAt(g, place.e, place.p), ...pointAt(g, via.e, via.p)));
  }
  const before = others.filter((v) => v.m <= hold);
  const after = others.filter((v) => v.m > hold);
  const prev = before.length ? viaEnd(before[before.length - 1]) : 0;
  const next = after.length ? viaStart(after[0]) : total;
  const lo = Math.max(prev, Math.min(hold - (to ? reach : 0), old?.lo ?? hold));
  const hi = Math.min(next, Math.max(hold + (to ? reach : 0), old?.hi ?? hold));
  // kept | near | (searched again) | far | rest: the points set before are at the ends of kept and rest
  const [head] = splitAt(g, pieces, lo);
  const [, tail] = splitAt(g, pieces, hi);
  const from = placeAt(g, pieces, lo);
  const until = placeAt(g, pieces, hi);
  if (!from || !until) return null;
  const [kept, near] = prev > 0 ? splitAt(g, head, prev) : [[], head];
  const tailLen = lengthOf(g, tail);
  const [far, rest] = next < total ? splitAt(g, tail, tailLen - (total - next)) : [tail, []];
  const avoid = createWalked(g);
  avoid.add([...head, ...tail]);
  let one; let two;
  if (via) {
    one = route(g, from, via, costs, avoid, usedFactor);
    if (!one) return null;
    avoid.add(one);
    two = route(g, via, until, costs, avoid, usedFactor);
  } else {
    one = route(g, from, until, costs, avoid, usedFactor);
    two = [];
  }
  if (!one || !two) return null;
  if (via) {
    one = markByHand(g, one, pieces);
    two = markByHand(g, two, pieces);
    cutTurnBack(near, one);
    cutTurnBack(two, far);
  } else {
    cutTurnBack(near, one);
    cutTurnBack(one.length ? one : near, far);
  }
  const a = lengthOf(g, kept) + lengthOf(g, near);
  const m = a + lengthOf(g, one);
  const b = m + lengthOf(g, two);
  const out = [...kept, ...near, ...one, ...two, ...far, ...rest];
  if (!out.length) return null;
  const move = viaMover(lengthOf(g, out) - total);
  return { pieces: out, vias: [...before, ...(via ? [{ m, lo: a, hi: b }] : []), ...after.map(move)], via: via ? before.length : null };
}

export const pieceLength = (g, x) => Math.abs(along(g, x.e, x.to) - along(g, x.e, x.from));

// ---------- What a route is like ----------

// Metres by kind. Runs of road up to CROSSING_M count as crossings.
export function measure(g, pieces) {
  const m = { length: 0, road: 0, crossing: 0, big: 0, path: 0, ungraded: 0, hardest: 0, marked: 0, unknown: 0, repeat: 0, drawn: 0 };
  let run = 0;
  const flush = () => { if (run > CROSSING_M) m.road += run; else m.crossing += run; run = 0; };
  const walked = new Map();
  for (const x of pieces) {
    const l = pieceLength(g, x);
    const w = g.ways[g.eWay[x.e]];
    m.length += l;
    if (w.c === 'H') m.drawn += l;
    if (w.c === 'T' || w.c === 'H') flush(); else run += l;
    if (w.c === 'B') m.big += l;
    if (isFootpath(w)) { m.path += l; if (!sacOf(w)) m.ungraded += l; }
    m.hardest = Math.max(m.hardest, sacOf(w));
    if (w.trails) m.marked += l;
    if (!w.tags.surface && w.c !== 'H') m.unknown += l;
    const a = along(g, x.e, Math.min(x.from, x.to));
    const b = along(g, x.e, Math.max(x.from, x.to));
    const before = walked.get(x.e) || [];
    for (const [c, d] of before) m.repeat += Math.max(0, Math.min(b, d) - Math.max(a, c));
    walked.set(x.e, [...before, [a, b]]);
  }
  flush();
  return m;
}

// The kinds of way along a route, for the walking speed: see surface.js. A line drawn by hand has none
export function waysOfRoute(g, pieces) {
  let m = 0;
  return joinParts(pieces.map((x) => {
    const w = g.ways[g.eWay[x.e]];
    m += pieceLength(g, x);
    return [w.c === 'H' ? UNKNOWN : kindOfWay(w.tags, Boolean(w.trails)), m];
  }));
}

// Metres of a line that run right beside another part of it, such as out on a road and back on the pavement next to it
const BESIDE_M = 40;
const BESIDE_APART_M = 300; // parts nearer than this along the route are bends, not a way back
export function besideItself(line) {
  const STEP = 20;
  const total = line[line.length - 1].m;
  const cos = Math.cos(line[0].lat * RAD);
  const pts = [];
  for (let k = 1, m = 0; m < total; m += STEP) {
    while (line[k].m < m) k++;
    const a = line[k - 1]; const b = line[k];
    const f = (m - a.m) / (b.m - a.m || 1);
    pts.push([(a.lon + f * (b.lon - a.lon)) * cos * M_PER_DEG, (a.lat + f * (b.lat - a.lat)) * M_PER_DEG]);
  }
  const cell = ([x, y], i = 0, j = 0) => `${Math.floor(x / BESIDE_M) + i},${Math.floor(y / BESIDE_M) + j}`;
  const grid = new Map();
  pts.forEach((p, i) => { const c = cell(p); if (grid.has(c)) grid.get(c).push(i); else grid.set(c, [i]); });
  const near = (p, i) => {
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
      for (const j of grid.get(cell(p, a, b)) ?? []) {
        const apart = Math.abs(i - j) * STEP;
        if (Math.min(apart, total - apart) > BESIDE_APART_M && Math.hypot(p[0] - pts[j][0], p[1] - pts[j][1]) < BESIDE_M) return true;
      }
    }
    return false;
  };
  return pts.filter(near).length * STEP;
}

// Edges that run right beside a stretch of route, in about the same direction: a track next to a road, or the other
// carriageway. Going back along one of those is going back the same way. The network is sampled once, when first asked.
const PARALLEL_M = 30; const PARALLEL_STEP = 20; const PARALLEL_SHARE = 0.7;
const PARALLEL_COS = Math.cos(35 * RAD);
const samplesOf = new WeakMap();
const cellKey = (x, y) => Math.floor(x / PARALLEL_M) * 1e7 + Math.floor(y / PARALLEL_M);
function sampleEdges(g) {
  if (samplesOf.has(g)) return samplesOf.get(g);
  const edge = []; const xs = []; const ys = []; const dx = []; const dy = [];
  const count = new Uint32Array(g.nE);
  const cells = new Map();
  for (let e = 0; e < g.nE; e++) {
    if (g.eShut[e]) continue;
    const { nodes, cum } = g.ways[g.eWay[e]];
    for (let k = g.eA[e]; k < g.eB[e]; k++) {
      const [i, j] = [nodes[k], nodes[k + 1]];
      const l = cum[k + 1] - cum[k];
      if (!(l > 0)) continue;
      const [ax, ay] = [g.lon[i] * g.cosLat * M_PER_DEG, g.lat[i] * M_PER_DEG];
      const [bx, by] = [g.lon[j] * g.cosLat * M_PER_DEG, g.lat[j] * M_PER_DEG];
      const n = Math.max(1, Math.round(l / PARALLEL_STEP));
      for (let q = 0; q < n; q++) {
        const f = (q + 0.5) / n;
        const [x, y] = [ax + f * (bx - ax), ay + f * (by - ay)];
        const key = cellKey(x, y);
        if (cells.has(key)) cells.get(key).push(edge.length); else cells.set(key, [edge.length]);
        edge.push(e); xs.push(x); ys.push(y); dx.push((bx - ax) / l); dy.push((by - ay) / l);
        count[e]++;
      }
    }
  }
  const all = { edge, xs, ys, dx, dy, count, cells };
  samplesOf.set(g, all);
  return all;
}
export function edgesBeside(g, pieces) {
  const { edge, xs, ys, dx, dy, count, cells } = sampleEdges(g);
  const own = new Set(pieces.map((x) => x.e));
  const hit = new Set();
  const near = new Map(); // edge -> samples of it near the route
  const line = routeLine(g, pieces, PARALLEL_STEP);
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const l = b.m - a.m;
    const [x, y] = [((a.lon + b.lon) / 2) * g.cosLat * M_PER_DEG, ((a.lat + b.lat) / 2) * M_PER_DEG];
    const [ux, uy] = [((b.lon - a.lon) * g.cosLat * M_PER_DEG) / l, ((b.lat - a.lat) * M_PER_DEG) / l];
    for (let p = -1; p <= 1; p++) for (let q = -1; q <= 1; q++) {
      for (const s of cells.get(cellKey(x + p * PARALLEL_M, y + q * PARALLEL_M)) ?? []) {
        if (hit.has(s) || own.has(edge[s]) || Math.hypot(xs[s] - x, ys[s] - y) > PARALLEL_M || Math.abs(dx[s] * ux + dy[s] * uy) < PARALLEL_COS) continue;
        hit.add(s);
        near.set(edge[s], (near.get(edge[s]) ?? 0) + 1);
      }
    }
  }
  return [...near].filter(([e, n]) => n >= PARALLEL_SHARE * count[e]).map(([e]) => e);
}

// Metres of route a that route b walks too
export function sharedLength(g, a, b) {
  const edges = new Set(b.map((x) => x.e));
  return a.reduce((s, x) => s + (edges.has(x.e) ? pieceLength(g, x) : 0), 0);
}

// The line, with a point at least every maxStep metres: [{ lat, lon, m (metres from the start) }]
export function routeLine(g, pieces, maxStep = 50) {
  const line = [];
  const add = (lat, lon) => {
    const last = line[line.length - 1];
    if (!last) { line.push({ lat, lon, m: 0 }); return; }
    const d = metres(last.lat, last.lon, lat, lon);
    if (d < 0.05) return;
    const n = Math.ceil(d / maxStep);
    const { lat: aLat, lon: aLon, m } = last;
    for (let k = 1; k <= n; k++) line.push({ lat: aLat + ((lat - aLat) * k) / n, lon: aLon + ((lon - aLon) * k) / n, m: m + (d * k) / n });
  };
  for (const { e, from, to } of pieces) {
    add(...pointAt(g, e, from));
    const n = g.ways[g.eWay[e]].nodes;
    if (to > from) for (let k = Math.floor(from) + 1; k < to; k++) add(g.lat[n[k]], g.lon[n[k]]);
    else for (let k = Math.ceil(from) - 1; k > to; k--) add(g.lat[n[k]], g.lon[n[k]]);
    add(...pointAt(g, e, to));
  }
  return line;
}

// Things to know before walking it, with the km where they are:
// larger roads crossed, gates whose access is not mapped, fords, tunnels, difficult or hardly visible trails
export function routeNotes(g, pieces) {
  const notes = [];
  // The same kind of thing again within 100 m (a tunnel mapped in pieces) is one note
  const note = (km, kind, text) => { if (!notes.some((n) => n.kind === kind && n.text === text && km - n.km < 0.1)) notes.push({ km, kind, text }); };
  const trails = new Map();
  let at = 0;
  let lastRoad = null;
  let lastRoadAt = -Infinity;
  let lastWay = null;
  for (const x of pieces) {
    const w = g.ways[g.eWay[x.e]];
    const n = w.nodes;
    const start = along(g, x.e, x.from);
    const step = x.to > x.from ? 1 : -1;
    for (let k = step > 0 ? Math.floor(x.from) + 1 : Math.ceil(x.from) - 1; step > 0 ? k <= x.to : k >= x.to; k += step) {
      const km = (at + Math.abs(w.cum[k] - start)) / 1000;
      const road = g.bigNodes.get(n[k]);
      if (road && w.c !== 'B' && (road !== lastRoad || km - lastRoadAt > 0.15)) note(km, 'crossing', road);
      if (road) { lastRoad = road; lastRoadAt = km; }
      const b = g.store.nodeTags.get(n[k]);
      if (b && /gate/.test(b.barrier || '') && !b.access && !b.foot) note(km, 'gate', 'gate, access not mapped');
    }
    if (w !== lastWay) {
      const t = w.tags;
      const km = at / 1000;
      if (t.ford && t.ford !== 'no') note(km, 'ford', 'ford');
      if (t.tunnel && t.tunnel !== 'no') note(km, 'tunnel', 'tunnel or underpass');
      if (/alpine|demanding/.test(t.sac_scale || '')) note(km, 'hard', 'difficult trail');
      if (/bad|horrible|no/.test(t.trail_visibility || '')) note(km, 'hard', 'trail hardly visible');
      lastWay = w;
    }
    const l = pieceLength(g, x);
    for (const name of w.trails || []) trails.set(name, (trails.get(name) || 0) + l);
    at += l;
  }
  return { notes, trails: [...trails].filter(([, l]) => l >= 300).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([name, l]) => ({ name, km: l / 1000 })) };
}
