// The landmark or place nearest to the start of a route, for the route's name. From OpenStreetMap, asked once for each start.
import { OVERPASS_URLS, queryOverpass } from './overpass.js';

const NEAR_M = 3000; // landmarks and named car parks
const PLACE_M = 6000; // towns and villages; a place is wide, so it counts as half as far away
const LIMIT_MS = 8000; // for each server; a route can do without a landmark
const WIDE = ['city', 'town', 'village', 'hamlet'];

const near = (at, m) => `(around:${m},${at[0].toFixed(4)},${at[1].toFixed(4)})[name]`;
const landmarkQuery = (at) => `[out:json][timeout:8];(${[
  'tourism~"^(attraction|viewpoint|museum|picnic_site|camp_site|alpine_hut|wilderness_hut)$"', 'natural~"^(peak|hill|spring|cave_entrance|saddle|water|cliff|arch|beach)$"',
  'historic~"^(archaeological_site|castle|fort|ruins|monument|monastery|church|tower|city_gate|aqueduct|mine|tomb)$"', 'leisure~"^(park|nature_reserve)$"', 'amenity=parking', 'railway~"^(station|halt)$"',
].map((tag) => `nwr${near(at, NEAR_M)}[${tag}];`).join('')}node${near(at, PLACE_M)}[place~"^(city|town|village|hamlet|suburb|neighbourhood|isolated_dwelling)$"];);out center tags;`;

// The best name among the answers, or ''. A name in Latin letters comes first, since not every device shows others
export function nearestName(elements, [lat, lon]) {
  const c = Math.cos((lat * Math.PI) / 180);
  const all = elements.map((e) => {
    const t = e.tags ?? {};
    const name = String(t['name:en'] || t.int_name || t.name || '').trim();
    const m = Math.hypot((e.lat ?? e.center?.lat) - lat, ((e.lon ?? e.center?.lon) - lon) * c) * 111195;
    return { name, latin: /\p{Script=Latin}/u.test(name), m: WIDE.includes(t.place) ? m / 2 : m };
  }).filter((x) => x.name && x.name.length <= 40 && Number.isFinite(x.m)).sort((a, b) => a.m - b.m);
  return (all.find((x) => x.latin) ?? all[0])?.name ?? '';
}

const asked = new Map();
export const landmarkKey = (p) => `${p.lat.toFixed(3)},${p.lon.toFixed(3)}`;

// p: { lat, lon }. Resolves with '' when there is none or no server answers; those are asked again next time
export function landmarkNear(p) {
  const key = landmarkKey(p);
  if (!asked.has(key)) {
    const at = [p.lat, p.lon];
    asked.set(key, (async () => {
      for (const url of OVERPASS_URLS) {
        try { return nearestName(await queryOverpass(url, landmarkQuery(at), AbortSignal.timeout(LIMIT_MS)), at); } catch { /* the next server */ }
      }
      asked.delete(key);
      return '';
    })());
  }
  return asked.get(key);
}
