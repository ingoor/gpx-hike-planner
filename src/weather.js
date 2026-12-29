// Weather forecast per hiking day (issue #17). No React, so it can be tested on its own.
// Data: Open-Meteo (no API key). Forecast up to 15 days ahead, measured data for past days,
// and beyond the forecast the same dates averaged over the last 5 years ("typical weather").

import { netFetch } from './connection.js';
import { hourKeys, weatherSource } from './water.js';

const FORECAST_URL = 'https://api.open-meteo.com/v1/forecast';
const ARCHIVE_URL = 'https://archive-api.open-meteo.com/v1/archive';
const HISTORY_YEARS = 5;
const LAPSE_C_PER_M = 0.0065; // air cools about 6.5 °C per 1000 m of height

// Warning thresholds (metric)
export const HEAT_C = 30; // max temperature above this
export const FROST_C = 0; // min temperature (at the highest point of the day) at or below this
export const HEAVY_RAIN_DAY_MM = 10; // rain over the hiking hours
export const HEAVY_RAIN_HOUR_MM = 4; // rain in one hour
export const STRONG_WIND_KMH = 40; // mean wind
export const STRONG_GUST_KMH = 60; // gusts

// WMO weather codes -> symbol and label
const CODES = [
  [[0], '☀️', 'Clear'],
  [[1], '🌤️', 'Mainly clear'],
  [[2], '⛅', 'Partly cloudy'],
  [[3], '☁️', 'Overcast'],
  [[45, 48], '🌫️', 'Fog'],
  [[51, 53, 55, 56, 57], '🌦️', 'Drizzle'],
  [[61, 63, 80, 81], '🌧️', 'Rain'],
  [[65, 82], '🌧️', 'Heavy rain'],
  [[66, 67], '🌧️', 'Freezing rain'],
  [[71, 73, 75, 77, 85, 86], '🌨️', 'Snow'],
  [[95, 96, 99], '⛈️', 'Thunderstorm'],
];
export function describeCode(code) {
  const hit = CODES.find(([codes]) => codes.includes(code));
  return hit ? { symbol: hit[1], label: hit[2] } : { symbol: '–', label: 'Unknown' };
}

// Planned hours, ascent and descent from the start to each point. Hours are scaled so the last point
// is exactly totalHours. timeAt(distanceKm, ascentM, index) gives the planned hours up to a point.
export function trailProfile(points, totalHours, timeAt) {
  let up = 0;
  let down = 0;
  const ascent = [];
  const descent = [];
  const raw = points.map((p, i) => {
    if (i > 0 && p.segment === points[i - 1].segment) {
      const diff = p.elevation - points[i - 1].elevation;
      if (diff > 0) up += diff; else down -= diff;
    }
    ascent.push(up);
    descent.push(down);
    return timeAt(p.distance, up, i);
  });
  const scale = raw[raw.length - 1] > 0 ? totalHours / raw[raw.length - 1] : 0;
  const t = raw.map((v) => v * scale);
  const indexAtHours = (hours) => {
    const i = t.findIndex((v) => v >= hours - 1e-9);
    return i < 0 ? points.length - 1 : i;
  };
  return { t, ascent, descent, indexAtHours };
}

// Legs from boundary point indexes (bounds[0] = 0 ... bounds[n] = last) and each day's start time.
// Returns [{ day, start, hours, fromKm, toKm, distance, ascent, descent, fromIndex, toIndex,
//   lat, lon, elevation, maxElevation, endLat, endLon }]; lat/lon/elevation at the middle (in time) of the leg.
export function buildLegs(points, profile, bounds, starts) {
  const { t, ascent, descent, indexAtHours } = profile;
  return starts.map((start, d) => {
    const a = bounds[d];
    const b = bounds[d + 1];
    const mid = points[indexAtHours((t[a] + t[b]) / 2)];
    let maxElevation = -Infinity;
    for (let i = a; i <= b; i++) maxElevation = Math.max(maxElevation, points[i].elevation);
    return {
      day: d + 1,
      start,
      hours: t[b] - t[a],
      fromKm: points[a].distance,
      toKm: points[b].distance,
      distance: points[b].distance - points[a].distance,
      ascent: ascent[b] - ascent[a],
      descent: descent[b] - descent[a],
      fromIndex: a,
      toIndex: b,
      lat: mid.lat,
      lon: mid.lon,
      elevation: mid.elevation,
      maxElevation,
      endLat: points[b].lat,
      endLon: points[b].lon,
    };
  });
}

// Split the hike into `days` legs of equal hiking time (endsKm: optional typed end km per day, null = equal time). Each day starts at the same clock time as day 1.
// points: [{ lat, lon, elevation, distance (km, cumulative), segment }]; totalHours: the app's total time.
export function splitDays(points, totalHours, days, start, timeAt, endsKm = []) {
  if (!points?.length || !start || !(totalHours >= 0) || !(days >= 1)) return [];
  const profile = trailProfile(points, totalHours, timeAt);
  const indexAtKm = (km) => {
    const i = points.findIndex((p) => p.distance >= km);
    return i < 0 ? points.length - 1 : i;
  };
  const bounds = [0];
  for (let d = 1; d < days; d++) {
    const km = endsKm?.[d - 1];
    const idx = Number.isFinite(km) ? indexAtKm(km) : profile.indexAtHours((d * totalHours) / days);
    bounds.push(Math.max(bounds[d - 1], idx));
  }
  bounds.push(points.length - 1);
  const starts = Array.from({ length: days }, (_, d) => {
    const dayStart = new Date(start);
    dayStart.setDate(dayStart.getDate() + d);
    return dayStart;
  });
  return buildLegs(points, profile, bounds, starts);
}

const HOURLY = ['temperature_2m', 'precipitation', 'precipitation_probability', 'wind_speed_10m', 'wind_gusts_10m', 'weather_code',
  'apparent_temperature', 'shortwave_radiation'];

// The free service refuses many requests at once, and a hike of 5 days beyond the forecast takes 25: a few at a time,
// and a refused one is asked again after a moment
const AT_ONCE = 4;
const WAITS_MS = [2000, 6000];
let open = 0;
const queue = [];
const pause = (ms, signal) => new Promise((resolve, reject) => {
  const stop = () => { clearTimeout(timer); reject(signal.reason); };
  const timer = setTimeout(() => { signal?.removeEventListener('abort', stop); resolve(); }, ms);
  signal?.addEventListener('abort', stop, { once: true });
});
async function askWeather(url, signal) {
  if (open >= AT_ONCE) await new Promise((resolve) => { queue.push(resolve); }); // takes over the place of the one that ends
  else open += 1;
  try {
    for (let tries = 0; ; tries++) {
      signal?.throwIfAborted();
      let problem;
      try {
        const res = await netFetch(url, { signal });
        if (res.ok) return await res.json();
        problem = new Error(`Weather service error ${res.status}`);
        if (res.status !== 429 && res.status < 500) throw Object.assign(problem, { final: true });
      } catch (e) {
        if (signal?.aborted || e.final || e.name === 'OfflineError') throw e;
        problem = e;
      }
      if (tries === WAITS_MS.length) throw problem;
      await pause(WAITS_MS[tries], signal);
    }
  } finally {
    const next = queue.shift();
    if (next) next(); else open -= 1;
  }
}

async function fetchHourlyVars(base, lat, lon, startDate, endDate, signal) {
  // The archive has no precipitation probability
  const vars = base === ARCHIVE_URL ? HOURLY.filter((v) => v !== 'precipitation_probability') : HOURLY;
  const url = `${base}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=${vars.join(',')}`
    + `&wind_speed_unit=kmh&start_date=${startDate}&end_date=${endDate}&timezone=auto`;
  const json = await askWeather(url, signal);
  const h = json.hourly ?? {};
  const map = new Map();
  h.time?.forEach((time, i) => {
    map.set(time, {
      temp: h.temperature_2m?.[i],
      precip: h.precipitation?.[i],
      rainChance: h.precipitation_probability?.[i],
      wind: h.wind_speed_10m?.[i],
      gust: h.wind_gusts_10m?.[i],
      code: h.weather_code?.[i],
      // Feels-like temperature and sunshine (W/m²), for the heat risk (#45)
      feels: h.apparent_temperature?.[i],
      sun: h.shortwave_radiation?.[i],
    });
  });
  return { map, elevation: json.elevation };
}

const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const mean = (vs) => { const f = vs.filter(finite); return f.length ? f.reduce((a, b) => a + b, 0) / f.length : null; };
const mostCommon = (vs) => {
  const counts = new Map();
  vs.filter(finite).forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  let best = null;
  counts.forEach((n, v) => { if (best === null || n > counts.get(best) || (n === counts.get(best) && v > best)) best = v; });
  return best;
};

// Every hour key of the calendar days from `first` to `last` ("YYYY-MM-DD"), 00:00 to 23:00
export function wholeDayKeys(first, last) {
  const keys = [];
  const d = new Date(+first.slice(0, 4), +first.slice(5, 7) - 1, +first.slice(8, 10));
  const end = new Date(+last.slice(0, 4), +last.slice(5, 7) - 1, +last.slice(8, 10));
  const p = (n) => String(n).padStart(2, '0');
  while (d <= end) {
    const day = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    for (let h = 0; h < 24; h++) keys.push(`${day}T${p(h)}:00`);
    d.setDate(d.getDate() + 1);
  }
  return keys;
}

const HOUR_MS = 3600000;
const FORECAST_AGE_MS = 3 * HOUR_MS; // the weather models are worked out anew a few times a day
const TYPICAL_AGE_MS = 30 * 24 * HOUR_MS;
// Whether saved weather of a hiking day is worth loading again. w: { source, at (when it was loaded, ms) }
export function weatherIsOld(w, start, hours, now = Date.now()) {
  if (w.source === 'archive') return false; // measured
  if (!w.at) return true;
  if (w.at > start.getTime() + (hours + 24) * HOUR_MS) return false; // loaded after the day, so it will not change
  if (weatherSource(start, new Date(now)) !== w.source) return true; // such as a forecast where there was none yet
  return now - w.at > (w.source === 'forecast' ? FORECAST_AGE_MS : TYPICAL_AGE_MS);
}

// Hourly weather for one hiking day. Returns { source, years?, gridElevation, hours, allHours }:
// hours = the hiking hours (used for the summary), allHours = the whole calendar day(s), so the
// weather before the start and after the finish can be shown too (#31).
// Each hour: { time, temp, precip, rainChance, wind, gust, code, feels, sun }
export async function fetchDayWeather(lat, lon, start, hours, signal, today = new Date()) {
  const keys = hourKeys(start, hours);
  const first = keys[0].slice(0, 10);
  const last = keys[keys.length - 1].slice(0, 10);
  const dayKeys = wholeDayKeys(first, last);
  const hiking = new Set(keys);
  const source = weatherSource(start, today);
  if (source !== 'history') {
    const { map, elevation } = await fetchHourlyVars(source === 'forecast' ? FORECAST_URL : ARCHIVE_URL, lat, lon, first, last, signal);
    const all = dayKeys.filter((k) => map.has(k)).map((k) => ({ time: k, ...map.get(k) }));
    // Measured past days: rain chance is 100 % where rain fell, else 0 %
    if (source === 'archive') all.forEach((r) => { r.rainChance = finite(r.precip) ? (r.precip >= 0.1 ? 100 : 0) : null; });
    const rows = all.filter((r) => hiking.has(r.time));
    if (!rows.some((r) => finite(r.temp))) throw new Error('No weather for these hours');
    return { source, gridElevation: elevation, hours: rows, allHours: all };
  }
  // Typical weather: the same calendar hours in each of the last HISTORY_YEARS complete years
  const latestYear = today.getFullYear() - 1;
  const years = Array.from({ length: HISTORY_YEARS }, (_, i) => latestYear - i);
  const shift = (key, dy) => `${+key.slice(0, 4) - dy}${key.slice(4)}`;
  const y0 = +first.slice(0, 4);
  const results = await Promise.all(years.map((y) => fetchHourlyVars(ARCHIVE_URL, lat, lon, shift(first, y0 - y), shift(last, y0 - y), signal)
    .then((r) => ({ ...r, dy: y0 - y }))));
  const all = dayKeys.map((k) => {
    const samples = results.map(({ map, dy }) => map.get(shift(k, dy))).filter(Boolean);
    const precs = samples.map((v) => v.precip).filter(finite);
    return {
      time: k,
      temp: mean(samples.map((v) => v.temp)),
      precip: mean(precs),
      rainChance: precs.length ? Math.round((precs.filter((p) => p >= 0.1).length / precs.length) * 100) : null,
      wind: mean(samples.map((v) => v.wind)),
      gust: mean(samples.map((v) => v.gust)),
      code: mostCommon(samples.map((v) => v.code)),
      feels: mean(samples.map((v) => v.feels)),
      sun: mean(samples.map((v) => v.sun)),
    };
  });
  const rows = all.filter((r) => hiking.has(r.time));
  if (!rows.some((r) => finite(r.temp))) throw new Error('No past weather for these hours');
  return { source, years: `${years[years.length - 1]}–${years[0]}`, gridElevation: results[0]?.elevation, hours: rows, allHours: all };
}

// Day summary and warnings. maxElevation: highest point of the day's stage; gridElevation: height
// the weather model uses for this place. Frost is checked at the highest point.
export function summarizeDay(hours, { maxElevation, gridElevation } = {}) {
  const pick = (k) => hours.map((h) => h[k]).filter(finite);
  const temps = pick('temp');
  const precs = pick('precip');
  const chances = pick('rainChance');
  const winds = pick('wind');
  const gusts = pick('gust');
  const codes = pick('code');
  const summary = {
    minTemp: temps.length ? Math.min(...temps) : null,
    maxTemp: temps.length ? Math.max(...temps) : null,
    precip: precs.length ? precs.reduce((a, b) => a + b, 0) : null,
    maxHourPrecip: precs.length ? Math.max(...precs) : null,
    rainChance: chances.length ? Math.max(...chances) : null,
    wind: winds.length ? Math.max(...winds) : null,
    gust: gusts.length ? Math.max(...gusts) : null,
    // The most severe code of the day (WMO codes grow with severity)
    code: codes.length ? Math.max(...codes) : null,
  };
  const lift = finite(maxElevation) && finite(gridElevation) ? Math.max(0, maxElevation - gridElevation) : 0;
  summary.minTempHigh = summary.minTemp === null ? null : summary.minTemp - lift * LAPSE_C_PER_M;
  summary.highPointM = lift > 0 ? maxElevation : null;

  const warnings = [];
  if (summary.maxTemp !== null && summary.maxTemp > HEAT_C) warnings.push(`Heat: up to ${summary.maxTemp.toFixed(0)} °C. Start early and carry extra water.`);
  if ((summary.precip ?? 0) >= HEAVY_RAIN_DAY_MM || (summary.maxHourPrecip ?? 0) >= HEAVY_RAIN_HOUR_MM) {
    warnings.push(`Heavy rain: ${summary.precip.toFixed(1)} mm over the hiking hours.`);
  }
  if (codes.some((c) => c >= 95)) warnings.push('Thunderstorms possible. Avoid ridges and summits.');
  if ((summary.wind ?? 0) >= STRONG_WIND_KMH || (summary.gust ?? 0) >= STRONG_GUST_KMH) {
    warnings.push(`Strong wind: ${Math.round(summary.wind ?? 0)} km/h, gusts ${Math.round(summary.gust ?? 0)} km/h.`);
  }
  if (summary.minTempHigh !== null && summary.minTempHigh <= FROST_C) {
    warnings.push(summary.highPointM
      ? `Frost: about ${summary.minTempHigh.toFixed(0)} °C at the highest point (${Math.round(summary.highPointM)} m).`
      : `Frost: down to ${summary.minTemp.toFixed(0)} °C.`);
  }
  return { ...summary, warnings };
}
