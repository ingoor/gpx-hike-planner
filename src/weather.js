// Weather forecast per hiking day (issue #17). No React, so it can be tested on its own.
// Data: Open-Meteo (no API key). Forecast up to 15 days ahead, measured data for past days,
// and beyond the forecast the same dates averaged over the last 5 years ("typical weather").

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

// Split the hike into `days` parts of equal hiking time. Each day starts at the same clock time as day 1.
// points: [{ lat, lon, elevation, distance (km, cumulative) }]; totalHours: the app's total time.
// timeAt(distanceKm, ascentM) gives the planned hours up to a point (same model as the total).
// Returns [{ day, start, hours, fromKm, toKm, lat, lon, elevation, maxElevation, endLat, endLon }],
// where lat/lon/elevation are at the middle (in time) of that day's stage.
export function splitDays(points, totalHours, days, start, timeAt) {
  if (!points?.length || !start || !(totalHours >= 0) || !(days >= 1)) return [];
  // Planned hours from the start to each point, scaled so the last point is exactly totalHours
  let ascent = 0;
  const raw = points.map((p, i) => {
    if (i > 0 && p.segment === points[i - 1].segment) ascent += Math.max(0, p.elevation - points[i - 1].elevation);
    return timeAt(p.distance, ascent);
  });
  const scale = raw[raw.length - 1] > 0 ? totalHours / raw[raw.length - 1] : 0;
  const t = raw.map((v) => v * scale);
  const per = totalHours / days;
  const indexAt = (hours) => {
    const i = t.findIndex((v) => v >= hours);
    return i < 0 ? points.length - 1 : i;
  };
  return Array.from({ length: days }, (_, d) => {
    const a = indexAt(d * per);
    const b = indexAt((d + 1) * per);
    const mid = points[indexAt((d + 0.5) * per)];
    let maxElevation = -Infinity;
    for (let i = a; i <= b; i++) maxElevation = Math.max(maxElevation, points[i].elevation);
    const dayStart = new Date(start);
    dayStart.setDate(dayStart.getDate() + d);
    return {
      day: d + 1,
      start: dayStart,
      hours: per,
      fromKm: points[a].distance,
      toKm: points[b].distance,
      lat: mid.lat,
      lon: mid.lon,
      elevation: mid.elevation,
      maxElevation,
      endLat: points[b].lat,
      endLon: points[b].lon,
    };
  });
}

const HOURLY = ['temperature_2m', 'precipitation', 'precipitation_probability', 'wind_speed_10m', 'wind_gusts_10m', 'weather_code'];

async function fetchHourlyVars(base, lat, lon, startDate, endDate, signal) {
  // The archive has no precipitation probability
  const vars = base === ARCHIVE_URL ? HOURLY.filter((v) => v !== 'precipitation_probability') : HOURLY;
  const url = `${base}?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&hourly=${vars.join(',')}`
    + `&wind_speed_unit=kmh&start_date=${startDate}&end_date=${endDate}&timezone=auto`;
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Weather service error ${res.status}`);
  const json = await res.json();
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

// Hourly weather for one hiking day. Returns { source, years?, gridElevation, hours: [{ time, temp, precip, rainChance, wind, gust, code }] }
export async function fetchDayWeather(lat, lon, start, hours, signal, today = new Date()) {
  const keys = hourKeys(start, hours);
  const first = keys[0].slice(0, 10);
  const last = keys[keys.length - 1].slice(0, 10);
  const source = weatherSource(start, today);
  if (source !== 'history') {
    const { map, elevation } = await fetchHourlyVars(source === 'forecast' ? FORECAST_URL : ARCHIVE_URL, lat, lon, first, last, signal);
    const rows = keys.filter((k) => map.has(k)).map((k) => ({ time: k, ...map.get(k) }));
    if (!rows.some((r) => finite(r.temp))) throw new Error('No weather for these hours');
    // Measured past days: rain chance is 100 % where rain fell, else 0 %
    if (source === 'archive') rows.forEach((r) => { r.rainChance = finite(r.precip) ? (r.precip >= 0.1 ? 100 : 0) : null; });
    return { source, gridElevation: elevation, hours: rows };
  }
  // Typical weather: the same calendar hours in each of the last HISTORY_YEARS complete years
  const latestYear = today.getFullYear() - 1;
  const years = Array.from({ length: HISTORY_YEARS }, (_, i) => latestYear - i);
  const shift = (key, dy) => `${+key.slice(0, 4) - dy}${key.slice(4)}`;
  const y0 = +first.slice(0, 4);
  const results = await Promise.all(years.map((y) => fetchHourlyVars(ARCHIVE_URL, lat, lon, shift(first, y0 - y), shift(last, y0 - y), signal)
    .then((r) => ({ ...r, dy: y0 - y }))));
  const rows = keys.map((k) => {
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
    };
  });
  if (!rows.some((r) => finite(r.temp))) throw new Error('No past weather for these hours');
  return { source, years: `${years[years.length - 1]}–${years[0]}`, gridElevation: results[0]?.elevation, hours: rows };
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
