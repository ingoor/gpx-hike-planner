// Sun and shade along the route at the time the hiker passes: hills and valley walls between the hiker and the sun.
// Works on the height tiles of elevation.js (about 30 m resolution). Trees, buildings and narrow rock walls are not in
// them, and clouds are not counted. No React, so it can be tested on its own.

import { SUNSET_ALT, sunPosition } from './daylight.js';
import { heightAt, loadHeights } from './elevation.js';

const RAD = Math.PI / 180;
const EARTH_M = 6371000;
const EYES_M = 1.7; // height of the hiker's eyes
const FIRST_M = 45; // closer ground is the same pixel of the height data
const FAR_M = 12000; // hills further away only matter in the first and last minutes of the day
const NEAR_M = 4000; // as far as heights are stored with a plan that is available offline
const RISE_M = 1500; // hills are not expected to stand higher above the hiker than this
const STEP_M = 50; // the route is looked at every so many metres,
const MAX_PLACES = 2000; // or at so many places

const offset = (p, azimuth, d) => ({
  lat: p.lat + (d * Math.cos(azimuth * RAD)) / (EARTH_M * RAD),
  lon: p.lon + (d * Math.sin(azimuth * RAD)) / (EARTH_M * RAD * Math.cos(p.lat * RAD)),
});
// How far to look for a hill that can hide a sun this high
const reach = (altitude, far) => Math.min(far, RISE_M / Math.tan(Math.max(altitude, 0.5) * RAD));

// Whether a hill hides the sun. p: { lat, lon }; heights(lat, lon): metres, or null when unknown
export function isShaded(p, sun, heights, far = FAR_M) {
  const ground = heights(p.lat, p.lon);
  if (ground === null) return null;
  const slope = Math.tan(sun.altitude * RAD);
  const end = reach(sun.altitude, far);
  for (let d = FIRST_M; d <= end; d += Math.max(30, d * 0.02)) {
    const q = offset(p, sun.azimuth, d);
    const h = heights(q.lat, q.lon);
    // The earth curves away under far hills; the air bends the light a little the other way
    if (h !== null && h - (0.87 * d * d) / (2 * EARTH_M) > ground + EYES_M + d * slope) return true;
  }
  return false;
}

// Places along the route with the sun at the time of passing: [{ from, to (index), lat, lon, sun, hours, day }].
// legs: hiking days (weather.js); t: planned hours at each point
export function placesInTime(points, t, legs) {
  const step = Math.max(STEP_M / 1000, points[points.length - 1].distance / MAX_PLACES);
  const out = [];
  for (const leg of legs) {
    let from = leg.fromIndex;
    for (let i = leg.fromIndex + 1; i <= leg.toIndex; i++) {
      if (points[i].segment !== points[i - 1].segment) { from = i; continue; } // a gap in the recording
      const ends = i === leg.toIndex || points[i + 1].segment !== points[i].segment;
      if (points[i].distance - points[from].distance < step && !ends) continue;
      const a = points[from]; const b = points[i];
      const lat = (a.lat + b.lat) / 2; const lon = (a.lon + b.lon) / 2;
      const at = new Date(leg.start.getTime() + ((t[from] + t[i]) / 2 - t[leg.fromIndex]) * 3600000);
      out.push({ from, to: i, lat, lon, sun: sunPosition(at, lat, lon), hours: t[i] - t[from], day: leg.day });
      from = i;
    }
  }
  return out;
}

// Neighbouring places with the same light become one stretch: [{ state, day, from, to, fromKm, toKm, hours }]
// state: 'sun', 'shade' (behind a hill) or 'dark' (before sunrise or after sunset)
export function stretches(places, points, heights, far) {
  const out = [];
  for (const p of places) {
    const shaded = p.sun.altitude < SUNSET_ALT ? 'dark' : isShaded(p, p.sun, heights, far);
    if (shaded === null) throw new Error('No height here');
    const state = shaded === 'dark' ? 'dark' : shaded ? 'shade' : 'sun';
    const last = out[out.length - 1];
    if (last && last.state === state && last.day === p.day && last.to === p.from) {
      last.to = p.to; last.toKm = points[p.to].distance; last.hours += p.hours;
    } else {
      out.push({ state, day: p.day, from: p.from, to: p.to, fromKm: points[p.from].distance, toKm: points[p.to].distance, hours: p.hours });
    }
  }
  return out;
}

export const hoursIn = (parts, state) => parts.reduce((sum, x) => sum + (x.state === state ? x.hours : 0), 0);

// The light along the whole plan: { parts, near: only hills close by could be looked at }. Loads the heights it needs.
export async function routeLight(points, t, legs, signal) {
  const places = placesInTime(points, t, legs);
  for (const far of [FAR_M, NEAR_M]) {
    const boxes = places.flatMap((p) => {
      if (p.sun.altitude < SUNSET_ALT) return [];
      const end = reach(p.sun.altitude, far);
      // Every few km: a height tile is about 8 km wide in Israel, 5 km in Scandinavia
      const seen = Array.from({ length: Math.ceil(end / 2000) + 1 }, (_, i) => offset(p, p.sun.azimuth, Math.min(end, i * 2000)));
      return seen.map((q) => [q.lat, q.lon, q.lat, q.lon]);
    });
    if (await loadHeights(boxes, signal)) return { parts: stretches(places, points, heightAt, far), near: far === NEAR_M };
  }
  throw new Error('The heights could not be loaded');
}
