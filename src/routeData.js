// Which map area a planned route needs, and loading it from OpenStreetMap through the Overpass API (#107).
// The map is loaded in small cells that are kept, so changing the plan loads only what is new.
// There is no limit on the length of a route: a very large area is loaded without its smallest streets.

import { OfflineError, isOnline, netFetch, reachable } from './connection.js';
import { OVERPASS_URLS } from './overpass.js';
import { metres } from './router.js';
import { FRESH_MS, readCells, storedCells } from './offlineArea.js';
import { loudQuery } from './wild.js';

export const CELL = 0.05; // degrees, about 5.5 km north-south and 4.7 km east-west in Israel
export const FULL_CELLS = 50; // up to this many cells every kind of way is loaded (about 1,250 km²)
const NEAR_M = 4000; // around start and finish every kind of way is always loaded
const BLOCK = { full: 4, rough: 8 }; // cells on each side of one request
const TIMEOUT_MS = 150000;

const cellBox = (y, x) => [y * CELL, x * CELL, (y + 1) * CELL, (x + 1) * CELL];

// Distance in metres from a point to the line a-b (all [lat, lon])
function offLine(p, a, b) {
  const c = Math.cos((p[0] * Math.PI) / 180);
  const dx = (b[1] - a[1]) * c; const dy = b[0] - a[0];
  const px = (p[1] - a[1]) * c; const py = p[0] - a[0];
  const l2 = dx * dx + dy * dy;
  const f = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
  return metres(p[0], p[1], a[0] + f * dy, a[1] + f * (b[1] - a[1]));
}

// Cells needed: Map "y/x" -> 'full' | 'rough'. widen: 1, or more after nothing was found.
// req: { type: 'loop' | 'direct' | 'back', start, finish, waypoints, maxKm (null = no limit), startWithin (km, 0 = exactly at the start) }
export function cellsFor(req, widen = 1) {
  const { start } = req;
  const line = [start, ...(req.waypoints ?? []), req.type === 'loop' ? start : req.finish];
  const within = (req.startWithin || 0) * 1000;
  let longest = 0;
  for (let i = 1; i < line.length; i++) longest = Math.max(longest, metres(...line[i - 1], ...line[i]));
  // A band around the straight lines between the points. A loop's far corners are at about a quarter of its length
  const band = Math.min(10000, Math.max(2500, longest * 0.2)) * widen;
  const around = Math.max(within + 1000, req.type === 'loop' && req.maxKm ? (req.maxKm * 300 + 1000 + within) * widen : 0);
  const reach = Math.max(band, around);
  const lats = line.map((p) => p[0]); const lons = line.map((p) => p[1]);
  const dLat = reach / 111195;
  const dLon = dLat / Math.cos((Math.max(...lats.map(Math.abs)) * Math.PI) / 180);
  const cells = [];
  const half = metres(start[0], start[1], start[0] + CELL / 2, start[1] + CELL / 2); // half a cell's diagonal
  for (let y = Math.floor((Math.min(...lats) - dLat) / CELL); y <= Math.floor((Math.max(...lats) + dLat) / CELL); y++) {
    for (let x = Math.floor((Math.min(...lons) - dLon) / CELL); x <= Math.floor((Math.max(...lons) + dLon) / CELL); x++) {
      const mid = [(y + 0.5) * CELL, (x + 0.5) * CELL];
      if (metres(...start, ...mid) > around + half && !line.some((p, i) => i > 0 && offLine(mid, line[i - 1], p) <= band + half)) continue;
      const near = line.some((p) => metres(...p, ...mid) < NEAR_M + half);
      cells.push([`${y}/${x}`, near]);
    }
  }
  return new Map(cells.map(([key, near]) => [key, near || cells.length <= FULL_CELLS ? 'full' : 'rough']));
}

// How far apart the points of a plan are, before any map is loaded. req: as for cellsFor, and inOrder.
// Returns { leastKm: no route can be shorter, odd: the point farthest from all others, { what, n, at, km, next: the
// point nearest to it } or null when there is only one }. what: 'start', 'waypoint' (number n) or 'finish'
export function spreadOf({ type, start, finish, waypoints = [], startWithin = 0, inOrder }) {
  const points = [{ what: 'start', at: start }, ...waypoints.map((at, i) => ({ what: 'waypoint', n: i + 1, at })), ...(type !== 'loop' && finish ? [{ what: 'finish', at: finish }] : [])];
  if (points.length < 2) return { leastKm: 0, odd: null };
  const km = (p, q) => metres(...p.at, ...q.at) / 1000;
  const [first] = points;
  const last = type === 'loop' ? first : points[points.length - 1];
  const line = [...points, ...(type === 'loop' ? [first] : [])];
  const oneWay = inOrder ? line.reduce((sum, p, i) => (i ? sum + km(line[i - 1], p) : 0), 0) : Math.max(...points.map((p) => km(first, p) + km(p, last)));
  let odd = null;
  for (const p of points) {
    const [next] = points.filter((q) => q !== p).sort((a, b) => km(p, a) - km(p, b));
    if (!odd || km(p, next) > odd.km + 0.001) odd = { ...p, km: km(p, next), next };
  }
  return { leastKm: Math.max(0, (type === 'back' ? 2 : 1) * oneWay - 2 * startWithin), odd };
}

// Number of requests the map of a plan takes; Infinity for points in different parts of the world
export const partsOf = (req) => (spreadOf(req).leastKm > 10000 ? Infinity : requestsFor(cellsFor(req)).length);

// Cells for changing a route by hand: those the route runs through, and those within `margin` metres around the points given
export function cellsAlong(points, around, have, margin = NEAR_M / 2) {
  const key = ([lat, lon]) => `${Math.floor(lat / CELL)}/${Math.floor(lon / CELL)}`;
  const cells = new Map(points.map((p) => { const k = key(p); return [k, have.get(k) ?? 'full']; }));
  const d = margin / 111195;
  for (const [lat, lon] of around) {
    for (const y of [-1, 0, 1]) for (const x of [-1, 0, 1]) cells.set(key([lat + y * d, lon + (x * d) / Math.cos((lat * Math.PI) / 180)]), 'full');
  }
  return cells;
}

// Without a connection only stored parts of the map can be used. The margin around a change is left out where it is not
// stored; cells that are `needed` stay, so that loading them says what is wrong. All are Maps of cells
export async function withinReach(cells, needed, have) {
  if (isOnline()) return cells;
  const stored = await storedCells([...cells.keys()]);
  return new Map([...cells].filter(([k]) => needed.has(k) || have.has(k) || stored.has(k)));
}

// Groups cells into rectangles, one request each: [{ box, cells, detail }]
export function requestsFor(cells) {
  const full = [...cells].filter(([, d]) => d === 'full').map(([k]) => k);
  const all = [...cells.keys()];
  // Rough requests may run over the fully loaded cells: fewer and larger requests
  return [
    ...rectangles(full, BLOCK.full).map((r) => ({ ...r, detail: 'full' })),
    ...(all.length > full.length ? rectangles(all, BLOCK.rough) : [])
      .map((r) => ({ ...r, cells: r.cells.filter((k) => cells.get(k) === 'rough'), detail: 'rough' })).filter((r) => r.cells.length),
  ];
}

function rectangles(cellKeys, max) {
  const left = new Set(cellKeys);
  const out = [];
  const keys = cellKeys.map((k) => k.split('/').map(Number)).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
  for (const [y, x] of keys) {
    if (!left.has(`${y}/${x}`)) continue;
    // The largest rectangle that starts at this cell
    let w = 1; let h = 1;
    let rows = max;
    for (let i = 0; i < max && rows > 0; i++) {
      let r = 0;
      while (r < rows && left.has(`${y + r}/${x + i}`)) r++;
      rows = r;
      if ((i + 1) * rows > w * h) { w = i + 1; h = rows; }
    }
    const inside = [];
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) { inside.push(`${y + j}/${x + i}`); left.delete(`${y + j}/${x + i}`); }
    out.push({ box: [y * CELL, x * CELL, (y + h) * CELL, (x + w) * CELL], cells: inside });
  }
  return out;
}

export function networkQuery(box, detail) {
  const b = `(${box.map((v) => v.toFixed(5)).join(',')})`;
  const kinds = detail === 'full'
    ? '["highway"]["highway"!~"^(motorway|motorway_link|construction|proposed|raceway|abandoned|razed|platform|elevator|corridor)$"]["service"!~"^(parking_aisle|driveway|drive-through)$"]'
    : '["highway"~"^(path|track|bridleway|unclassified|residential|road|(trunk|primary|secondary|tertiary)(_link)?)$"]';
  return `[out:json][timeout:140][maxsize:805306368];way${kinds}["foot"!="no"]["area"!="yes"]${b}->.w;.w out body qt;node(w.w)->.n;.n out skel qt;node.n["barrier"];out body qt;`
    + `relation["type"="route"]["route"~"^(hiking|foot)$"]${b};out body qt;`
    + `(way["landuse"="military"]${b};way["military"]${b};relation["landuse"="military"]${b};relation["military"]${b};);out geom qt;`
    // Only to tell why a route cannot be put there
    + `(way["highway"~"^motorway(_link)?$"]${b};way["highway"]["foot"="no"]${b};);out geom qt;`
    + loudQuery(b);
}

// One request. A server that has not begun to answer after a while gets company from the next one; the first whole
// answer counts. onBytes(n): bytes received so far
const PATIENCE_MS = 12000;
async function ask(query, signal, onBytes) {
  const errors = [];
  const stop = new AbortController(); // ends the other requests once one has answered
  const one = async (url, started) => {
    const res = await netFetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.any([signal, stop.signal, AbortSignal.timeout(TIMEOUT_MS)]) });
    if (!res.ok) throw new Error(`status ${res.status}`);
    const chunks = [];
    let n = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      started();
      chunks.push(value);
      n += value.length;
      onBytes(n);
    }
    const json = JSON.parse(await new Blob(chunks).text());
    // A remark about an error means the answer is cut short: paths would be missing without a sign of it
    if (!Array.isArray(json.elements) || /error/i.test(json.remark || '')) throw new Error(json.remark || 'no elements');
    return json.elements;
  };
  const elements = await new Promise((resolve) => {
    let next = 0; let open = 0;
    const begin = () => {
      if (next === OVERPASS_URLS.length) { if (!open) resolve(null); return; }
      const url = OVERPASS_URLS[next];
      next += 1; open += 1;
      let waiting = true;
      const goOn = () => { if (waiting && !stop.signal.aborted) { waiting = false; begin(); } };
      // No answer yet: a slow server, or no internet at all
      const timer = setTimeout(async () => { if (await reachable()) goOn(); else if (waiting) stop.abort(new OfflineError()); }, PATIENCE_MS);
      const answered = () => { waiting = false; clearTimeout(timer); };
      one(url, answered).then(resolve, (e) => {
        clearTimeout(timer);
        open -= 1;
        if (signal.aborted || stop.signal.aborted || e.name === 'OfflineError') { resolve(null); return; }
        errors.push(`${new URL(url).hostname}: ${e.message}`);
        if (waiting) goOn(); else if (!open) { waiting = true; goOn(); }
      });
    };
    begin();
  });
  stop.abort();
  signal.throwIfAborted();
  if (!elements) throw new Error(errors.join('; '));
  return elements;
}

// Car parks open to everyone around a point: [[lat, lon]]
export async function loadParking([lat, lon], radiusM, signal) {
  const query = `[out:json][timeout:60];nwr["amenity"="parking"]["access"!~"^(private|no|customers|permit)$"](around:${Math.round(radiusM + 500)},${lat.toFixed(5)},${lon.toFixed(5)});out center qt;`;
  return (await ask(query, signal, () => {})).map((el) => [el.lat ?? el.center?.lat, el.lon ?? el.center?.lon]).filter((p) => p.every(Number.isFinite));
}

// The free servers are often busy for a moment: wait longer after each failure, then try the same part again
const WAITS_S = [10, 20, 40];
export async function askPatiently(query, signal, onBytes, onWait) {
  for (let tries = 0; ; tries++) {
    try {
      return await ask(query, signal, onBytes);
    } catch (e) {
      if (signal.aborted) throw e;
      // Waiting only helps with busy servers
      if (!isOnline() || !(await reachable())) throw new OfflineError();
      if (tries === WAITS_S.length) throw e;
      for (let s = WAITS_S[tries]; s > 0; s--) {
        onWait(s);
        await new Promise((resolve) => { setTimeout(resolve, 1000); });
        signal.throwIfAborted();
      }
    }
  }
}

// Loads what is missing of `cells`. have: Map cell -> detail already loaded (updated here, part by part, so the next
// try goes on after the last part that came in). An error carries { done, parts }.
// surveyed: Set of the cells whose towns, industry and power lines are known (updated here too). Maps stored on this device
// before "Wild route" came lack them. survey: load such cells again, when there is a connection
export async function loadCells(cells, have, addElements, signal, onProgress, surveyed = new Set(), survey = false) {
  const again = survey && isOnline();
  const lacks = ([k, d]) => have.get(k) !== d && have.get(k) !== 'full';
  const missingNow = () => new Map([...cells].filter((x) => lacks(x) || (again && !surveyed.has(x[0]))));
  // First what is stored on this device for use offline
  const takeStored = (maxAge) => readCells([...missingNow().keys()], maxAge, (k, elements, wild) => { addElements(elements); have.set(k, 'full'); if (wild) surveyed.add(k); });
  await takeStored(isOnline() ? FRESH_MS : Infinity);
  signal.throwIfAborted();
  const requests = requestsFor(missingNow());
  let before = 0;
  for (let i = 0; i < requests.length; i++) {
    const { box, cells: keys, detail } = requests[i];
    let size = 0;
    const at = { part: i + 1, parts: requests.length };
    const tell = (n) => { size = n; onProgress({ stage: 'load', ...at, mb: (before + size) / 1e6 }); };
    tell(0);
    try {
      addElements(await askPatiently(networkQuery(box, detail), signal, tell, (seconds) => onProgress({ stage: 'wait', ...at, seconds })));
    } catch (e) {
      if (signal.aborted) throw e;
      // Older paths are better than none
      await takeStored(Infinity);
      if (![...cells].some(lacks)) return true;
      Object.assign(e, { done: i, parts: requests.length });
      throw e;
    }
    before += size;
    keys.forEach((k) => { have.set(k, detail); surveyed.add(k); });
  }
  return requests.length > 0;
}

export const boxesOf = (cells) => [...cells.keys()].map((k) => cellBox(...k.split('/').map(Number)));
