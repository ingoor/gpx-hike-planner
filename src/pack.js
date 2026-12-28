// Pack weight slowdown from the Pandolf load-carriage equation (Pandolf et al. 1977),
// with the Santee et al. (2003) correction for downhill walking.
//
// Idea: without a pack you walk each grade at your speed V0 for that grade (flat speed x
// gradeSpeedFactor). With a pack, the energy cost at V0 rises. We assume you keep the
// same energy output as without the pack, and solve for the slower speed that costs the same.

import { gradeSpeedFactor } from './timing.js';

// Ingo's latest Garmin Index S2 weight (16 Dec 2026)
export const BODY_WEIGHT_DEFAULT_KG = 88.8;
export const BODY_WEIGHT_MIN = 30;
export const BODY_WEIGHT_MAX = 200;
export const PACK_WEIGHT_MAX = 50;
export const PACK_WEIGHT_DEFAULT_KG = 13;
// Extra break minutes per moving hour for each kg of pack, fitted on 113 Garmin hikes with a
// recorded pack weight (May 2025 - Nov 2026). Heavy packs were mostly multi-day stages, so this
// may partly reflect trip type rather than the pack itself.
export const PACK_BREAK_MIN_PER_KG_HOUR_DEFAULT = 1.75;
export const PACK_BREAK_INPUT_MAX = 10;

// Extra break hours for a pack: packKg x minutes per kg per moving hour x moving hours
export function packBreakHours(packKg, minPerKgHour, movingHours) {
  if (!(packKg > 0) || !(minPerKgHour > 0) || !(movingHours > 0)) return 0;
  return (packKg * minPerKgHour * movingHours) / 60;
}
// Pandolf terrain factor: 1.0 blacktop, 1.1 dirt road, 1.2 light brush, 1.5 heavy brush, 2.1 loose sand
export const TERRAIN_FACTOR = 1.2;
// A pack never slows moving speed below this fraction of the speed without a pack
export const MIN_LOADED_FRACTION = 0.5;

// Metabolic rate in watts. W body kg, L load kg, V m/s, G grade in percent (negative = downhill).
export function pandolfWatts(W, L, V, G, eta = TERRAIN_FACTOR) {
  const M = 1.5 * W + 2.0 * (W + L) * (L / W) ** 2 + eta * (W + L) * (1.5 * V * V + 0.35 * V * G);
  if (G >= 0) return M;
  // Santee downhill correction
  const cf = eta * ((G * (W + L) * V) / 3.5 - ((W + L) * (G + 6) ** 2) / W + (25 - V * V));
  return M - cf;
}

// Speed (m/s) with load L that costs the same energy as walking at v0 (m/s) without a load.
export function loadedSpeed(W, L, v0, G, eta = TERRAIN_FACTOR) {
  if (!(L > 0)) return v0;
  const target = pandolfWatts(W, 0, v0, G, eta);
  const cost = (v) => pandolfWatts(W, L, v, G, eta) - target;
  // At v0 the loaded cost is higher; walk down in small steps to find where it drops to the target
  let hi = v0;
  if (cost(hi) <= 0) return v0;
  const step = v0 / 50;
  let lo = hi - step;
  while (lo > step && cost(lo) > 0) { hi = lo; lo -= step; }
  if (cost(lo) > 0) return Math.max(lo, v0 * MIN_LOADED_FRACTION); // no balance point: very heavy load
  for (let k = 0; k < 40; k++) {
    const mid = (lo + hi) / 2;
    if (cost(mid) > 0) hi = mid; else lo = mid;
  }
  // On very steep descents the downhill correction can push the balance to almost 0 m/s,
  // which made the whole plan take millions of hours and froze the page; never go below this floor.
  return Math.max((lo + hi) / 2, v0 * MIN_LOADED_FRACTION);
}

const gradeKey = (g) => Math.round(Math.max(-60, Math.min(60, g)) * 2) / 2;

// Speeds (km/h) per grade, by flat speed without a pack: { walk: without the pack, loaded: with it }.
// Grades are rounded to 0.5 % and remembered, since the solver is the slow part.
export function gradeSpeeds(speedKmh, packKg, bodyKg, eta = TERRAIN_FACTOR) {
  const cache = new Map();
  return (gradePct) => {
    const key = gradeKey(gradePct);
    let v = cache.get(key);
    if (!v) {
      const walk = speedKmh * gradeSpeedFactor(key);
      v = { walk, loaded: packKg > 0 && bodyKg > 0 ? loadedSpeed(bodyKg, packKg, walk / 3.6, key, eta) * 3.6 : walk };
      cache.set(key, v);
    }
    return v;
  };
}

// Moving time over a trail, by the steepness of each piece and the pack.
// points: [{ distance (km) }], slopes[i]: grade in percent for line i -> i+1, null across gaps.
// speedKmh: moving speed on flat ground without a pack.
// Returns { movingAt (hours at each point), hours, gradeFactor and packFactor (>= 1: how much steepness and
// pack make the moving time longer) }.
export function movingProfile(points, slopes, speedKmh, packKg, bodyKg) {
  const speeds = gradeSpeeds(speedKmh, packKg, bodyKg);
  let flat = 0;
  let walk = 0;
  let loaded = 0;
  const movingAt = points.map((p, i) => {
    const d = i > 0 ? p.distance - points[i - 1].distance : 0;
    if (d > 0) {
      const v = speeds(slopes[i - 1] ?? 0);
      flat += d / speedKmh;
      walk += d / v.walk;
      loaded += d / v.loaded;
    }
    return loaded;
  });
  return { movingAt, hours: loaded, gradeFactor: flat > 0 ? walk / flat : 1, packFactor: walk > 0 ? loaded / walk : 1 };
}
