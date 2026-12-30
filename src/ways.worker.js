// Background worker that finds the kinds of way (footpath, dirt road, paved) along the trail of a file, for the time.
// Apart from the planner's worker, so that a route can be planned meanwhile.
// Messages in: { points: [{ lat, lon, segment, distance }] } and { connection: state }.
// Messages out: { ways } (see surface.js) or { error }.

import { isOnline, setConnection } from './connection.js';
import { CELL, askPatiently } from './routeData.js';
import { readCells } from './offlineArea.js';
import { UNKNOWN, indexWays, matchKinds, partsOfKinds, waysOf } from './surface.js';

const BOX = 0.025; // degrees, about 2.5 km: small areas along the trail
const BOXES_AT_ONCE = 20;
const NEAR = 40 / 111195; // paths this near to the trail count

// The squares of a grid that a trail runs through, with a small margin
function squares(points, size) {
  const out = new Set();
  for (const { lat, lon } of points) {
    const dx = NEAR / Math.cos((lat * Math.PI) / 180);
    for (const y of [-NEAR, NEAR]) for (const x of [-dx, dx]) out.add(`${Math.floor((lat + y) / size)}/${Math.floor((lon + x) / size)}`);
  }
  return [...out];
}

onmessage = async ({ data: { points, connection } }) => {
  if (connection) { setConnection(connection); return; }
  try {
    // First the paths stored for use offline
    const elements = [];
    const stored = new Set();
    await readCells(squares(points, CELL), Infinity, (k, els) => { stored.add(k); for (const el of els) elements.push(el); });
    const missing = squares(points, BOX).map((k) => k.split('/').map(Number))
      .filter(([y, x]) => !stored.has(`${Math.floor(((y + 0.5) * BOX) / CELL)}/${Math.floor(((x + 0.5) * BOX) / CELL)}`));
    if (missing.length && !isOnline()) throw new Error('offline');
    for (let i = 0; i < missing.length; i += BOXES_AT_ONCE) {
      const boxes = missing.slice(i, i + BOXES_AT_ONCE).map(([y, x]) => [y * BOX, x * BOX, (y + 1) * BOX, (x + 1) * BOX].map((v) => v.toFixed(4)).join(','));
      // Marked trails tell a footpath from a pavement, where the map gives no surface
      const query = `[out:json][timeout:140];(${boxes.map((b) => `way["highway"](${b});`).join('')})->.w;.w out tags geom qt;`
        + 'way.w["highway"~"^(footway|steps|cycleway)$"][!"surface"]->.f;relation(bw.f)["route"~"^(hiking|foot)$"];out body qt;';
      for (const el of await askPatiently(query, new AbortController().signal, () => {}, () => {})) elements.push(el);
    }
    const { kinds } = matchKinds(points, indexWays(waysOf(elements), points[0].lat));
    // The gap between two pieces of a trail has no way
    points.forEach((p, i) => { if (i > 0 && p.segment !== points[i - 1].segment) kinds[i - 1] = UNKNOWN; });
    postMessage({ ways: partsOfKinds(points, kinds) });
  } catch (e) {
    postMessage({ error: e?.message ?? 'load' });
  }
};
