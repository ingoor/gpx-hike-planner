// Water and weather helpers for the Hike Planner (no React, so they can be tested on their own)

import { inIsrael } from './israel.js';
import { askOverpass } from './overpass.js';
import { aroundTrail, isPrivate, metresApart, nameIn, placeOf, samplePoints, withoutDoubles } from './places.js';

export const LPH_COOL_TEMP = 10; // °C at or below which the lowest rate applies
export const LPH_HOT_TEMP = 35; // °C at or above which the highest rate applies
export const LPH_MIN = 0.4; // litres per hour per person when cool
export const LPH_MAX = 1.0; // litres per hour per person when hot
export const LPH_FALLBACK = 0.6; // used when no temperature is available
const FORECAST_DAYS_AHEAD = 15; // Open-Meteo forecast covers today + 15 days
const FORECAST_DAYS_BACK = 90; // Open-Meteo forecast API serves up to 92 past days

// Litres per hour per person from air temperature: linear from 0.4 L/h at 10 °C to 1.0 L/h at 35 °C,
// rounded to 0.05 L/h
export function litresPerHourFromTemp(tempC) {
  if (!Number.isFinite(tempC)) return LPH_FALLBACK;
  const f = Math.min(1, Math.max(0, (tempC - LPH_COOL_TEMP) / (LPH_HOT_TEMP - LPH_COOL_TEMP)));
  return Math.round((LPH_MIN + f * (LPH_MAX - LPH_MIN)) * 20) / 20;
}

// Mean air temperature of a day's hiking hours ([{ temp }]), or null when there is none
export function meanTemperature(hours) {
  const temps = hours.map((h) => h.temp).filter(Number.isFinite);
  return temps.length ? temps.reduce((a, b) => a + b, 0) / temps.length : null;
}

// Hiking water per person: litres per hour x hiking hours
export function hikingWater(litresPerHour, hours) {
  return litresPerHour * hours;
}

export const ASCENT_ML_DEFAULT = 100; // extra millilitres per 100 m of ascent, per person
export const ASCENT_ML_MAX = 500;

// Extra water per person for climbing, in litres: ascent / 100 m x millilitres per 100 m. Descent adds none.
export function ascentWater(ascentM, mlPer100m) {
  return (Math.max(0, ascentM) / 100) * (mlPer100m / 1000);
}

const pad2 = (n) => String(n).padStart(2, '0');
const dateKey = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

// Hour keys "YYYY-MM-DDTHH:00" (Open-Meteo hourly time format) covering start .. start + hours.
// Times are read as local time at the trail (the API is called with timezone=auto).
export function hourKeys(start, hours) {
  const keys = [];
  const t = new Date(start.getFullYear(), start.getMonth(), start.getDate(), start.getHours());
  const end = start.getTime() + Math.max(hours, 0) * 3600000;
  do {
    keys.push(`${dateKey(t)}T${pad2(t.getHours())}:00`);
    t.setHours(t.getHours() + 1);
  } while (t.getTime() < end);
  return keys;
}

// Where the temperature comes from for a hike starting on `start`, seen from `today`
export function weatherSource(start, today = new Date()) {
  const day0 = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const days = Math.round((new Date(start.getFullYear(), start.getMonth(), start.getDate()) - day0) / 86400000);
  if (days > FORECAST_DAYS_AHEAD) return 'history';
  if (days >= -FORECAST_DAYS_BACK) return 'forecast';
  return 'archive';
}

// ---------- Water points (OpenStreetMap via the Overpass API) ----------
// Taps, springs, and other places that usually or possibly have a tap, asked for along each route.

export const WATER_SEARCH_M = 3000; // searched this far from the trail; shown up to 2 km, so a small change needs no new search
const LINE_M = 1000; // so far off, a rough line of the trail will do
export const WATER_LIST_VERSION = 2; // lists saved with a plan without it only have springs, taps and drinking water

const TAP_NOTE = 'Mapped tap; not stated whether it is drinking water';
// Kind -> [label, confidence, note]; some differ outside Israel
const KINDS = {
  drinking_water: ['Drinking water', 'confirmed', 'Mapped drinking water'],
  water_point: ['Water point', 'confirmed', 'Mapped place to fill water; not stated whether it is drinking water'],
  water_tap: ['Water tap', 'confirmed', TAP_NOTE],
  spring: ['Spring', 'possible', 'May be dry; treat the water before drinking'],
  spring_drinkable: ['Spring', 'likely', 'Mapped as drinkable; may be dry'],
  toilets_inside: ['Public toilets', 'likely', 'Toilets of a café, shop or other place; for customers'],
  toilets: ['Public toilets', 'likely', 'Toilets usually have a tap'],
  synagogue: ['Synagogue', 'likely', 'Outdoor hand-washing sink'],
  mosque: ['Mosque', 'likely', 'Outdoor ablution tap'],
  fuel: ['Fuel station', 'likely', 'Shop and toilets'],
  shower: ['Beach or park shower', 'likely', 'Beach or park shower'],
  rest_area: ['Rest area', 'likely', 'Motorway services'],
  rail_station: ['Railway station', 'likely', 'Station fountains'],
  fire_station: ['Fire station', 'likely', 'Staffed around the clock'],
  hospital: ['Hospital', 'likely', 'Fountains in public areas'],
  cemetery: ['Cemetery', 'possible', 'Washing tap near the gate; the point is the middle of the cemetery'],
  place_of_worship: ['Other place of worship', 'possible', 'Tap not certain'],
  clinic: ['Clinic', 'possible', 'Public tap not guaranteed'],
};
const ABROAD = {
  synagogue: ['Synagogue', 'possible', 'Tap not certain'],
  rail_station: ['Railway station', 'possible', 'Toilets or a fountain at larger stations'],
  rest_area: ['Rest area', 'likely', 'Motorway services'],
  fire_station: ['Fire station', 'possible', 'Often staffed by volunteers, so not always open'],
};
export const WATER_TYPES = [...new Set(Object.values(KINDS).map(([label]) => label))];

// The kind of water place of OpenStreetMap tags, the surest one first; null for anything else
export function waterKindOf(t) {
  if (t.amenity === 'drinking_water' || t.man_made === 'drinking_fountain') return 'drinking_water';
  if (t.amenity === 'water_point' || t.waterway === 'water_point') return 'water_point';
  if (t.man_made === 'water_tap') return 'water_tap';
  if (t.natural === 'spring') return t.drinking_water === 'yes' || t.drinking_water === 'treated' ? 'spring_drinkable' : 'spring';
  if (t.drinking_water === 'yes' || t['drinking_water:refill'] === 'yes') return 'drinking_water';
  if (t.amenity === 'toilets') return 'toilets';
  if (t.amenity === 'place_of_worship') return { jewish: 'synagogue', muslim: 'mosque' }[t.religion] ?? 'place_of_worship';
  if (t.landuse === 'cemetery' || t.amenity === 'grave_yard') return 'cemetery';
  if (['fuel', 'shower', 'hospital', 'clinic', 'fire_station'].includes(t.amenity)) return t.amenity;
  if (t.highway === 'services' || t.highway === 'rest_area') return 'rest_area';
  if (t.railway === 'station') return 'rail_station';
  return t.toilets === 'yes' ? 'toilets_inside' : null;
}

// Overpass query for all places with water near the trail
export function waterPointsQuery(points) {
  const parts = [
    '"amenity"~"^(drinking_water|water_point|toilets|shower|place_of_worship|grave_yard|fuel|hospital|clinic|fire_station)$"',
    '"man_made"~"^(water_tap|drinking_fountain)$"', '"waterway"="water_point"', '"natural"="spring"', '"drinking_water"="yes"', '"drinking_water:refill"="yes"',
    '"landuse"="cemetery"', '"highway"~"^(services|rest_area)$"', '"railway"="station"', '"toilets"="yes"',
  ].map((filter) => `nwr[${filter}](around.t);`).join('');
  return `[out:json][timeout:25];(${parts});out center tags;`.replaceAll('(around.t)', aroundTrail(points, WATER_SEARCH_M, LINE_M));
}

const RANK = { confirmed: 0, likely: 1, possible: 2 };
const TAPS = ['drinking_water', 'water_point', 'water_tap'];
// Overpass elements -> [{ id, lat, lon, type, name, drinkable: true | false | null, confidence, note, hours }].
// A place with a mapped tap beside it is left out: the tap says it better.
export function parseWaterPoints(elements) {
  const list = (elements || []).map((el) => {
    const place = placeOf(el);
    const kind = place && !isPrivate(place.tags) ? waterKindOf(place.tags) : null;
    if (!kind) return null;
    const { id, lat, lon, tags } = place;
    const dw = tags.drinking_water;
    const drinkable = dw === 'yes' || dw === 'treated' ? true : dw === 'no' || dw === 'conditional' ? false : kind === 'drinking_water' ? true : null;
    const [type, confidence, note] = (!inIsrael(lat, lon) && ABROAD[kind]) || KINDS[kind];
    return {
      id, lat, lon, type, name: nameIn(tags), drinkable, hours: tags.opening_hours || '',
      confidence: drinkable === false ? 'possible' : confidence,
      note: drinkable === false ? 'Marked as NOT drinking water' : drinkable && TAPS.includes(kind) ? KINDS.drinking_water[2] : note,
      group: TAPS.includes(kind) ? 'tap' : kind.startsWith('spring') ? 'spring' : 'place',
    };
  }).filter(Boolean);
  // Nodes before buildings and areas, whose point is only their middle
  const best = (p) => (p.group === 'tap' && p.drinkable !== false ? 0 : 10) + RANK[p.confidence] + (p.id.startsWith('node') ? 0 : 0.5) + (p.name ? 0 : 0.2);
  const isSame = (kept, p) => (p.group === 'place' && kept.group === 'tap' && kept.drinkable !== false) || (kept.type === p.type && kept.drinkable === p.drinkable) || (p.group === 'tap' && kept.group === 'tap' && kept.drinkable === p.drinkable);
  return withoutDoubles(list.sort((a, b) => best(a) - best(b)), isSame).map(({ group: _group, ...p }) => p);
}

// Water points near the trail; tries each Overpass server in turn until one answers
export const fetchWaterPoints = (points, signal, urls) => askOverpass(waterPointsQuery(points), parseWaterPoints, 'Water points', signal, urls);

// The line a water search follows, kept to tell what it covers
export const waterLine = (points) => samplePoints(points, LINE_M);
// Whether water points loaded along one such line hold for another trail: no part of it is more than 1 km away
export function waterCovers(line, points) {
  if (!line?.length) return false;
  return samplePoints(points).every((p) => line.some((q) => metresApart(p, q) <= WATER_SEARCH_M - 2000));
}

// Colours of the water points on the map, the profile and in the PDFs
export const WATER_POINT_COLOR = { true: '#0284c7', false: '#9ca3af', null: '#38bdf8' };
// Points with a confidence are coloured by it; only lists saved with older plans have none
export const CONFIDENCE_COLOR = { confirmed: '#0284c7', likely: '#38bdf8', possible: '#f59e0b' };
export const waterColor = (wp) => (wp.confidence && wp.drinkable !== false ? CONFIDENCE_COLOR[wp.confidence] : WATER_POINT_COLOR[wp.drinkable]);
