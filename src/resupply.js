// Resupply points along the trail (#57): shops, cafés and restaurants, fuel stations (they usually sell
// food and drinks) and villages, from OpenStreetMap through Overpass.
import { OVERPASS_URLS, queryOverpass } from './water.js';

export const RESUPPLY_MAX_M = 1000; // shops, cafés and fuel stations at most this far from the trail
export const PLACE_MAX_M = 1500; // villages and towns at most this far (their centre point)
const SAMPLE_M = 250; // the trail is sampled about this often for the query
const MAX_SAMPLES = 400;

// [group, colour, [[key, value, kind label], ...]]
export const RESUPPLY_GROUPS = [
  ['Shop', '#ea580c', [
    ['shop', 'supermarket', 'Supermarket'], ['shop', 'convenience', 'Convenience store'], ['shop', 'general', 'General store'],
    ['shop', 'greengrocer', 'Greengrocer'], ['shop', 'bakery', 'Bakery'], ['shop', 'deli', 'Deli'], ['shop', 'kiosk', 'Kiosk'],
  ]],
  ['Café / restaurant', '#db2777', [
    ['amenity', 'cafe', 'Café'], ['amenity', 'restaurant', 'Restaurant'], ['amenity', 'fast_food', 'Fast food'],
  ]],
  ['Fuel station', '#7c3aed', [['amenity', 'fuel', 'Fuel station']]],
  ['Village / town', '#475569', [['place', 'village', 'Village'], ['place', 'town', 'Town'], ['place', 'city', 'City']]],
];
export const RESUPPLY_COLOR = Object.fromEntries(RESUPPLY_GROUPS.map(([g, c]) => [g, c]));

// Trail points about every SAMPLE_M metres (at most MAX_SAMPLES), for the "around" filter
export function samplePoints(points) {
  if (points.length === 0) return [];
  const total = points[points.length - 1].distance * 1000;
  const step = Math.max(SAMPLE_M, total / MAX_SAMPLES);
  const out = [points[0]];
  let next = step;
  points.forEach((p) => {
    if (p.distance * 1000 >= next) { out.push(p); next += step; }
  });
  if (out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
  return out;
}

export function resupplyQuery(points) {
  const line = samplePoints(points).map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(',');
  // One filter per OSM key (the trail line is long, so it is repeated as few times as possible)
  const byKey = new Map();
  RESUPPLY_GROUPS.forEach(([group, , kinds]) => kinds.forEach(([k, v]) => {
    const key = group === 'Village / town' ? `place:${k}` : k;
    if (!byKey.has(key)) byKey.set(key, { k, values: [], place: group === 'Village / town' });
    byKey.get(key).values.push(v);
  }));
  const parts = [...byKey.values()].map(({ k, values, place }) => (place
    ? `node["${k}"~"^(${values.join('|')})$"](around:${PLACE_MAX_M},${line});`
    : `nwr["${k}"~"^(${values.join('|')})$"](around:${RESUPPLY_MAX_M},${line});`)).join('');
  return `[out:json][timeout:25];(${parts});out center tags;`;
}

// Overpass elements -> [{ id, lat, lon, group, kind, name, hours }]
export function parseResupply(elements) {
  return (elements || []).map((el) => {
    const tags = el.tags || {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    for (const [group, , kinds] of RESUPPLY_GROUPS) {
      const hit = kinds.find(([k, v]) => tags[k] === v);
      if (hit) return { id: `${el.type}/${el.id}`, lat, lon, group, kind: hit[2], name: tags['name:en'] || tags.name || '', hours: tags.opening_hours || '' };
    }
    return null;
  }).filter(Boolean);
}

// Resupply points near the trail; tries each Overpass server in turn until one answers
export async function fetchResupply(points, signal, urls = OVERPASS_URLS) {
  const query = resupplyQuery(points);
  const errors = [];
  for (const url of urls) {
    if (signal?.aborted) break;
    try {
      return parseResupply(await queryOverpass(url, query, signal));
    } catch (e) {
      if (signal?.aborted) throw e;
      errors.push(e.message);
    }
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  throw new Error(`Resupply service error: ${errors.join('; ')}`);
}
