// "Wild route": where the map is loud (towns, main roads, industry, power lines), so that the route search can keep away
// from it and tell how quiet a route is. Pure calculation, no network access.

export const TOWN = 1; export const MAIN = 2; export const INDUSTRY = 4; export const POWER = 8;
export const ALL_LOUD = TOWN | MAIN | INDUSTRY | POWER;

// The stops of the slider. mask: what is avoided
export const WILD = [
  { label: 'Off', text: 'Towns and main roads do not matter for the search.' },
  { label: 'Avoid towns', text: 'Goes around towns and villages.', mask: TOWN },
  { label: 'Also main roads and industry', text: 'Goes around towns, villages, main roads, industrial areas and quarries.', mask: TOWN | MAIN | INDUSTRY },
  { label: 'Wildest', text: 'Goes around towns, villages, main roads, industrial areas, quarries and high-voltage power lines.', mask: ALL_LOUD },
];
// The stops of "Accepted detour": how much longer than without "Wild route" a route may become, in %
export const DETOURS = [[10, '+10 %'], [25, '+25 %'], [50, '+50 %'], [100, '+100 %'], ['any', 'Any length']];
export const DETOUR = 50;
export const longestShare = (req) => (req.detour === 'any' ? Infinity : 1 + (req.detour ?? DETOUR) / 100);
// Within that, how many metres of detour one metre is worth: in a town, and in another loud place
export const TOWN_RATE = 50; export const LOUD_RATE = 10;
export const wildLevel = (req) => (req.wild > 0 ? WILD[Math.min(req.wild, WILD.length - 1)] : null);

export const NEAR_M = 100; // this near to a main road, an industrial area or a power line it is not quiet

// What an area of the map is, by its tags: TOWN, INDUSTRY or 0
export function loudArea(t) {
  if (/^(residential|commercial|retail)$/.test(t.landuse || '')) return TOWN;
  if (/^(industrial|quarry|landfill)$/.test(t.landuse || '') || /^(plant|substation)$/.test(t.power || '')) return INDUSTRY;
  if (/^(city|town|village|hamlet|suburb|quarter|neighbourhood)$/.test(t.place || '') && t.boundary !== 'administrative') return TOWN;
  return 0;
}
export const isPowerLine = (t) => t.power === 'line';
// Names of towns: places on the map with how far (metres) their name reaches
const REACH = { city: 6000, town: 3500, village: 1500, hamlet: 1000, suburb: 1200 };
export const isTownName = (t) => Boolean(REACH[t?.place] && (t['name:en'] || t.name));
export const townNameOf = (t) => ({ name: t['name:en'] || t.name, reach: REACH[t.place] });
export function townAt(store, [lat, lon], metres) {
  let best = null;
  for (const p of store.places.values()) {
    const off = metres(lat, lon, p.lat, p.lon) / p.reach;
    if (off <= 1 && (!best || off < best.off)) best = { off, name: p.name };
  }
  return best?.name ?? null;
}
const isStreet = (t) => /^(residential|living_street)$/.test(t.highway || '');
const isMainRoad = (t) => /^(motorway|trunk|primary|secondary)(_link)?$/.test(t.highway || '') && !(t.tunnel && t.tunnel !== 'no');

// The part of the Overpass query that loads it. b: the box filter
export const loudQuery = (b) => {
  const areas = ['["landuse"~"^(residential|commercial|retail|industrial|quarry|landfill)$"]', '["place"~"^(city|town|village|hamlet|suburb|quarter|neighbourhood)$"]["boundary"!="administrative"]'];
  return `(${areas.map((x) => `way${x}${b};relation${x}${b};`).join('')}way["power"~"^(line|plant|substation)$"]${b};node["place"~"^(city|town|village|hamlet|suburb)$"]["name"]${b};);out geom qt;`;
};

// ---------- The loud places as a grid ----------

const STEP = 0.0002; // degrees: squares of about 22 m by 19 m in Israel
const TILE = 128; // squares on each side of one part of the grid; only parts with something in them are kept
const M_PER_DEG = 111195;
const RAD = Math.PI / 180;

function createGrid() {
  const tiles = new Map();
  let lastKey = null; let last = null;
  const tileAt = (y, x, make) => {
    const key = Math.floor(y / TILE) * 100000 + Math.floor(x / TILE);
    if (key !== lastKey || (!last && make)) {
      lastKey = key;
      last = tiles.get(key) ?? null;
      if (!last && make) { last = new Uint8Array(TILE * TILE); tiles.set(key, last); }
    }
    return last;
  };
  const place = (y, x) => (y - Math.floor(y / TILE) * TILE) * TILE + x - Math.floor(x / TILE) * TILE;
  return {
    mark: (y, x, bit) => { tileAt(y, x, true)[place(y, x)] |= bit; },
    at: (lat, lon) => { const y = Math.floor(lat / STEP); const x = Math.floor(lon / STEP); return tileAt(y, x, false)?.[place(y, x)] ?? 0; },
  };
}

// Marks everything within `reach` metres of the line a-b; reach 0: only the squares it runs through
function markLine(grid, aLat, aLon, bLat, bLon, reach, bit) {
  const cos = Math.cos(aLat * RAD);
  const length = Math.hypot((bLon - aLon) * cos, bLat - aLat) * M_PER_DEG;
  const n = Math.max(1, Math.ceil(length / (reach ? reach * 0.5 : 8)));
  const dy = Math.ceil(reach / M_PER_DEG / STEP);
  const dx = Math.ceil(reach / M_PER_DEG / STEP / cos);
  for (let k = 0; k <= n; k++) {
    const lat = aLat + ((bLat - aLat) * k) / n; const lon = aLon + ((bLon - aLon) * k) / n;
    const y = Math.floor(lat / STEP); const x = Math.floor(lon / STEP);
    if (!reach) { grid.mark(y, x, bit); continue; }
    for (let j = y - dy; j <= y + dy; j++) {
      for (let i = x - dx; i <= x + dx; i++) {
        if (Math.hypot(((i + 0.5) * STEP - lon) * cos, (j + 0.5) * STEP - lat) * M_PER_DEG <= reach) grid.mark(j, i, bit);
      }
    }
  }
}

// Marks the inside of an outline given as lines [aLat, aLon, bLat, bLon, ...] in any order. Even-odd rule: holes stay free
function markArea(grid, segs, bit) {
  const rows = new Map();
  for (let k = 0; k < segs.length; k += 4) {
    const [aLat, aLon, bLat, bLon] = [segs[k], segs[k + 1], segs[k + 2], segs[k + 3]];
    const lo = Math.min(aLat, bLat); const hi = Math.max(aLat, bLat);
    for (let y = Math.ceil(lo / STEP - 0.5); (y + 0.5) * STEP < hi; y++) {
      const lon = aLon + ((bLon - aLon) * ((y + 0.5) * STEP - aLat)) / (bLat - aLat);
      if (rows.has(y)) rows.get(y).push(lon); else rows.set(y, [lon]);
    }
  }
  for (const [y, lons] of rows) {
    lons.sort((a, b) => a - b);
    for (let i = 1; i < lons.length; i += 2) for (let x = Math.ceil(lons[i - 1] / STEP - 0.5); (x + 0.5) * STEP < lons[i]; x++) grid.mark(y, x, bit);
  }
}

// What is loud at a place: a function (lat, lon) -> TOWN | MAIN | INDUSTRY | POWER, 0 = quiet. Worked out when first asked
export function loudness(store) {
  let grid = null;
  const make = () => {
    grid = createGrid();
    for (const { segs, kind } of store.loud.values()) {
      markArea(grid, segs, kind);
      if (kind === INDUSTRY) for (let k = 0; k < segs.length; k += 4) markLine(grid, segs[k], segs[k + 1], segs[k + 2], segs[k + 3], NEAR_M, INDUSTRY);
    }
    const line = (pts, reach, bit) => { for (let k = 1; k < pts.length; k++) markLine(grid, pts[k - 1].lat, pts[k - 1].lon, pts[k].lat, pts[k].lon, reach, bit); };
    for (const pts of store.power.values()) line(pts, NEAR_M, POWER);
    for (const { tags, line: pts } of store.barred.values()) if (isMainRoad(tags)) line(pts, NEAR_M, MAIN);
    // Many villages have no outline on the map, but their streets have
    for (const { tags, nodes } of store.ways.values()) {
      const [reach, bit] = isMainRoad(tags) ? [NEAR_M, MAIN] : isStreet(tags) ? [0, TOWN] : [0, 0];
      if (!bit) continue;
      for (let k = 1; k < nodes.length; k++) markLine(grid, store.lat[nodes[k - 1]], store.lon[nodes[k - 1]], store.lat[nodes[k]], store.lon[nodes[k]], reach, bit);
    }
  };
  return (lat, lon) => { if (!grid) make(); return grid.at(lat, lon); };
}

// ---------- Ways and routes ----------

const SAMPLE_M = 20;
// Calls fn(metres, lat, lon) for each short piece of the line a-b
function pieces(aLat, aLon, bLat, bLon, length, fn) {
  const n = Math.max(1, Math.ceil(length / SAMPLE_M));
  for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; fn(length / n, aLat + f * (bLat - aLat), aLon + f * (bLon - aLon)); }
}

// Loud metres of every edge of a network. mask: which kinds count
const known = new WeakMap(); // network -> { [mask]: metres }
export function loudEdges(g, mask) {
  if (!known.has(g)) known.set(g, {});
  const all = known.get(g);
  if (all[mask]) return all[mask];
  const out = new Float32Array(g.nE);
  for (let e = 0; e < g.nE; e++) {
    const { nodes, cum } = g.ways[g.eWay[e]];
    let sum = 0;
    for (let k = g.eA[e]; k < g.eB[e]; k++) {
      const i = nodes[k]; const j = nodes[k + 1];
      pieces(g.lat[i], g.lon[i], g.lat[j], g.lon[j], cum[k + 1] - cum[k], (m, lat, lon) => { if (g.loudAt(lat, lon) & mask) sum += m; });
    }
    out[e] = sum;
  }
  all[mask] = out;
  return out;
}

const alongLine = (line, fn) => {
  for (let i = 1; i < line.length; i++) pieces(line[i - 1].lat, line[i - 1].lon, line[i].lat, line[i].lon, line[i].m - line[i - 1].m, fn);
};
// Metres of a line [{ lat, lon, m }] by what is loud there: index = TOWN | MAIN | ..., so [0] is the quiet part
export function loudAlong(g, line) {
  const out = new Array(ALL_LOUD + 1).fill(0);
  alongLine(line, (m, lat, lon) => { out[g.loudAt(lat, lon)] += m; });
  return out;
}
export const loudMetres = (byKind, mask) => byKind.reduce((sum, m, kind) => sum + (kind & mask ? m : 0), 0);

// The stretches of a line [{ lat, lon, m }] through towns: [{ lo, hi (metres along the line), m (metres in the town), at
// (a place in the middle), own (the person set a point there: the route has to get into and out of it) }]
const OWN_M = 150; // so near to a point, the town around the route is that of the point
const GAP_M = 100; // a shorter quiet stretch, such as a park, does not end a town
export function townStretches(g, line, points, metres) {
  const out = [];
  let run = null;
  let along = 0;
  const end = () => {
    if (run) { const { spots, ...x } = run; out.push({ ...x, at: spots[Math.floor(spots.length / 2)] }); }
    run = null;
  };
  alongLine(line, (m, lat, lon) => {
    if (g.loudAt(lat, lon) & TOWN) {
      run ??= { lo: along, hi: along, m: 0, own: false, spots: [] };
      run.m += m;
      run.hi = along + m;
      run.spots.push([lat, lon]);
      if (!run.own && points.some((p) => metres(lat, lon, ...p) <= OWN_M)) run.own = true;
    } else if (run && along + m - run.hi > GAP_M) end();
    along += m;
  });
  end();
  return out;
}

// What a route says about it, and the same for a route that nothing is known about
const UNKNOWN = { quiet: null, townM: null, ownTownM: null, mainM: null, industryM: null, powerM: null, towns: [] };
export const withoutLoud = (route) => ({ ...route, ...UNKNOWN });
// line: [{ lat, lon, m }], own: the points set by the person
export function wildFigures(g, line, own, metres) {
  const byKind = loudAlong(g, line);
  const total = byKind.reduce((sum, m) => sum + m, 0);
  return {
    quiet: total > 0 ? byKind[0] / total : 1, townM: loudMetres(byKind, TOWN), ownTownM: townStretches(g, line, own, metres).reduce((sum, x) => sum + (x.own ? x.m : 0), 0),
    mainM: loudMetres(byKind, MAIN), industryM: loudMetres(byKind, INDUSTRY), powerM: loudMetres(byKind, POWER),
  };
}
