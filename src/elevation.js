// Heights for planned routes (#107). Source: Terrain Tiles on AWS (open data, no key), about 30 m resolution;
// Open-Meteo's elevation API (90 m) when those cannot be loaded. Runs in the planner's worker.

import { netFetch } from './connection.js';
import { computeSegmentSlopes } from './trail.js';
import { movingProfile, packBreakHours } from './pack.js';
import { estimateTiming } from './timing.js';
import { readHeight } from './offlineArea.js';

const ZOOM = 12; // about 32 m per pixel in Israel
const SIZE = 256;
const TILES_AT_ONCE = 6;
const tiles = new Map(); // "x/y" -> Float32Array of heights, or null when it could not be loaded
const TILES_KEPT = 150;

const xOf = (lon) => ((lon + 180) / 360) * 2 ** ZOOM;
const yOf = (lat) => {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * 2 ** ZOOM;
};

// The picture of a height tile from the server, as bytes
export async function fetchHeightTile(key, signal) {
  const res = await netFetch(`https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${ZOOM}/${key}.png`, { signal });
  if (!res.ok) throw new Error(`Height tile ${key}: status ${res.status}`);
  return res.arrayBuffer();
}

async function loadTile(key, signal) {
  const bytes = await readHeight(key) ?? await fetchHeightTile(key, signal);
  // Heights are stored in the colours, so the picture must be read without any colour correction
  const picture = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const ctx = new OffscreenCanvas(SIZE, SIZE).getContext('2d', { willReadFrequently: true });
  ctx.drawImage(picture, 0, 0);
  const px = ctx.getImageData(0, 0, SIZE, SIZE).data;
  const out = new Float32Array(SIZE * SIZE);
  for (let i = 0; i < out.length; i++) out[i] = px[i * 4] * 256 + px[i * 4 + 1] + px[i * 4 + 2] / 256 - 32768;
  return out;
}

// Keys of the height tiles that cover boxes [[south, west, north, east]]
export function heightTilesFor(boxes) {
  const keys = new Set();
  for (const [s, w, n, e] of boxes) {
    for (let x = Math.floor(xOf(w)); x <= Math.floor(xOf(e)); x++) {
      for (let y = Math.floor(yOf(n)); y <= Math.floor(yOf(s)); y++) keys.add(`${x}/${y}`);
    }
  }
  return [...keys];
}

// Loads the height tiles for these boxes. False when any of them is missing.
export async function loadHeights(boxes, signal) {
  if (typeof OffscreenCanvas === 'undefined') return false;
  const keys = new Set(heightTilesFor(boxes));
  for (const k of tiles.keys()) if (tiles.size > TILES_KEPT && !keys.has(k)) tiles.delete(k);
  const missing = [...keys].filter((k) => !tiles.get(k));
  let ok = true;
  await Promise.all(Array.from({ length: TILES_AT_ONCE }, async () => {
    while (missing.length && ok) {
      const key = missing.pop();
      try {
        tiles.set(key, await loadTile(key, signal));
      } catch (e) {
        if (signal?.aborted) throw e;
        ok = false;
      }
    }
  }));
  return ok;
}

// Height in metres between the four pixels around the point, or null without a tile
export function heightAt(lat, lon) {
  const x = xOf(lon) * SIZE - 0.5;
  const y = yOf(lat) * SIZE - 0.5;
  const x0 = Math.floor(x); const y0 = Math.floor(y);
  const fx = x - x0; const fy = y - y0;
  const px = (i, j) => {
    const t = tiles.get(`${Math.floor(i / SIZE)}/${Math.floor(j / SIZE)}`);
    return t ? t[(j % SIZE) * SIZE + (i % SIZE)] : NaN;
  };
  const v = (px(x0, y0) * (1 - fx) + px(x0 + 1, y0) * fx) * (1 - fy) + (px(x0, y0 + 1) * (1 - fx) + px(x0 + 1, y0 + 1) * fx) * fy;
  if (Number.isFinite(v)) return v;
  const near = px(Math.round(x), Math.round(y)); // at the edge of the loaded tiles
  return Number.isFinite(near) ? near : null;
}

// Heights of [{ lat, lon }] from Open-Meteo, 100 at a time
export async function onlineHeights(points, signal) {
  const out = [];
  for (let i = 0; i < points.length; i += 100) {
    const c = points.slice(i, i + 100);
    const res = await netFetch(`https://api.open-meteo.com/v1/elevation?latitude=${c.map((p) => p.lat.toFixed(5))}&longitude=${c.map((p) => p.lon.toFixed(5))}`, { signal });
    if (!res.ok) throw new Error(`Heights: status ${res.status}`);
    out.push(...(await res.json()).elevation);
  }
  return out;
}

// ---------- Profile along a route ----------

const SAMPLE_M = 50;
const SMOOTH = 2; // samples on each side that are averaged in (200 m in all)
const WIGGLE_M = 5; // ups and downs smaller than this are the height data's noise, not climbing

// Places along the line where heights are looked up, every `step` metres
export function samplePlaces(line, step = SAMPLE_M) {
  const total = line[line.length - 1].m;
  const n = Math.max(1, Math.round(total / step));
  const out = [];
  let k = 0;
  for (let i = 0; i <= n; i++) {
    const m = (total * i) / n;
    while (k < line.length - 2 && line[k + 1].m < m) k++;
    const a = line[k]; const b = line[k + 1] ?? a;
    const f = b.m > a.m ? Math.min(1, (m - a.m) / (b.m - a.m)) : 0;
    out.push({ m, lat: a.lat + f * (b.lat - a.lat), lon: a.lon + f * (b.lon - a.lon) });
  }
  return out;
}

function smooth(v) {
  return v.map((_, i) => {
    const r = Math.min(SMOOTH, i, v.length - 1 - i);
    let s = 0;
    for (let k = i - r; k <= i + r; k++) s += v[k];
    return s / (2 * r + 1);
  });
}

// Takes out ups and downs of less than `limit` metres: between two real turning points the line only rises or only falls
export function withoutWiggles(v, limit = WIGGLE_M) {
  const turns = [0];
  let hi = 0; let lo = 0; let dir = 0;
  for (let i = 1; i < v.length; i++) {
    if (v[i] > v[hi]) hi = i;
    if (v[i] < v[lo]) lo = i;
    if (dir >= 0 && v[hi] - v[i] >= limit) { if (hi !== turns[turns.length - 1]) turns.push(hi); dir = -1; lo = i; hi = i; }
    else if (dir <= 0 && v[i] - v[lo] >= limit) { if (lo !== turns[turns.length - 1]) turns.push(lo); dir = 1; hi = i; lo = i; }
  }
  const last = v.length - 1;
  if (turns[turns.length - 1] !== last) turns.push(last);
  const out = v.slice();
  for (let t = 1; t < turns.length; t++) {
    const a = turns[t - 1]; const b = turns[t];
    const up = v[b] >= v[a];
    for (let i = a + 1; i < b; i++) {
      const x = up ? Math.max(out[i - 1], v[i]) : Math.min(out[i - 1], v[i]);
      out[i] = up ? Math.min(x, v[b]) : Math.max(x, v[b]);
    }
  }
  return out;
}

export const smoothHeights = (heights) => withoutWiggles(smooth(heights));

// The route's points with heights, and its length (km), climb, descent and time at the person's pace.
// heights: metres at each sample place, or null when unknown (then climb is null and the time is for flat ground).
// ways: the kinds of way along the route, see surface.js.
export function profile(line, places, heights, pace, ways = null) {
  const h = heights ? smoothHeights(heights) : null;
  let k = 0;
  const points = line.map((p) => {
    while (k < places.length - 2 && places[k + 1].m < p.m) k++;
    let elevation = 0;
    if (h) {
      const a = places[k]; const b = places[k + 1] ?? a;
      const f = b.m > a.m ? Math.max(0, Math.min(1, (p.m - a.m) / (b.m - a.m))) : 0;
      elevation = Math.round((h[k] + f * ((h[k + 1] ?? h[k]) - h[k])) * 10) / 10;
    }
    return { lat: p.lat, lon: p.lon, elevation, distance: p.m / 1000 };
  });
  let up = 0; let down = 0;
  for (let i = 1; i < points.length; i++) {
    const d = points[i].elevation - points[i - 1].elevation;
    if (d > 0) up += d; else down -= d;
  }
  const km = line[line.length - 1].m / 1000;
  return { points, km, up: h ? up : null, down: h ? down : null, hours: hikeHours(points, km, up, pace, undefined, ways) };
}

// Walking and break time, worked out exactly as in the analysis of a loaded trail
export function hikeHours(points, km, up, pace, slopes = computeSegmentSlopes(points), ways = null) {
  const { hours } = movingProfile(points, slopes, pace.movingSpeed, pace.packWeight, pace.bodyWeight, pace.packSlowdown, ways, pace.waySpeeds);
  return estimateTiming(hours, km, up, {
    breakMinPerKm: pace.breakPerKm, breakMinPer100m: pace.breakPer100m,
    packBreakHours: packBreakHours(pace.packWeight, pace.packBreakRate, hours),
  }).totalHours;
}
