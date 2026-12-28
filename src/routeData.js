// Which map area a planned route needs, and loading it from OpenStreetMap through the Overpass API (#107).
// The map is loaded in small cells that are kept, so changing the plan loads only what is new.
// There is no limit on the length of a route: a very large area is loaded without its smallest streets.

import { OVERPASS_URLS } from './water.js';
import { metres } from './router.js';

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
// req: { type: 'loop' | 'direct', start, finish, maxKm }
export function cellsFor(req, widen = 1) {
  const ends = req.type === 'direct' ? [req.start, req.finish] : [req.start];
  const [a, b] = [ends[0], ends[ends.length - 1]];
  const direct = metres(...a, ...b);
  // Loop: the far corners are at about a quarter of its length. A to B: a band around the straight line.
  const radius = (req.type === 'direct' ? Math.min(10000, Math.max(2500, direct * 0.2)) : req.maxKm * 1000 * 0.3 + 1000) * widen;
  const dLat = radius / 111195;
  const dLon = dLat / Math.cos((Math.max(Math.abs(a[0]), Math.abs(b[0])) * Math.PI) / 180);
  const cells = [];
  const half = metres(a[0], a[1], a[0] + CELL / 2, a[1] + CELL / 2); // half a cell's diagonal
  for (let y = Math.floor((Math.min(a[0], b[0]) - dLat) / CELL); y <= Math.floor((Math.max(a[0], b[0]) + dLat) / CELL); y++) {
    for (let x = Math.floor((Math.min(a[1], b[1]) - dLon) / CELL); x <= Math.floor((Math.max(a[1], b[1]) + dLon) / CELL); x++) {
      const mid = [(y + 0.5) * CELL, (x + 0.5) * CELL];
      if (offLine(mid, a, b) > radius + half) continue;
      const near = ends.some((p) => metres(...p, ...mid) < NEAR_M + half);
      cells.push([`${y}/${x}`, near]);
    }
  }
  return new Map(cells.map(([key, near]) => [key, near || cells.length <= FULL_CELLS ? 'full' : 'rough']));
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
    + `(way["landuse"="military"]${b};way["military"]${b};relation["landuse"="military"]${b};relation["military"]${b};);out geom qt;`;
}

// One request, trying each server in turn. onBytes(n): bytes received so far
async function ask(query, signal, onBytes) {
  const errors = [];
  for (const url of OVERPASS_URLS) {
    if (signal.aborted) break;
    try {
      const res = await fetch(url, { method: 'POST', body: new URLSearchParams({ data: query }), signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const chunks = [];
      let n = 0;
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        n += value.length;
        onBytes(n);
      }
      const json = JSON.parse(await new Blob(chunks).text());
      // A remark about an error means the answer is cut short: paths would be missing without a sign of it
      if (!Array.isArray(json.elements) || /error/i.test(json.remark || '')) throw new Error(json.remark || 'no elements');
      return json.elements;
    } catch (e) {
      if (signal.aborted) throw e;
      errors.push(`${new URL(url).hostname}: ${e.message}`);
    }
  }
  signal.throwIfAborted();
  throw new Error(errors.join('; '));
}

// Loads what is missing of `cells`. have: Map cell -> detail already loaded (updated here).
export async function loadCells(cells, have, addElements, signal, onProgress) {
  const missing = new Map([...cells].filter(([k, d]) => have.get(k) !== d && have.get(k) !== 'full'));
  const requests = requestsFor(missing);
  let before = 0;
  for (let i = 0; i < requests.length; i++) {
    const { box, cells: keys, detail } = requests[i];
    let size = 0;
    const tell = (n) => { size = n; onProgress({ stage: 'load', part: i + 1, parts: requests.length, mb: (before + size) / 1e6 }); };
    tell(0);
    addElements(await ask(networkQuery(box, detail), signal, tell));
    before += size;
    keys.forEach((k) => have.set(k, detail));
  }
  return requests.length > 0;
}

export const boxesOf = (cells) => [...cells.keys()].map((k) => cellBox(...k.split('/').map(Number)));
