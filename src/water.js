// Water and weather helpers for the Hike Planner (no React, so they can be tested on their own)

import { netFetch } from './connection.js';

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

// Public Overpass servers, tried in order. The main server often answers 502/504 "at capacity";
// some mirrors answer 200 with an HTML error page, so only a JSON answer counts as success.
export const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const OVERPASS_TIMEOUT_MS = 30000;
export const WATER_TYPES = [
  ['amenity', 'drinking_water', 'Drinking water'],
  ['amenity', 'water_point', 'Water point'],
  ['man_made', 'water_tap', 'Water tap'],
  ['natural', 'spring', 'Spring'],
];

// Overpass query for all water points in a box [[south, west], [north, east]], padded by `padDeg`
// so that points up to 2 km off the trail are found
export function waterPointsQuery(bounds, padDeg = 0.025) { // 0.025° ≈ 2.8 km north-south, ≥ 2 km east-west below 45° latitude
  const [[s, w], [n, e]] = bounds;
  const box = [s - padDeg, w - padDeg, n + padDeg, e + padDeg].map((v) => v.toFixed(5)).join(',');
  const parts = WATER_TYPES.map(([k, v]) => `nwr["${k}"="${v}"](${box});`).join('');
  return `[out:json][timeout:25];(${parts});out center tags;`;
}

// Overpass elements -> [{ id, lat, lon, type, name, drinkable: true | false | null }]
export function parseWaterPoints(elements) {
  return (elements || []).map((el) => {
    const tags = el.tags || {};
    const lat = el.lat ?? el.center?.lat;
    const lon = el.lon ?? el.center?.lon;
    const match = WATER_TYPES.find(([k, v]) => tags[k] === v);
    if (!match || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const dw = tags.drinking_water;
    const drinkable = dw === 'yes' || dw === 'treated' ? true
      : dw === 'no' || dw === 'conditional' ? false
        : match[1] === 'drinking_water' ? true : null;
    return { id: `${el.type}/${el.id}`, lat, lon, type: match[2], name: tags.name || '', drinkable };
  }).filter(Boolean);
}

export async function queryOverpass(url, query, signal) {
  const timeout = AbortSignal.timeout(OVERPASS_TIMEOUT_MS);
  const res = await netFetch(url, {
    method: 'POST',
    body: new URLSearchParams({ data: query }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) throw new Error(`${url}: status ${res.status}`);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`${url}: not JSON`); }
  if (!Array.isArray(json.elements)) throw new Error(`${url}: no elements`);
  if (json.remark && /error/i.test(json.remark) && json.elements.length === 0) throw new Error(`${url}: ${json.remark}`);
  return json.elements;
}

// Water points in a box; tries each Overpass server in turn until one answers
export async function fetchWaterPoints(bounds, signal, urls = OVERPASS_URLS) {
  const query = waterPointsQuery(bounds);
  const errors = [];
  for (const url of urls) {
    if (signal?.aborted) break;
    try {
      return parseWaterPoints(await queryOverpass(url, query, signal));
    } catch (e) {
      if (signal?.aborted) throw e;
      errors.push(e.message);
    }
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  throw new Error(`Water points service error: ${errors.join('; ')}`);
}
