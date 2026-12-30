// What kind of way a trail runs on: footpath, dirt road or paved. Found by laying the trail over the ways of
// OpenStreetMap on this device. No network access in here.

export const KINDS = ['path', 'track', 'paved'];
export const UNKNOWN = -1;

const PAVED = /^(asphalt|paved|concrete|paving_stones|sett|cobblestone|unhewn_cobblestone|bricks|metal|chipseal)/;
const SOFT = /^(unpaved|dirt|ground|gravel|fine_gravel|compacted|earth|rock|stone|sand|grass|pebblestone|mud|soil|woodchips)/;
const NARROW = /^(path|bridleway|footway|steps|cycleway|via_ferrata)$/;
const NOT_WALKED = /^(construction|proposed|raceway|abandoned|razed|platform|elevator|corridor|motorway|motorway_link)$/;

// Index in KINDS, or UNKNOWN. marked: the way is part of a marked hiking trail
export function kindOfWay(tags, marked = false) {
  const h = tags?.highway;
  if (!h || NOT_WALKED.test(h)) return UNKNOWN;
  const s = tags.surface || '';
  if (PAVED.test(s)) return 2;
  if (NARROW.test(h)) return SOFT.test(s) || h === 'path' || h === 'bridleway' || h === 'via_ferrata' || marked ? 0 : 2;
  if (h === 'track') return tags.tracktype === 'grade1' && !SOFT.test(s) ? 2 : 1;
  return SOFT.test(s) ? 1 : 2;
}

const M_PER_DEG = 111195;
const CELL_M = 50;
const REACH_M = 30; // a way farther off than this is another way
const GPS_M = 8; // how far a recorded or drawn line usually is from the way
const TURN_COS = Math.cos((40 * Math.PI) / 180);
const SWITCH = 6; // the price of changing from one kind to another: keeps a trail beside a road from jumping
const LOST = 0.5 * (20 / GPS_M) ** 2; // price of being on no mapped way: about that of one 20 m off
const CLEAR = 3; // from this difference in price on, a place is clearly on one kind

// Index of the ways: { ways: [{ tags, line: [[lat, lon]], marked }] } near a latitude
export function indexWays(ways, lat0) {
  const cos = Math.cos((lat0 * Math.PI) / 180);
  const segs = [];
  const grid = new Map();
  for (const w of ways) {
    const kind = kindOfWay(w.tags, w.marked);
    if (kind === UNKNOWN) continue;
    for (let i = 1; i < w.line.length; i++) {
      const ax = w.line[i - 1][1] * cos * M_PER_DEG; const ay = w.line[i - 1][0] * M_PER_DEG;
      const bx = w.line[i][1] * cos * M_PER_DEG; const by = w.line[i][0] * M_PER_DEG;
      const l = Math.hypot(bx - ax, by - ay);
      if (!(l > 0)) continue;
      const id = segs.push({ ax, ay, ux: (bx - ax) / l, uy: (by - ay) / l, l, kind }) - 1;
      const n = Math.ceil(l / (CELL_M / 2));
      let last = null;
      for (let k = 0; k <= n; k++) {
        const key = `${Math.floor((ax + ((bx - ax) * k) / n) / CELL_M)},${Math.floor((ay + ((by - ay) * k) / n) / CELL_M)}`;
        if (key === last) continue;
        last = key;
        if (grid.has(key)) grid.get(key).push(id); else grid.set(key, [id]);
      }
    }
  }
  return { cos, segs, grid };
}

// How far the nearest way of each kind is from a place, for a walker going in direction (ux, uy): [m, m, m]
function offsets({ segs, grid }, x, y, ux, uy) {
  const off = [Infinity, Infinity, Infinity];
  const cx = Math.floor(x / CELL_M); const cy = Math.floor(y / CELL_M);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    for (const id of grid.get(`${cx + i},${cy + j}`) ?? []) {
      const s = segs[id];
      if ((ux || uy) && Math.abs(s.ux * ux + s.uy * uy) < TURN_COS) continue;
      const f = Math.max(0, Math.min(s.l, (x - s.ax) * s.ux + (y - s.ay) * s.uy));
      const d = Math.hypot(x - s.ax - f * s.ux, y - s.ay - f * s.uy);
      if (d <= REACH_M && d < off[s.kind]) off[s.kind] = d;
    }
  }
  return off;
}

// The kind of way of each piece of a trail. points: [{ lat, lon, segment }]; index: from indexWays.
// Returns { kinds: for the line from point i to i + 1 its index in KINDS, or UNKNOWN; clear: whether it can hardly be another kind }
export function matchKinds(points, index) {
  const n = Math.max(0, points.length - 1);
  const kinds = new Int8Array(n).fill(UNKNOWN);
  const clear = new Uint8Array(n);
  if (!n) return { kinds, clear };
  const xy = points.map((p) => [p.lon * index.cos * M_PER_DEG, p.lat * M_PER_DEG]);
  const S = 4; // the three kinds, and on no mapped way
  let cost = new Float64Array(S);
  const from = new Uint8Array(n * S);
  const price = new Float64Array(n * S);
  for (let i = 0; i < n; i++) {
    const [ax, ay] = xy[i]; const [bx, by] = xy[i + 1];
    const l = Math.hypot(bx - ax, by - ay);
    // The direction over at least 20 m, so that the shaking of a recorded line does not count
    let a = i; let b = i + 1;
    while (b < n && b - i < 15 && Math.hypot(xy[b][0] - ax, xy[b][1] - ay) < 15) b++;
    while (a > 0 && i - a < 15 && Math.hypot(xy[a][0] - bx, xy[a][1] - by) < 15) a--;
    const dl = Math.hypot(xy[b][0] - xy[a][0], xy[b][1] - xy[a][1]);
    const [ux, uy] = dl > 5 ? [(xy[b][0] - xy[a][0]) / dl, (xy[b][1] - xy[a][1]) / dl] : [0, 0];
    const parts = Math.max(1, Math.min(20, Math.ceil(l / 20)));
    const weight = Math.min(l, 400) / 20; // the price is per 20 m walked
    const sum = [0, 0, 0];
    for (let k = 0; k < parts; k++) {
      const f = (k + 0.5) / parts;
      offsets(index, ax + f * (bx - ax), ay + f * (by - ay), ux, uy)
        .forEach((d, q) => { sum[q] += (Math.min(d, 2 * REACH_M) / GPS_M) ** 2 / 2; });
    }
    const next = new Float64Array(S);
    const cheapest = cost.indexOf(Math.min(...cost));
    for (let q = 0; q < S; q++) {
      const p = q < 3 ? sum[q] / parts : LOST;
      price[i * S + q] = p;
      const stay = cost[q]; const move = cost[cheapest] + SWITCH;
      from[i * S + q] = stay <= move ? q : cheapest;
      next[q] = Math.min(stay, move) + p * weight;
    }
    cost = next;
  }
  let q = cost.indexOf(Math.min(...cost));
  for (let i = n - 1; i >= 0; i--) {
    kinds[i] = q < 3 ? q : UNKNOWN;
    const own = price[i * S + q];
    clear[i] = q < 3 && [0, 1, 2].every((o) => o === q || price[i * S + o] - own >= CLEAR) ? 1 : 0;
    q = from[i * S + q];
  }
  return { kinds, clear };
}

// The ways in the elements of an Overpass answer, with their lines: for indexWays
export function waysOf(elements) {
  const at = new Map();
  const marked = new Set();
  for (const el of elements) {
    if (el.type === 'node' && !at.has(el.id)) at.set(el.id, [el.lat, el.lon]);
    if (el.type === 'relation' && /^(hiking|foot)$/.test(el.tags?.route || '')) for (const m of el.members ?? []) if (m.type === 'way') marked.add(m.ref);
  }
  const ways = new Map();
  for (const el of elements) {
    if (el.type !== 'way' || !el.tags?.highway || ways.has(el.id)) continue;
    const line = el.geometry ? el.geometry.filter(Boolean).map((p) => [p.lat, p.lon]) : (el.nodes ?? []).map((id) => at.get(id)).filter(Boolean);
    if (line.length > 1) ways.set(el.id, { tags: el.tags, line, marked: marked.has(el.id) });
  }
  return [...ways.values()];
}
