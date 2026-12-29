// On-trail mode (#55): where the hiker is on the planned trail, how that compares with the plan,
// and the map tiles along the trail for offline use.

import { checkConnection, netFetch } from './connection.js';

const R_KM = 6371;
const toRad = (d) => (d * Math.PI) / 180;
const distKm = (aLat, aLon, bLat, bLon) => {
  const a = Math.sin(toRad(bLat - aLat) / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(toRad(bLon - aLon) / 2) ** 2;
  return 2 * R_KM * Math.asin(Math.sqrt(a));
};

// The trail point for a GPS position. Where the trail passes the same place twice (a loop's start and end,
// an out-and-back), the pass nearer to the last known km wins, so the position does not jump ahead or back.
// points: [{ lat, lon, distance (km) }]; lastKm: km of the previous fix or null.
// Returns { index, km, offM }.
export function trackOnTrail(points, lat, lon, lastKm = null) {
  const d = points.map((p) => distKm(lat, lon, p.lat, p.lon));
  let best = 0;
  d.forEach((v, i) => { if (v < d[best]) best = i; });
  const near = d[best] + 0.15;
  let pick = best;
  if (lastKm !== null) {
    // Nearness counts most; each km away from the last position costs like 20 m off the trail
    let score = Infinity;
    d.forEach((v, i) => {
      if (v > near) return;
      const sc = v + 0.02 * Math.abs(points[i].distance - lastKm);
      if (sc < score) { score = sc; pick = i; }
    });
  }
  return { index: pick, km: points[pick].distance, offM: d[pick] * 1000 };
}

// A position is only compared with the plan when it is this accurate and this near the trail (#100):
// a computer without GPS reports a guess from its internet connection, often 10 to 50 km off
export const ROUGH_ACC_M = 1000;
export const FAR_OFF_M = 1000;
export const comparable = (gps) => gps.acc <= ROUGH_ACC_M && gps.offM <= FAR_OFF_M;

// Hiking day of a trail point index; legs: [{ day, start, fromIndex, toIndex }]
export const legAt = (legs, index) => legs.find((l) => index < l.toIndex) ?? legs[legs.length - 1];

// Planned clock time (ms) at a trail point: the day's start plus the planned hiking time to the point.
// t: hours from the trail start at each point (trailProfile)
export function plannedAt(legs, t, index) {
  const leg = legAt(legs, index);
  if (!leg) return null;
  return leg.start.getTime() + (t[index] - t[leg.fromIndex]) * 3600000;
}

// Ahead of (+) or behind (-) the plan, in minutes, and what is left of the day and the next stop.
// stops: [{ atKm, atIndex, ... }] sorted or not; returns null without a position
export function compareWithPlan({ legs, t, index, km, now = Date.now(), water = [] }) {
  if (!legs.length || !t) return null;
  const leg = legAt(legs, index);
  const planned = plannedAt(legs, t, index);
  const hoursLeftToday = Math.max(0, t[leg.toIndex] - t[index]);
  // Before the hike or the day starts, the day's end is counted from its planned start, not from now
  const from = Math.max(now, leg.start.getTime());
  const next = water.filter((w) => w.atKm > km + 0.05).sort((a, b) => a.atKm - b.atKm)[0] ?? null;
  return {
    leg,
    planned,
    aheadMin: Math.round((planned - now) / 60000),
    hikeStart: legs[0].start,
    notStarted: now < legs[0].start.getTime(),
    beforeDayStart: now < leg.start.getTime() && index <= leg.fromIndex + 1,
    dayKmLeft: Math.max(0, leg.toKm - km),
    dayHoursLeft: hoursLeftToday,
    dayEta: from + hoursLeftToday * 3600000,
    next: next && { ...next, kmAway: next.atKm - km, hoursAway: Math.max(0, t[next.atIndex] - t[index]) },
  };
}

// ---------- Map tiles along the trail ----------
const tileX = (lon, z) => Math.floor(((lon + 180) / 360) * 2 ** z);
const tileY = (lat, z) => {
  const r = toRad(lat);
  return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * 2 ** z);
};

// Tiles that cover the trail and one tile around it, from zoom `minZ` to `maxZ`.
// The highest zooms are left out when the total would pass `max`. Returns [{ z, x, y }].
export function tilesAlongTrail(points, minZ = 12, maxZ = 16, max = 1500) {
  for (let top = maxZ; top >= minZ; top--) {
    const out = [];
    for (let z = minZ; z <= top; z++) {
      const seen = new Set();
      for (const p of points) {
        const x = tileX(p.lon, z);
        const y = tileY(p.lat, z);
        for (let dx = -1; dx <= 1; dx++) {
          for (let dy = -1; dy <= 1; dy++) {
            const k = `${x + dx}/${y + dy}`;
            if (!seen.has(k)) { seen.add(k); out.push({ z, x: x + dx, y: y + dy }); }
          }
        }
      }
    }
    if (out.length <= max || top === minZ) return out;
  }
  return [];
}

// Tile URL from a Leaflet template: {s} is the subdomain Leaflet picks for the tile (a, b or c),
// so a saved tile is the very one the map asks for
export const tileUrl = (template, { z, x, y }) => template
  .replace('{s}', 'abc'[Math.abs(x + y) % 3]).replace('{z}', z).replace('{x}', x).replace('{y}', y);

// Downloads tiles two at a time, so the tile server is not flooded; the service worker keeps them.
// Failed ones are tried again at the end. onProgress(done, total, failed); stops when signal aborts or the connection is lost.
export async function downloadTiles(tiles, template, onProgress, signal) {
  let done = 0;
  let failed = 0;
  let next = 0;
  let offline = false;
  const AGAIN_AFTER_MS = [2000, 5000];
  let list = tiles;
  let missed = [];
  const worker = async () => {
    while (next < list.length && !signal?.aborted && !offline) {
      const tile = list[next++];
      try {
        const res = await netFetch(tileUrl(template, tile), { mode: 'cors', signal });
        if (!res.ok) missed.push(tile); else if (list !== tiles) failed--;
      } catch (e) {
        if (e.name === 'AbortError') return;
        if (e.name === 'OfflineError' || !(await checkConnection())) { offline = true; return; }
        missed.push(tile);
      }
      if (list === tiles) done++;
      onProgress(done, tiles.length, failed);
    }
  };
  await Promise.all([worker(), worker()]);
  failed = missed.length;
  for (const ms of AGAIN_AFTER_MS) {
    if (!missed.length || signal?.aborted || offline) break;
    await new Promise((resolve) => { setTimeout(resolve, ms); });
    list = missed; missed = []; next = 0;
    await Promise.all([worker(), worker()]);
  }
  return { done, failed, stopped: offline || Boolean(signal?.aborted), offline };
}

// ---------- Removing a deleted trail's map tiles (#101) ----------
// "z/x/y" of the tiles that cover the trail and one tile around it, zoom 12 to 16 (as saved or viewed)
export function tileKeys(points, minZ = 12, maxZ = 16) {
  const keys = new Set();
  for (let z = minZ; z <= maxZ; z++) {
    for (const p of points) {
      const x = tileX(p.lon, z);
      const y = tileY(p.lat, z);
      for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) keys.add(`${z}/${x + dx}/${y + dy}`);
    }
  }
  return keys;
}

// Deletes from the service worker's tile store the tiles of a deleted trail that no other saved trail uses.
// keep: point lists of the trails still saved. Returns the number of tiles deleted.
export async function deleteTrailTiles(points, keep = [], cacheName = 'one-screen-tiles-v1') {
  if (typeof caches === 'undefined' || !points.length) return 0;
  const gone = tileKeys(points);
  keep.forEach((pts) => tileKeys(pts).forEach((k) => gone.delete(k)));
  if (!gone.size || !(await caches.has(cacheName))) return 0;
  const cache = await caches.open(cacheName);
  let n = 0;
  for (const req of await cache.keys()) {
    const m = new URL(req.url).pathname.match(/(\d+)\/(\d+)\/(\d+)\.png$/);
    if (m && gone.has(`${m[1]}/${m[2]}/${m[3]}`) && await cache.delete(req)) n++;
  }
  return n;
}
