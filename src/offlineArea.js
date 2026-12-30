// Paths and heights around a plan, kept on this device so that its route can be changed without a connection.
// The map is kept cell by cell (the cells of routeData.js) and the heights tile by tile (those of elevation.js), so
// plans near each other share them. Used by the workers and by the screen. A database of its own: those of the plans
// (savedPlans.js) must stay as they are.

const DB = 'hike-planner-offline';
const CELLS = 'cells'; // "y/x" -> { at, data: compressed Overpass elements, wild: whether towns, industry and power lines are among them }
const HEIGHTS = 'heights'; // "x/y" -> { at, data: the picture of the tile }
const AREAS = 'areas'; // { id: the plan's, at, done, cells: [key], heights: [key], bytes, ... }

export const AREA_KM = 4; // on each side of the route
// With a connection, older paths than this are loaded again instead; without one every age is good
export const FRESH_MS = 90 * 86400000;

let opened = null;
function openDb() {
  opened ??= new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') { reject(new Error('No IndexedDB')); return; }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore(CELLS);
      req.result.createObjectStore(HEIGHTS);
      req.result.createObjectStore(AREAS, { keyPath: 'id' });
    };
    req.onsuccess = () => {
      const db = req.result;
      const forget = () => { opened = null; };
      db.onversionchange = () => { db.close(); forget(); };
      db.onclose = forget;
      resolve(db);
    };
    req.onerror = () => reject(req.error);
  }).catch((e) => { opened = null; throw e; });
  return opened;
}

// fn gets the store and returns a request, or an array of them; resolves with their results once all is written
async function run(store, mode, fn) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const made = fn(tx.objectStore(store));
    tx.oncomplete = () => resolve(Array.isArray(made) ? made.map((r) => r.result) : made?.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('Not stored'));
  });
}

const through = async (blob, transform) => new Response(blob.stream().pipeThrough(transform)).arrayBuffer();
const squeeze = (x) => through(new Blob([JSON.stringify(x)]), new CompressionStream('gzip'));
const unsqueeze = async (data) => JSON.parse(await new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('gzip'))).text());

// ---------- Paths ----------

// Shares the elements of one Overpass answer out over map cells: Map key -> elements. Each cell stands on its own: it
// has every way that touches it, whole and with all its points, so cells can be read back in any combination.
export function splitByCell(elements, keys, cellSize) {
  const out = new Map(keys.map((k) => [k, { ways: [], nodes: new Set(), others: [] }]));
  const at = new Map(); // node id -> its first element, which has the position
  for (const el of elements) if (el.type === 'node' && !at.has(el.id)) at.set(el.id, el);
  const cellsOf = (points) => {
    let s = Infinity; let w = Infinity; let n = -Infinity; let e = -Infinity;
    for (const p of points) {
      if (!p) continue;
      s = Math.min(s, p.lat); n = Math.max(n, p.lat); w = Math.min(w, p.lon); e = Math.max(e, p.lon);
    }
    const found = [];
    if (s === Infinity) return found;
    for (const [k, cell] of out) {
      const [y, x] = k.split('/').map(Number);
      if (y * cellSize <= n && (y + 1) * cellSize >= s && x * cellSize <= e && (x + 1) * cellSize >= w) found.push(cell);
    }
    return found;
  };
  const cellsOfWay = new Map();
  for (const el of elements) {
    if (el.type === 'way' && el.nodes && el.tags?.highway) {
      const cells = cellsOf(el.geometry ?? el.nodes.map((id) => at.get(id))); // with a geometry: closed to walkers
      cellsOfWay.set(el.id, cells);
      for (const c of cells) { c.ways.push(el); el.nodes.forEach((id) => c.nodes.add(id)); }
    }
  }
  for (const el of elements) {
    if (el.type === 'relation' && el.tags?.route) {
      // A marked trail goes with the ways it runs over
      const cells = new Set((el.members ?? []).flatMap((m) => (m.type === 'way' ? cellsOfWay.get(m.ref) ?? [] : [])));
      for (const c of cells) c.others.push(el);
    } else if (el.type === 'relation' || (el.type === 'way' && !el.tags?.highway)) {
      // A closed area; it can surround a cell without any of its corners in it
      for (const c of cellsOf(el.type === 'way' ? el.geometry ?? [] : (el.members ?? []).flatMap((m) => m.geometry ?? []))) c.others.push(el);
    }
  }
  // Points come twice when they have a barrier: once with the position, once with the tags
  const result = new Map(keys.map((k) => [k, []]));
  // The name of a town belongs to no way
  for (const el of elements) if (el.type === 'node' && el.tags?.place) for (const c of cellsOf([el])) c.others.push(el);
  for (const el of elements) if (el.type === 'node') for (const [k, c] of out) if (c.nodes.has(el.id)) result.get(k).push(el);
  for (const [k, c] of out) result.get(k).push(...c.ways, ...c.others);
  return result;
}

export async function storeCells(parts) {
  const packed = await Promise.all([...parts].map(async ([k, elements]) => [k, await squeeze(elements)]));
  await run(CELLS, 'readwrite', (s) => packed.map(([k, data]) => s.put({ at: Date.now(), data, wild: true }, k)));
}

// The records of these keys that are stored, a few at a time: together they can be large. take(key, record)
const AT_ONCE = 8;
async function eachOf(store, keys, take) {
  for (let i = 0; i < keys.length; i += AT_ONCE) {
    const some = keys.slice(i, i + AT_ONCE);
    const found = await run(store, 'readonly', (s) => some.map((k) => s.get(k)));
    for (const [j, x] of found.entries()) if (x) await take(some[j], x);
  }
}

// Calls use(key, elements, wild) for each of these cells that is stored and not older than maxAge. Without a store: none
export const readCells = (keys, maxAge, use) => eachOf(CELLS, keys, async (k, x) => {
  if (Date.now() - x.at > maxAge) return;
  const elements = await unsqueeze(x.data).catch(() => null);
  if (elements) use(k, elements, Boolean(x.wild));
}).catch(() => {});

async function storedKeys(store, keys, maxAge = Infinity) {
  const out = new Map();
  await eachOf(store, keys, (k, x) => { if (Date.now() - x.at <= maxAge) out.set(k, x.data.byteLength); });
  return out;
}
// Which of these are stored: Map key -> bytes
export const storedCells = (keys, maxAge) => storedKeys(CELLS, keys, maxAge).catch(() => new Map());
export const storedHeights = (keys) => storedKeys(HEIGHTS, keys).catch(() => new Map());

// ---------- Heights ----------

export const storeHeight = (key, data) => run(HEIGHTS, 'readwrite', (s) => s.put({ at: Date.now(), data }, key));
// The picture of a height tile, or null
export const readHeight = (key) => run(HEIGHTS, 'readonly', (s) => s.get(key)).then((x) => x?.data ?? null, () => null);

// ---------- Which plans are available offline ----------

export const listAreas = () => run(AREAS, 'readonly', (s) => s.getAll()).catch(() => []);
export const storeArea = (area) => run(AREAS, 'readwrite', (s) => s.put(area));

// Lets go of a plan's area and of what no other area needs. keepCells: more cells to keep
export async function dropArea(id, keepCells = []) {
  const areas = await run(AREAS, 'readonly', (s) => s.getAll());
  const gone = areas.find((a) => a.id === id);
  if (!gone) return;
  const rest = areas.filter((a) => a.id !== id);
  const cells = new Set([...keepCells, ...rest.flatMap((a) => a.cells)]);
  const heights = new Set(rest.flatMap((a) => a.heights));
  // Kept cells without their heights would be of little use
  const keepHeights = gone.cells.some((k) => cells.has(k));
  await run(AREAS, 'readwrite', (s) => s.delete(id));
  await run(CELLS, 'readwrite', (s) => gone.cells.filter((k) => !cells.has(k)).map((k) => s.delete(k)));
  if (!keepHeights) await run(HEIGHTS, 'readwrite', (s) => gone.heights.filter((k) => !heights.has(k)).map((k) => s.delete(k)));
}
