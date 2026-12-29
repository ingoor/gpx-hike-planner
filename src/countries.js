// Countries the trail passes through: reverse geocoding of points along the trail with
// BigDataCloud's free client-side API (no key). Up to MAX_SAMPLES points: start, end and
// evenly spaced in between (about every 2 km on short trails), so a very short crossing can be missed.

import { netFetch } from './connection.js';

const API = 'https://api.bigdatacloud.net/data/reverse-geocode-client';
const MAX_SAMPLES = 16;
const SAMPLE_EVERY_KM = 2;

// Indices of the points to look up, in trail order. points: [{ distance (km) }]
export function countrySampleIndices(points) {
  if (points.length === 0) return [];
  const total = points[points.length - 1].distance;
  const n = Math.min(MAX_SAMPLES, Math.max(2, Math.ceil(total / SAMPLE_EVERY_KM) + 1));
  const out = [];
  let j = 0;
  for (let k = 0; k < n; k++) {
    const target = (total * k) / (n - 1);
    while (j < points.length - 1 && points[j].distance < target) j++;
    if (out[out.length - 1] !== j) out.push(j);
  }
  return out;
}

// [{ code, name }] in the order the trail reaches them, each once. Throws when no lookup answered.
export async function fetchCountries(points, signal) {
  const idx = countrySampleIndices(points);
  const results = await Promise.all(idx.map(async (i) => {
    const p = points[i];
    try {
      const url = `${API}?latitude=${p.lat.toFixed(5)}&longitude=${p.lon.toFixed(5)}&localityLanguage=en`;
      const res = await netFetch(url, { signal });
      if (!res.ok) return null;
      const json = await res.json();
      return { code: json.countryCode || '', name: json.countryName || '' };
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      return null;
    }
  }));
  if (results.every((r) => r === null)) throw new Error('No country lookup answered');
  const seen = new Set();
  return results.filter((r) => r && r.code && !seen.has(r.code) && seen.add(r.code));
}
