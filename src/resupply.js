// Resupply points along the trail (#57): shops, cafés and restaurants, fuel stations (they usually sell
// food and drinks) and villages, from OpenStreetMap through Overpass.
import { inIsrael } from './israel.js';
import { askOverpass } from './overpass.js';
import { aroundTrail, isPrivate, nameIn, placeOf, saturdayOf, withoutDoubles } from './places.js';

export const RESUPPLY_MAX_M = 1000; // shops, cafés and fuel stations at most this far from the trail
export const PLACE_MAX_M = 1500; // villages and towns at most this far (their centre point)

// [group, colour, [[key, value, kind label], ...]]
export const RESUPPLY_GROUPS = [
  ['Shop', '#ea580c', [
    ['shop', 'supermarket', 'Supermarket'], ['shop', 'convenience', 'Convenience store'], ['shop', 'general', 'General store'],
    ['shop', 'greengrocer', 'Greengrocer'], ['shop', 'bakery', 'Bakery'], ['shop', 'deli', 'Deli'], ['shop', 'kiosk', 'Kiosk'],
    ['shop', 'grocery', 'Village grocery'], ['shop', 'farm', 'Farm shop'],
  ]],
  ['Café / restaurant', '#db2777', [
    ['amenity', 'cafe', 'Café'], ['amenity', 'restaurant', 'Restaurant'], ['amenity', 'fast_food', 'Fast food'],
  ]],
  ['Fuel station', '#7c3aed', [['amenity', 'fuel', 'Fuel station']]],
  ['Village / town', '#475569', [['place', 'village', 'Village'], ['place', 'town', 'Town'], ['place', 'city', 'City']]],
];
export const RESUPPLY_COLOR = Object.fromEntries(RESUPPLY_GROUPS.map(([g, c]) => [g, c]));

const LINE_M = 500; // how roughly the search follows the trail
const MARGIN_M = 1000; // searched this much further than shown, so a small change of the route needs no new search
export const RESUPPLY_LIST_VERSION = 3; // older lists saved with a plan have no confidence or cover less around the trail

export function resupplyQuery(points) {
  // One filter per OSM key (the trail line is long, so it is repeated as few times as possible)
  const byKey = new Map();
  RESUPPLY_GROUPS.forEach(([group, , kinds]) => kinds.forEach(([k, v]) => {
    const key = group === 'Village / town' ? `place:${k}` : k;
    if (!byKey.has(key)) byKey.set(key, { k, values: [], place: group === 'Village / town' });
    byKey.get(key).values.push(v);
  }));
  const parts = [...byKey.values()].map(({ k, values, place }) => `${place ? 'node' : 'nwr'}["${k}"~"^(${values.join('|')})$"]${aroundTrail(points, (place ? PLACE_MAX_M : RESUPPLY_MAX_M) + MARGIN_M, LINE_M)};`).join('');
  return `[out:json][timeout:25];(${parts});out center tags;`;
}

// Kind -> [confidence, note]. In Israel some notes say more (Saturday, chains)
const SURE = {
  Supermarket: ['confirmed', 'Full food resupply'], 'Convenience store': ['confirmed', 'Basic food and drinks'], 'General store': ['confirmed', 'Some food and drinks'],
  Greengrocer: ['confirmed', 'Fruit and vegetables'], Deli: ['confirmed', 'Ready food'], 'Village grocery': ['confirmed', 'Small village store; limited range'],
  Bakery: ['likely', 'Bread and pastries; often closed in the afternoon'], Kiosk: ['likely', 'Drinks and snacks only; not a full resupply'], 'Farm shop': ['possible', 'Seasonal produce; hours irregular'],
  Café: ['likely', 'Drinks and small meals; no full resupply'], Restaurant: ['likely', 'Meals; no full resupply'], 'Fast food': ['likely', 'Meals; no full resupply'],
  'Fuel station': ['likely', 'Most stations have a shop'], 'Fuel station, no shop': ['possible', 'Mapped as having no shop: fuel only'],
  Village: ['possible', 'The middle of the village; a shop is not certain'], Town: ['likely', 'The middle of the town; shops nearby'], City: ['likely', 'The middle of the city; shops nearby'],
};
const IN_ISRAEL = {
  Supermarket: 'Full food resupply; most close Friday afternoon to Saturday night',
  'Convenience store': 'Basic food and drinks; some open late or 24/7',
  'Village grocery': 'Small village store; limited range, daytime hours',
  Bakery: 'Bread and pastries; early morning opening, closed Saturday',
  'Fuel station': 'Most Israeli stations have a shop (Yellow, Alonit, Menta); highway ones often 24/7',
};
function sureness(kind, tags, israel) {
  const [confidence, note] = SURE[kind];
  if (!israel) return [confidence, note];
  const always = /^(Supermarket|Convenience store)$/.test(kind) && /am\s*[:.]?\s*pm/i.test(`${tags.brand ?? ''} ${tags['name:en'] ?? ''} ${tags.name ?? ''}`);
  return [confidence, always ? 'AM:PM chain, usually 24/7 including Saturday' : IN_ISRAEL[kind] ?? note];
}

const RANK = { confirmed: 0, likely: 1, possible: 2 };
// Overpass elements -> [{ id, lat, lon, group, kind, name, hours, confidence, note, saturday (only in Israel) }]
export function parseResupply(elements) {
  const list = (elements || []).map((el) => {
    const place = placeOf(el);
    if (!place || isPrivate(place.tags)) return null;
    const { id, lat, lon, tags } = place;
    for (const [group, , kinds] of RESUPPLY_GROUPS) {
      const hit = kinds.find(([k, v]) => tags[k] === v);
      if (!hit) continue;
      const kind = hit[2] === 'Fuel station' && tags.shop === 'no' ? 'Fuel station, no shop' : hit[2];
      const israel = inIsrael(lat, lon);
      const [confidence, note] = sureness(kind, tags, israel);
      const hours = tags.opening_hours || '';
      return { id, lat, lon, group, kind, name: nameIn(tags), hours, confidence, note, saturday: israel ? saturdayOf(hours) : '' };
    }
    return null;
  }).filter(Boolean);
  // One shop is sometimes mapped twice, as a point and as a building. Neighbours with different names both stay
  const best = (p) => RANK[p.confidence] + (p.name ? 0 : 0.5) + (p.id.startsWith('node') ? 0 : 0.2);
  return withoutDoubles(list.sort((a, b) => best(a) - best(b)), (kept, p) => kept.group === p.group && (kept.name === p.name || (!p.name && kept.kind === p.kind)));
}

// Resupply points near the trail; tries each Overpass server in turn until one answers
export const fetchResupply = (points, signal, urls) => askOverpass(resupplyQuery(points), parseResupply, 'Resupply', signal, urls);
