// "Send to my Garmin": sends the trail to a private service that creates a course in one Garmin account. A device can use
// it only after it was opened once with the link that holds the key (#garmin=…); other devices never see the feature.
import { useSyncExternalStore } from 'react';
import { netFetch } from './connection.js';

export const GARMIN_ADDRESS = 'https://garmin-courses.ingoor.workers.dev';
export const GARMIN_PREFIX = '#garmin=';
const STORED = 'hike-planner-garmin';
const TIMEOUT_MS = 90000;
export const MAX_POINTS = 10000; // the service takes 12,000
const MAX_NAME = 128; // Garmin refuses longer names
const MAX_STOPS = 190; // watches are reported to take about 200 points in a course
const MAX_LABEL = 15; // what a watch keeps of a point's name

export const readKey = (text) => /^[\w-]{40,64}$/.exec(String(text).split(GARMIN_PREFIX).pop().trim())?.[0] ?? null;
// The part after "#" is never sent to a server
export const garminLink = (key) => `${window.location.origin}${window.location.pathname}${GARMIN_PREFIX}${key}`;

const load = () => { try { return localStorage.getItem(STORED); } catch { return null; } };
let current = load();
const viewers = new Set();
const watch = (viewer) => { viewers.add(viewer); return () => { viewers.delete(viewer); }; };
function setKey(key) {
  current = key;
  try { if (key) localStorage.setItem(STORED, key); else localStorage.removeItem(STORED); } catch { /* only until the app is closed */ }
  viewers.forEach((v) => v());
}
// Connected or disconnected in another tab, or in the installed app of the same browser
globalThis.addEventListener?.('storage', (e) => { if (e.key === STORED || e.key === null) { current = load(); viewers.forEach((v) => v()); } });
// The key of this device, or null when it is not connected
export const useGarminKey = () => useSyncExternalStore(watch, () => current);
export const disconnectGarmin = () => setKey(null);

export class GarminError extends Error {
  // kind: 'unreachable' | 'key' (not known to the service) | 'signin' (Garmin wants a new sign-in) | 'busy' | 'garmin' | 'request'
  constructor(kind) { super(`Garmin: ${kind}`); this.name = 'GarminError'; this.kind = kind; }
}

const sendOnline = (url, options) => netFetch(url, { ...options, signal: AbortSignal.timeout(TIMEOUT_MS) });
async function ask(key, path, body, send = sendOnline) {
  let res;
  let answer;
  try {
    res = await send(GARMIN_ADDRESS + path, {
      method: body ? 'POST' : 'GET', cache: 'no-store', body: body && JSON.stringify(body),
      headers: { Authorization: `Bearer ${key}`, ...(body && { 'Content-Type': 'application/json' }) },
    });
    answer = await res.json();
  } catch { throw new GarminError('unreachable'); }
  if (!res.ok) throw new GarminError(answer?.error ?? 'garmin');
  return answer;
}

// Connects this device, once the service knows the key. That Garmin wants a new sign-in does not matter here
export async function connectGarmin(key, send) {
  await ask(key, '/status', undefined, send).catch((e) => { if (e.kind !== 'signin') throw e; });
  setKey(key);
}
export const sendCourse = async (key, course, send) => (await ask(key, '/course', course, send)).course;

const thin = (points) => {
  const step = Math.ceil(points.length / (MAX_POINTS - 1));
  return step > 1 ? points.filter((_, i) => i % step === 0 || i === points.length - 1) : points;
};
// Water and resupply points in the few letters a watch shows, with the distance off the trail: "Spring? 1.2km".
// "?": not sure that there is water or food
const SHORT = {
  'Drinking water': 'Water', 'Water point': 'Water', 'Water tap': 'Tap', 'Public toilets': 'Toilets', 'Fuel station': 'Fuel', 'Fuel station, no shop': 'Fuel',
  'Beach or park shower': 'Shower', 'Railway station': 'Station', 'Other place of worship': 'Worship', 'Fire station': 'Firemen',
  Supermarket: 'Market', 'Convenience store': 'Shop', 'General store': 'Shop', 'Village grocery': 'Shop', 'Farm shop': 'Farm', Greengrocer: 'Fruit', Restaurant: 'Food', 'Fast food': 'Food',
};
export function stopName(p) {
  const m = Math.round(p.offTrailM / 10) * 10;
  const off = m < 50 ? '' : m < 1000 ? ` ${m}m` : ` ${(m / 1000).toFixed(1)}km`;
  const unsure = p.confidence ? p.confidence === 'possible' : p.drinkable !== true; // lists of older plans have no confidence
  const end = `${unsure ? '?' : ''}${off}`;
  return `${(SHORT[p.type] ?? p.type).slice(0, MAX_LABEL - end.length)}${end}`;
}
const RANK = { confirmed: 0, likely: 1, possible: 2 };
// When there are too many, the surest and nearest stay
const best = (stops) => (stops.length <= MAX_STOPS ? stops
  : [...stops].sort((a, b) => (RANK[a.confidence] ?? 2) - (RANK[b.confidence] ?? 2) || a.offTrailM - b.offTrailM).slice(0, MAX_STOPS));
// Those of one part of the trail. `at`: where along that part, from 0 to 1
function stopsOf(water, resupply, from, to) {
  const all = [...water.filter((p) => p.drinkable !== false).map((p) => ({ ...p, kind: 'WATER' })), ...resupply.map((p) => ({ ...p, kind: 'FOOD' }))];
  const within = all.filter((p) => p.atKm >= from.distance && p.atKm <= to.distance);
  return best(within).map((p) => ({
    name: stopName(p), type: p.kind, lat: p.lat, lon: p.lon, at: to.distance > from.distance ? (p.atKm - from.distance) / (to.distance - from.distance) : 0,
  }));
}

// The courses of a plan: the whole trail, or one for each day. `id` names this sending: sent again with the same id, a
// course that already reached Garmin is not made twice.
// points: [{ lat, lon, elevation, distance }], days: [{ day, fromIndex, toIndex }], water, resupply: the points shown
export function coursesOf({ id, name, points, days, perDay, water = [], resupply = [] }) {
  const parts = perDay ? days : [{ fromIndex: 0, toIndex: points.length - 1 }];
  return parts.map(({ day, fromIndex, toIndex }) => ({
    id: `${id}-${day ?? 'all'}`,
    // The day first: a watch shows only the start of a long name
    name: `${day ? `Day ${day} ` : ''}${name.trim()}`.slice(0, MAX_NAME).trim(),
    points: thin(points.slice(fromIndex, toIndex + 1))
      .map((p) => [Number(p.lat.toFixed(6)), Number(p.lon.toFixed(6)), Number.isFinite(p.elevation) ? Math.round(p.elevation * 10) / 10 : null]),
    stops: stopsOf(water, resupply, points[fromIndex], points[toIndex]),
  }));
}
