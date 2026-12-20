import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import { MapContainer, TileLayer, LayersControl, LayerGroup, Polyline, ScaleControl, CircleMarker, Tooltip as MapTooltip, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import {
  LPH_FALLBACK, LPH_MIN, LPH_MAX, LPH_COOL_TEMP, LPH_HOT_TEMP,
  WATER_TYPES, litresPerHourFromTemp, hikingWater, ascentWater, ASCENT_ML_DEFAULT, ASCENT_ML_MAX, fetchHikeTemperature, fetchWaterPoints,
} from './water.js';
import { isFitFile, parseFitRecords, parseFitTotals } from './fit.js';
import {
  MOVING_SPEED_DEFAULT, MOVING_SPEED_MIN, MOVING_SPEED_MAX, BREAK_MIN_PER_KM_DEFAULT, BREAK_MIN_PER_100M_DEFAULT,
  BREAK_INPUT_MAX, RECORDED_MOVING_KMH, estimateTiming, recordedTiming, recordedSpeedByGrade,
} from './timing.js';
import {
  BODY_WEIGHT_DEFAULT_KG, BODY_WEIGHT_MIN, BODY_WEIGHT_MAX, PACK_WEIGHT_MAX, packTimeFactor,
  PACK_BREAK_MIN_PER_KG_HOUR_DEFAULT, PACK_BREAK_INPUT_MAX, packBreakHours,
} from './pack.js';
import { daylightCheck, planDaylightDays, STOP_BEFORE_SUNSET_MIN_DEFAULT, MORNING_START_DEFAULT } from './daylight.js';
import { findKeySections } from './climbs.js';
import { splitDays, fetchDayWeather, summarizeDay, describeCode } from './weather.js';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, ReferenceDot, ReferenceArea, ComposedChart, Bar, Legend } from 'recharts';

// ---------- Constants ----------
const SLOPE_WINDOW_M = 50; // slopes are measured over at least this distance
const SLOPE_LEGEND = [
  ['#22c55e', 'Easy (<5%)'],
  ['#eab308', 'Moderate (5-15%)'],
  ['#f97316', 'Challenging (15-30%)'],
  ['#ef4444', 'Difficult (>30%)'],
];

// ---------- Pure helpers (exported for testing) ----------

// Haversine distance in km
export function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371;
  const dLat = (lat2 - lat1) * Math.PI / 180;
  const dLon = (lon2 - lon1) * Math.PI / 180;
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

// Date -> "YYYY-MM-DDTHH:mm" in LOCAL time (value format for <input type="datetime-local">)
export function toDateTimeLocalValue(date) {
  const p = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

// "YYYY-MM-DDTHH:mm" -> Date in LOCAL time (parsed explicitly, no browser guessing)
export function parseDateTimeLocal(value) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(value || '');
  if (!m) return null;
  return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
}

// Hours (decimal) -> whole minutes. Everything time-related is shown from this one value.
export function hoursToMinutes(hours) {
  return Math.round(Number(hours) * 60);
}

// Whole minutes -> "3 hours 1 minute"; minutes never reach 60
export function formatDuration(totalMinutes) {
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  return `${h} ${h === 1 ? 'hour' : 'hours'} ${m} ${m === 1 ? 'minute' : 'minutes'}`;
}

export function formatDateTime(date) {
  const d = date.toLocaleDateString(undefined, { weekday: 'short', year: 'numeric', month: 'short', day: 'numeric' });
  const t = date.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  return `${d} at ${t}`;
}

// Finish = start + duration rounded to whole minutes, so it always matches the displayed duration
export function computeFinish(startDate, estimatedHours) {
  return new Date(startDate.getTime() + hoursToMinutes(estimatedHours) * 60000);
}

// Slope (%) for every segment i -> i+1, measured over a window of at least `windowM` metres
// centred on the segment midpoint. Avoids Infinity and spikes from points that are very close.
// points: [{ distance (km), elevation (m) }]
export function computeSegmentSlopes(points, windowM = SLOPE_WINDOW_M) {
  const n = points.length;
  const slopes = [];
  if (n < 2) return slopes;
  const d = points.map((p) => p.distance * 1000);
  const half = windowM / 2;
  let a = 0;
  let b = 1;
  for (let i = 0; i < n - 1; i++) {
    const mid = (d[i] + d[i + 1]) / 2;
    // a: last point at or before mid - half
    while (a + 1 < n && d[a + 1] <= mid - half) a++;
    // b: first point at or after mid + half
    if (b < a + 1) b = a + 1;
    while (b < n - 1 && d[b] < mid + half) b++;
    let lo = a;
    let hi = b;
    // Near the ends the window is shifted inward to keep its full length
    while (d[hi] - d[lo] < windowM && (lo > 0 || hi < n - 1)) {
      if (hi < n - 1) hi++;
      else lo--;
    }
    const span = d[hi] - d[lo];
    slopes.push(span > 0 ? ((points[hi].elevation - points[lo].elevation) / span) * 100 : 0);
  }
  return slopes;
}

export function slopeColor(slopePercent) {
  const s = Math.abs(slopePercent);
  if (s < 5) return '#22c55e';
  if (s < 15) return '#eab308';
  if (s < 30) return '#f97316';
  return '#ef4444';
}

// Groups consecutive points into polylines of one colour. A gap between segments (slope null) starts a new line.
export function buildTrailLines(points, slopes) {
  const lines = [];
  let current = null;
  slopes.forEach((slope, i) => {
    if (slope === null) { current = null; return; }
    const color = slopeColor(slope);
    if (!current || current.color !== color) {
      current = { color, positions: [[points[i].lat, points[i].lon]] };
      lines.push(current);
    }
    current.positions.push([points[i + 1].lat, points[i + 1].lon]);
  });
  return lines;
}

// Colour stops for the elevation graph line, coloured by slope like the map track.
// Offsets are fractions of the total distance; each colour change gets two stops so the colours do not blend.
// A gap between segments (slope null) is grey.
export function buildSlopeGradientStops(points, slopes) {
  const total = points.length ? points[points.length - 1].distance : 0;
  if (!(total > 0)) return [];
  const stops = [];
  let prevColor = null;
  slopes.forEach((slope, i) => {
    const color = slope === null ? '#9ca3af' : slopeColor(slope);
    if (color === prevColor) return;
    const offset = points[i].distance / total;
    if (prevColor !== null) stops.push({ offset, color: prevColor });
    stops.push({ offset, color });
    prevColor = color;
  });
  if (prevColor !== null) stops.push({ offset: 1, color: prevColor });
  return stops;
}

export function analyzeGpx(gpxText) {
  const xmlDoc = new DOMParser().parseFromString(gpxText, 'text/xml');
  // Groups of points in file order: every <rte> if the file has routes, otherwise every <trkseg> of every <trk>
  let groups = Array.from(xmlDoc.getElementsByTagName('rte'))
    .map((rte) => Array.from(rte.getElementsByTagName('rtept')));
  if (!groups.some((g) => g.length > 0)) {
    groups = Array.from(xmlDoc.getElementsByTagName('trkseg'))
      .map((seg) => Array.from(seg.getElementsByTagName('trkpt')));
  }
  return analyzePointGroups(groups.map((nodes) => nodes.map((node) => {
    const eleNode = node.getElementsByTagName('ele')[0];
    const timeNode = node.getElementsByTagName('time')[0];
    const time = timeNode ? new Date(timeNode.textContent || '') : null;
    return {
      lat: parseFloat(node.getAttribute('lat') || '0'),
      lon: parseFloat(node.getAttribute('lon') || '0'),
      elevation: parseFloat(eleNode ? eleNode.textContent || '0' : '0'),
      time: time && !Number.isNaN(time.getTime()) ? time : null,
    };
  })));
}

// Garmin FIT course or activity file (ArrayBuffer). All points form one segment.
// Points without altitude take the nearest known altitude (0 m if the file has none at all).
export function analyzeFit(buffer) {
  const records = parseFitRecords(buffer);
  let last = records.find((r) => r.elevation !== null)?.elevation ?? 0;
  const points = records.map((r) => {
    if (r.elevation !== null) last = r.elevation;
    return { lat: r.lat, lon: r.lon, elevation: last, time: r.time };
  });
  const result = analyzePointGroups([points]);
  // Ascent and descent as the watch recorded them, for the actual vs. planned comparison (#22)
  if (result) result.stats.watchTotals = parseFitTotals(buffer);
  return result;
}

// Groups of { lat, lon, elevation } in file order -> analysis. A gap between groups adds nothing.
export function analyzePointGroups(inputGroups) {
  const groups = inputGroups.filter((g) => g.length > 0);
  if (groups.length === 0) return null;
  // Actual moving and break time, when the file has time stamps (a recorded hike)
  const recorded = recordedTiming(groups, (a, b) => calculateDistance(a.lat, a.lon, b.lat, b.lon));

  const points = [];
  let totalDistance = 0;
  let totalAscent = 0;
  let totalDescent = 0;
  let maxElevation = -Infinity;
  let minElevation = Infinity;

  groups.forEach((nodes, segment) => {
    nodes.forEach(({ lat, lon, elevation, time }, k) => {
      maxElevation = Math.max(maxElevation, elevation);
      minElevation = Math.min(minElevation, elevation);
      // The gap between two segments adds no distance, ascent or descent
      if (k > 0) {
        const prev = points[points.length - 1];
        totalDistance += calculateDistance(prev.lat, prev.lon, lat, lon);
        const diff = elevation - prev.elevation;
        if (diff > 0) totalAscent += diff;
        else totalDescent -= diff;
      }
      points.push({ index: points.length, segment, lat, lon, elevation, distance: totalDistance, time: time ?? null });
    });
  });

  // slopes[i] is for the line from point i to i+1; null across a gap between segments.
  // Slope windows never span a gap.
  const slopes = [];
  let start = 0;
  for (let i = 1; i <= points.length; i++) {
    if (i === points.length || points[i].segment !== points[start].segment) {
      slopes.push(...computeSegmentSlopes(points.slice(start, i)));
      if (i < points.length) slopes.push(null);
      start = i;
    }
  }
  const real = slopes.filter((v) => v !== null);
  const maxAscentSlope = Math.max(0, ...real);
  const maxDescentSlope = Math.max(0, ...real.map((v) => -v));
  const elevationRange = maxElevation - minElevation;
  const averageSlope = totalDistance > 0 ? ((totalAscent + totalDescent) / (totalDistance * 1000)) * 100 : 0;

  let difficulty;
  if (elevationRange > 500 || totalAscent > 800) {
    difficulty = 'Hard - Significant elevation gain and challenging terrain';
  } else if (elevationRange > 300 || totalAscent > 500) {
    difficulty = 'Moderate - Notable elevation changes with some challenging sections';
  } else {
    difficulty = 'Easy to Moderate - Manageable elevation changes suitable for most hikers';
  }

  return {
    points,
    slopes,
    stats: {
      totalDistance, totalAscent, totalDescent, maxElevation, minElevation, elevationRange,
      maxAscentSlope, maxDescentSlope, averageSlope, difficulty, recorded,
      gradeSpeeds: recorded ? recordedSpeedByGrade(points, slopes) : null,
    },
  };
}

// Zooms the map to fit the trail whenever a new trail is loaded
function FitBounds({ bounds }) {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(bounds, { padding: [20, 20] });
  }, [map, bounds]);
  return null;
}

// Index of the trail point nearest to a screen position, or null if none is within maxPx pixels.
// toPixel(point) -> { x, y }
export function nearestPointIndex(points, toPixel, x, y, maxPx) {
  let best = null;
  let bestD2 = maxPx * maxPx;
  points.forEach((p, i) => {
    const px = toPixel(p);
    const d2 = (px.x - x) ** 2 + (px.y - y) ** 2;
    if (d2 <= bestD2) { bestD2 = d2; best = i; }
  });
  return best;
}

// Keeps the map's size right when its box changes (maximise / restore, window resize).
// After maximising or restoring (fitKey changes), the whole trail is fitted into the new size.
function MapResize({ bounds, fitKey }) {
  const map = useMap();
  const fittedKey = useRef(fitKey);
  useEffect(() => {
    const observer = new ResizeObserver(() => {
      map.invalidateSize();
      if (fittedKey.current !== fitKey) {
        fittedKey.current = fitKey;
        map.fitBounds(bounds, { padding: [20, 20] });
      }
    });
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map, bounds, fitKey]);
  return null;
}

const WATER_POINT_MAX_M = 2000; // water points farther than this from the trail are not loaded
// Off-trail filter choices (m) and the default (#25)
const WATER_POINT_FILTER_M = [100, 250, 500, 1000, 2000];
const WATER_POINT_FILTER_DEFAULT_M = 500;

// For each water point: distance along the trail (km) of the nearest trail point and how far off the trail it is (m).
// Points more than maxM from the trail are dropped. Sorted by distance along the trail.
export function waterPointsAlongTrail(waterPoints, trailPoints, maxM = WATER_POINT_MAX_M) {
  return waterPoints.map((wp) => {
    let best = Infinity;
    let at = 0;
    trailPoints.forEach((p) => {
      const d = calculateDistance(wp.lat, wp.lon, p.lat, p.lon);
      if (d < best) { best = d; at = p.distance; }
    });
    return { ...wp, offTrailM: best * 1000, atKm: at };
  }).filter((wp) => wp.offTrailM <= maxM).sort((a, b) => a.atKm - b.atKm);
}

const WATER_POINT_COLOR = { true: '#0284c7', false: '#9ca3af', null: '#38bdf8' };

const GROUP_MIN = 1;
const GROUP_MAX = 30;
const DAYS_MIN = 1;
const DAYS_MAX = 30;
const NO_PLAN = { legs: [], startMoved: false, tooLong: false };
const NO_DAY_ENDS = [];

// Whole number from an input value, kept within min..max (min when empty or not a number)
function clampInt(value, min, max) {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && value !== '' ? Math.min(max, Math.max(min, n)) : min;
}

// Typed number -> within [min, max]; empty or invalid gives min
function clampNumber(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) && value !== '' ? Math.min(max, Math.max(min, n)) : min;
}

const HOVER_RADIUS_PX = 25; // how close the mouse must be to the track on the map

// Reports the trail point under the mouse on the map
function MapHover({ points, onHover }) {
  const map = useMapEvents({
    mousemove(e) {
      const { x, y } = e.containerPoint;
      onHover(nearestPointIndex(points, (p) => map.latLngToContainerPoint([p.lat, p.lon]), x, y, HOVER_RADIUS_PX));
    },
    mouseout() { onHover(null); },
  });
  return null;
}

// ---------- Component ----------

// ---------- Recorded file: actual vs. planned (#22) ----------
function Delta({ planned, actual, unit, digits = 0, time = false }) {
  if (planned === null || actual === null || planned === undefined || actual === undefined) return <td className="text-right">–</td>;
  const diff = actual - planned;
  const pct = planned !== 0 ? Math.round((diff / planned) * 100) : null;
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '±';
  const abs = Math.abs(diff);
  const text = time ? formatDuration(Math.round(abs)) : `${abs.toFixed(digits)} ${unit}`;
  return <td className="text-right">{sign}{text}{pct !== null && ` (${sign}${Math.abs(pct)} %)`}</td>;
}

function ActualVsPlanned({ s, timing, recorded, onUseSpeed }) {
  const watch = s.watchTotals;
  const actualAscent = watch?.ascent ?? s.totalAscent;
  const actualDescent = watch?.descent ?? s.totalDescent;
  const rows = [
    ['Moving speed', `${timing.packSpeed.toFixed(1)} km/h`, recorded.movingKmh ? `${recorded.movingKmh.toFixed(1)} km/h` : '–',
      <Delta key="d" planned={timing.packSpeed} actual={recorded.movingKmh} unit="km/h" digits={1} />],
    ['Moving time', formatDuration(timing.movingMinutes), formatDuration(recorded.movingMinutes),
      <Delta key="d" planned={timing.movingMinutes} actual={recorded.movingMinutes} time />],
    ['Break time', formatDuration(timing.breakMinutes), formatDuration(recorded.breakMinutes),
      <Delta key="d" planned={timing.breakMinutes} actual={recorded.breakMinutes} time />],
    ['Total time', formatDuration(timing.minutes), formatDuration(recorded.minutes),
      <Delta key="d" planned={timing.minutes} actual={recorded.minutes} time />],
    ['Ascent', `${Math.round(s.totalAscent)} m`, `${Math.round(actualAscent)} m`,
      <Delta key="d" planned={s.totalAscent} actual={actualAscent} unit="m" />],
    ['Descent', `${Math.round(s.totalDescent)} m`, `${Math.round(actualDescent)} m`,
      <Delta key="d" planned={s.totalDescent} actual={actualDescent} unit="m" />],
  ];
  return (
    <div className="mt-3 pt-3 border-t">
      <h3 className="font-semibold text-blue-800">Recorded in This File: Actual vs. Planned</h3>
      <table className="w-full text-sm mt-1">
        <thead>
          <tr className="text-left">
            <th className="font-semibold"></th>
            <th className="font-semibold text-right">Planned</th>
            <th className="font-semibold text-right">Actual</th>
            <th className="font-semibold text-right">Difference</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([label, planned, actual, delta]) => (
            <tr key={label} className="border-t">
              <td>{label}</td>
              <td className="text-right">{planned}</td>
              <td className="text-right">{actual}</td>
              {delta}
            </tr>
          ))}
        </tbody>
      </table>
      {s.gradeSpeeds && (
        <table className="w-full text-sm mt-3">
          <thead>
            <tr className="text-left">
              <th className="font-semibold">Moving speed by grade</th>
              <th className="font-semibold text-right">Distance</th>
              <th className="font-semibold text-right">Actual</th>
              <th className="font-semibold text-right">vs. planned</th>
            </tr>
          </thead>
          <tbody>
            {s.gradeSpeeds.map((g) => (
              <tr key={g.label} className="border-t">
                <td>{g.label}</td>
                <td className="text-right">{g.km.toFixed(1)} km</td>
                <td className="text-right">{g.kmh === null ? '–' : `${g.kmh.toFixed(1)} km/h`}</td>
                {g.kmh === null ? <td className="text-right">–</td> : <Delta planned={timing.packSpeed} actual={g.kmh} unit="km/h" digits={1} />}
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {recorded.movingKmh && Math.abs(recorded.movingKmh - timing.packSpeed) >= 0.05 && (
        <button
          type="button"
          className="mt-2 px-3 py-1 rounded bg-blue-600 text-white text-sm"
          onClick={() => onUseSpeed(recorded.movingKmh)}
        >
          Use {recorded.movingKmh.toFixed(1)} km/h as my moving speed
        </button>
      )}
      <p className="text-xs text-gray-500 mt-1">
        Planned = this app's estimate for the same track. Moving = walking at {RECORDED_MOVING_KMH} km/h or more; pauses over 10 minutes and nights are left out.
        Actual ascent and descent: {watch ? 'as the watch recorded them (FIT session totals)' : 'from the recorded elevation (the file has no watch totals), so they match the plan'}.
        Grades are measured over at least {SLOPE_WINDOW_M} m. The button sets the speed field; with a pack, the pack slowdown still applies on top.
      </p>
    </div>
  );
}

// ---------- Key climbs and descents (#21) ----------
function KeySections({ sections, selected, onSelect }) {
  const rows = [...sections.climbs, ...sections.descents];
  if (rows.length === 0) {
    return <p className="mt-3 pt-3 border-t text-sm">No long steep sections (10 % or more over at least 20 m of height).</p>;
  }
  return (
    <div className="mt-3 pt-3 border-t">
      <h4 className="font-medium text-amber-800">Key Climbs and Descents</h4>
      <ul className="mt-1 space-y-1 text-sm">
        {rows.map((x) => (
          <li key={x.id}>
            <button
              type="button"
              onClick={() => onSelect(x.id)}
              className={`w-full text-left px-2 py-1 rounded border ${selected === x.id ? 'bg-amber-200 border-amber-400' : 'bg-white border-amber-200'}`}
            >
              <strong className={x.kind === 'climb' ? 'text-red-700' : 'text-blue-700'}>{x.id}</strong>{' '}
              km {x.fromKm.toFixed(1)}–{x.toKm.toFixed(1)}: {x.lengthKm.toFixed(1)} km,{' '}
              {x.kind === 'climb' ? '+' : '−'}{Math.round(Math.abs(x.heightM))} m, average {Math.abs(x.avgSlope).toFixed(0)} %, max {Math.abs(x.maxSlope).toFixed(0)} %
            </button>
          </li>
        ))}
      </ul>
      <p className="text-xs text-gray-500 mt-1">
        Longest continuous sections of 10 % or more (flatter pieces under 100 m do not break a section), ranked by height. Click one to show it on the profile and map.
      </p>
    </div>
  );
}

// ---------- Multi-day split view (#20) ----------
function EndKmInput({ leg, totalKm, onEndKm }) {
  // Remounted (key) whenever the day's end changes, so it always starts from the current value
  const [text, setText] = useState(leg.toKm.toFixed(1));
  const commit = () => {
    const km = Number(text.replace(',', '.'));
    if (Number.isFinite(km) && km > 0 && km < totalKm) onEndKm(leg.day - 1, km);
    else setText(leg.toKm.toFixed(1));
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={`Day ${leg.day} ends at km`}
      className="w-16 border rounded px-1 text-right"
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
    />
  );
}

function DaySplit({ legs, water, groupSize, totalKm, selected, onSelect, onEndKm, onReset }) {
  const fmtTime = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const litres = (v) => `${v.toFixed(1)} L${groupSize > 1 ? ` (${(v * groupSize).toFixed(1)} L group)` : ''}`;
  return (
    <div className="mb-6 p-4 bg-indigo-50 rounded-lg">
      <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
        <h2 className="text-xl font-semibold text-indigo-800">Day by Day</h2>
        <button type="button" className="text-sm text-indigo-700 underline" onClick={onReset}>Reset day ends</button>
      </div>
      <div className="flex flex-wrap gap-2 mb-3">
        {legs.map((leg) => (
          <button
            key={leg.day}
            type="button"
            onClick={() => onSelect(leg.day)}
            className={`px-3 py-1 rounded-full border text-sm ${selected === leg.day ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-indigo-800 border-indigo-300'}`}
          >
            Day {leg.day}: {leg.distance.toFixed(1)} km
          </button>
        ))}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left">
              <th className="font-semibold">Day</th>
              <th className="font-semibold">From–to km</th>
              <th className="font-semibold text-right">Distance</th>
              <th className="font-semibold text-right">Ascent</th>
              <th className="font-semibold text-right">Descent</th>
              <th className="font-semibold text-right">Time</th>
              <th className="font-semibold text-right">Start–finish</th>
              <th className="font-semibold text-right">Water</th>
              <th className="font-semibold text-right">Water so far</th>
            </tr>
          </thead>
          <tbody>
            {legs.map((leg, i) => (
              <tr
                key={leg.day}
                className={`border-t cursor-pointer ${selected === leg.day ? 'bg-indigo-100' : ''}`}
                onClick={(e) => { if (e.target.tagName !== 'INPUT') onSelect(leg.day); }}
              >
                <td>{leg.day}</td>
                <td>
                  {leg.fromKm.toFixed(1)}–{i < legs.length - 1
                    ? <EndKmInput key={leg.toKm} leg={leg} totalKm={totalKm} onEndKm={onEndKm} />
                    : leg.toKm.toFixed(1)}
                </td>
                <td className="text-right">{leg.distance.toFixed(1)} km</td>
                <td className="text-right">{Math.round(leg.ascent)} m</td>
                <td className="text-right">{Math.round(leg.descent)} m</td>
                <td className="text-right">{formatDuration(hoursToMinutes(leg.hours))}</td>
                <td className="text-right">{fmtTime(leg.start)}–{fmtTime(computeFinish(leg.start, leg.hours))}</td>
                <td className="text-right">{water[i] ? litres(water[i].perPerson) : '–'}</td>
                <td className="text-right">{water[i] ? litres(water[i].cumulative) : '–'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-gray-500 mt-2">
        Type where a day ends (km) and press Enter; the days after it are planned again from there. Days you leave alone follow the plan (daylight, or equal hiking time). Water per person: hiking + ascent + the night after that day.
        Click a day to highlight it on the map and the elevation profile; dots on the map mark the end of each day.
      </p>
    </div>
  );
}

// ---------- Daylight at the finish (#19) ----------
const DAYLIGHT_STYLE = {
  green: 'bg-green-100 text-green-800',
  amber: 'bg-amber-100 text-amber-800',
  red: 'bg-red-100 text-red-800',
  none: 'bg-gray-100 text-gray-700',
};
const clock = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

function DaylightLine({ d, multi }) {
  const prefix = multi
    ? `Day ${d.day}, ${d.start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}: `
    : '';
  if (d.level === 'none') {
    return <li className={`px-2 py-1 rounded ${DAYLIGHT_STYLE.none}`}>{prefix}No sunset on this day (polar day or night).</li>;
  }
  const marginMin = Math.round(d.marginH * 60);
  const margin = marginMin >= 0
    ? `${formatDuration(marginMin)} before sunset`
    : `${formatDuration(-marginMin)} after sunset`;
  return (
    <li className={`px-2 py-1 rounded ${DAYLIGHT_STYLE[d.level]}`}>
      {prefix}Finish {clock(d.finish)}, sunset {clock(d.sunset)}{d.dusk && `, dark ${clock(d.dusk)}`}: <strong>{margin}</strong>
      {d.level === 'red' && ' (after dark, take a headlamp)'}
      <br />
      <span className="text-xs">
        Latest start to finish by sunset: {clock(d.latestStart)}
        {d.sunrise && `. Sunrise ${clock(d.sunrise)}`}
        {d.startsInDark && ' (you start before sunrise)'}
      </span>
    </li>
  );
}

function DaylightList({ items, greenMin = 60 }) {
  return (
    <li className="mt-1">
      <strong>Daylight:</strong>
      <ul className="mt-1 space-y-1 text-sm">
        {items.map((d) => <DaylightLine key={d.day} d={d} multi={items.length > 1} />)}
      </ul>
      <p className="text-xs text-gray-500 mt-1">
        Green: {formatDuration(greenMin)} or more before sunset. Amber: less, or after sunset before dark (end of civil twilight). Red: after dark.
      </p>
    </li>
  );
}

// ---------- Weather forecast per hiking day (#17) ----------
const SOURCE_NOTE = {
  forecast: 'Forecast',
  archive: 'Measured weather on that day',
};
const fmt = (v, digits = 0) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '–');

function WeatherDay({ d }) {
  if (d.error) {
    return <div className="p-3 bg-white rounded border"><strong>Day {d.day}</strong>: weather not available.</div>;
  }
  const w = d.summary;
  const { symbol, label } = describeCode(w.code);
  const chart = d.hours.map((h) => ({
    hour: h.time.slice(11, 16),
    temp: h.temp === null ? null : Math.round(h.temp * 10) / 10,
    rain: h.precip === null ? null : Math.round(h.precip * 10) / 10,
    wind: h.wind === null ? null : Math.round(h.wind),
  }));
  return (
    <div className="p-3 bg-white rounded border">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold text-indigo-800">
          Day {d.day}: {d.start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' })}
        </h3>
        <span className="text-sm text-gray-600">km {fmt(d.fromKm, 1)} to {fmt(d.toKm, 1)}, {formatDuration(hoursToMinutes(d.hours))} hiking</span>
      </div>
      <p className="text-xs text-gray-500">
        {d.source === 'history' ? `Typical weather (average ${d.years}), not a forecast` : SOURCE_NOTE[d.source]}
        {' '}at km {fmt((d.fromKm + d.toKm) / 2, 1)} ({Math.round(d.elevation)} m), over the hiking hours
      </p>
      <div className="mt-2 grid grid-cols-2 sm:grid-cols-4 gap-2 text-sm">
        <div><span className="text-2xl mr-1" aria-hidden="true">{symbol}</span>{label}</div>
        <div><strong>{fmt(w.minTemp)} to {fmt(w.maxTemp)} °C</strong></div>
        <div>Rain {fmt(w.precip, 1)} mm, chance {fmt(w.rainChance)} %</div>
        <div>Wind {fmt(w.wind)} km/h, gusts {fmt(w.gust)} km/h</div>
      </div>
      {w.warnings.length > 0 && (
        <ul className="mt-2 text-sm text-red-700 list-disc pl-5">
          {w.warnings.map((t) => <li key={t}>{t}</li>)}
        </ul>
      )}
      <div className="h-48 w-full mt-2">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chart} margin={{ top: 5, right: 10, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="hour" tick={{ fontSize: 11 }} />
            <YAxis yAxisId="t" tick={{ fontSize: 11 }} unit="°" width={40} />
            <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11 }} width={40} allowDecimals />
            <Tooltip />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            <Bar yAxisId="r" dataKey="rain" name="Rain (mm)" fill="#60a5fa" />
            <Line yAxisId="t" type="monotone" dataKey="temp" name="Temperature (°C)" stroke="#ef4444" dot={false} />
            <Line yAxisId="r" type="monotone" dataKey="wind" name="Wind (km/h)" stroke="#6b7280" dot={false} strokeDasharray="4 2" />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

function WeatherSection({ state }) {
  return (
    <div className="p-4 bg-indigo-50 rounded-lg md:col-span-2">
      <h2 className="text-xl font-semibold mb-2 text-indigo-800">Weather Forecast</h2>
      {state.status === 'idle' && <p>Set a start date and time to see the weather.</p>}
      {state.status === 'loading' && <p>Loading weather…</p>}
      {state.status === 'error' && <p>The weather could not be loaded. Try again later.</p>}
      {state.status === 'ok' && (
        <div className="space-y-3">
          {state.days.map((d) => <WeatherDay key={d.day} d={d} />)}
        </div>
      )}
      <p className="text-xs text-gray-500 mt-2">
        From Open-Meteo. Forecast up to 15 days ahead; later dates show the 5-year average for those dates.
        Multi-day hikes use the same days as the daylight plan (or equal hiking time per day when you type the number of days).
      </p>
    </div>
  );
}

export default function TrailAnalyzer() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [analysis, setAnalysis] = useState(null);
  const [fileName, setFileName] = useState('');
  const [trailName, setTrailName] = useState('');
  const [movingSpeed, setMovingSpeed] = useState(MOVING_SPEED_DEFAULT);
  // Break minutes per km and per 100 m of ascent
  const [breakPerKm, setBreakPerKm] = useState(BREAK_MIN_PER_KM_DEFAULT);
  const [breakPer100m, setBreakPer100m] = useState(BREAK_MIN_PER_100M_DEFAULT);
  // Pack weight slows moving speed (Pandolf); body weight is needed for the equation
  const [packWeight, setPackWeight] = useState(0);
  // Extra break minutes per moving hour per kg of pack
  const [packBreakRate, setPackBreakRate] = useState(PACK_BREAK_MIN_PER_KG_HOUR_DEFAULT);
  // Body weight is kept as typed, so typing e.g. 88.8 is not clamped after its first digit
  const [bodyWeightText, setBodyWeightText] = useState(String(BODY_WEIGHT_DEFAULT_KG));
  const bodyWeight = clampNumber(bodyWeightText === '' ? String(BODY_WEIGHT_DEFAULT_KG) : bodyWeightText, BODY_WEIGHT_MIN, BODY_WEIGHT_MAX);
  const [startDateTime, setStartDateTime] = useState(() => toDateTimeLocalValue(new Date()));
  // The trail point under the mouse, in either the graph or the map: { index, source: 'chart' | 'map' }
  const [hover, setHover] = useState(null);
  // Map and elevation graph fill the browser window; everything else is hidden
  const [maximized, setMaximized] = useState(false);
  // Temperature at the trail: { status: 'idle' | 'loading' | 'ok' | 'error', temp, source, years }
  const [weather, setWeather] = useState({ status: 'idle' });
  // Litres per hour per person typed by the user; null = use the value from the temperature
  const [lphOverride, setLphOverride] = useState(null);
  const [groupSize, setGroupSize] = useState(1);
  const [days, setDays] = useState(1);
  // Plan days by daylight: hike until a buffer before sunset, go on next morning; days follow from it
  const [planByDaylight, setPlanByDaylight] = useState(true);
  const [morningStart, setMorningStart] = useState(MORNING_START_DEFAULT);
  const [stopBeforeSunset, setStopBeforeSunset] = useState(STOP_BEFORE_SUNSET_MIN_DEFAULT);
  // Multi-day legs (#20): where each day ends (km, null = equal hiking time) and the selected day
  // Both are kept with the file and number of days they belong to, so a change of either starts again
  const [dayEndsState, setDayEndsState] = useState({ for: null, ends: [] });
  const [selectedDayState, setSelectedDayState] = useState({ for: null, day: null });
  // Litres per person per night: dinner, drinking during the night and breakfast
  const [overnightLitres, setOvernightLitres] = useState(1);
  // Extra millilitres per person per 100 m of ascent (0 switches it off)
  const [ascentMl, setAscentMl] = useState(ASCENT_ML_DEFAULT);
  // Water points near the trail: { status: 'idle' | 'loading' | 'ok' | 'error', points }
  const [waterPoints, setWaterPoints] = useState({ status: 'idle', points: [] });
  const [waterPointsTry, setWaterPointsTry] = useState(0);
  // Water point filters (#25): types shown and maximum distance off the trail
  const [wpHiddenTypes, setWpHiddenTypes] = useState([]);
  const [wpMaxM, setWpMaxM] = useState(WATER_POINT_FILTER_DEFAULT_M);

  useEffect(() => {
    if (!maximized) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setMaximized(false); };
    window.addEventListener('keydown', onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = overflow;
    };
  }, [maximized]);

  const handleFileUpload = (event) => {
    loadFile(event.target.files?.[0]);
    event.target.value = ''; // picking the same file again reloads it
  };

  // Drag and drop onto the file field
  const [dragOver, setDragOver] = useState(false);
  const handleDragOver = (event) => {
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDragOver(true);
  };
  const handleDrop = (event) => {
    event.preventDefault();
    setDragOver(false);
    loadFile(event.dataTransfer.files?.[0]);
  };

  const loadFile = async (file) => {
    if (!file) return;
    setFileName(file.name);
    setTrailName(file.name.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' '));
    setLoading(true);
    setError('');
    setHover(null);
    try {
      const buffer = await file.arrayBuffer();
      const fit = isFitFile(buffer) || /\.fit$/i.test(file.name);
      const result = fit ? analyzeFit(buffer) : analyzeGpx(new TextDecoder().decode(buffer));
      if (!result) setError(fit ? 'No positions found in this FIT file.' : 'No route or track points found in this GPX file.');
      setAnalysis(result);
    } catch {
      setError('Could not read this file. Use a GPX file or a Garmin FIT course or activity file.');
      setAnalysis(null);
    } finally {
      setLoading(false);
    }
  };

  const data = analysis?.points ?? [];
  const s = analysis?.stats;
  const hoverPoint = hover && data[hover.index] ? data[hover.index] : null;

  const handleMapHover = useCallback((index) => {
    setHover((prev) => {
      if (index === null) return prev?.source === 'map' ? null : prev;
      return prev?.index === index && prev.source === 'map' ? prev : { index, source: 'map' };
    });
  }, []);

  const handleChartHover = (state) => {
    const index = Number(state?.activeTooltipIndex);
    if (!state?.isTooltipActive || !Number.isInteger(index)) return;
    if (hover?.index !== index || hover.source !== 'chart') setHover({ index, source: 'chart' });
  };

  // Everything that depends on speed, breaks or start time is derived, so it updates on any trail.
  // Total time = moving time + breaks; the finish and the water estimate use the total.
  const timing = useMemo(() => {
    if (!s) return null;
    // With a pack, moving speed drops by the Pandolf factor for this trail's grades
    const packFactor = packTimeFactor(analysis.points, analysis.slopes, movingSpeed, packWeight, bodyWeight);
    const t = estimateTiming(s.totalDistance, s.totalAscent, {
      movingSpeed: movingSpeed / packFactor, breakMinPerKm: breakPerKm, breakMinPer100m: breakPer100m,
    });
    // Moving and break minutes are rounded on their own; the total is their sum, so the lines always add up
    const movingMinutes = hoursToMinutes(t.movingHours);
    const packBreakMinutes = hoursToMinutes(packBreakHours(packWeight, packBreakRate, t.movingHours));
    const breakMinutes = hoursToMinutes(t.breakHours) + packBreakMinutes;
    const minutes = movingMinutes + breakMinutes;
    const hours = minutes / 60;
    const start = parseDateTimeLocal(startDateTime);
    const finish = start ? computeFinish(start, hours) : null;
    return {
      hours,
      minutes,
      packFactor,
      packSpeed: movingSpeed / packFactor,
      movingMinutes,
      breakMinutes,
      distanceBreakMinutes: hoursToMinutes(t.distanceBreakHours),
      climbBreakMinutes: breakMinutes - packBreakMinutes - hoursToMinutes(t.distanceBreakHours),
      packBreakMinutes,
      start,
      finish,
    };
  }, [s, analysis, movingSpeed, packWeight, bodyWeight, packBreakRate, breakPerKm, breakPer100m, startDateTime]);
  const recorded = s?.recorded ? {
    movingMinutes: hoursToMinutes(s.recorded.movingHours),
    breakMinutes: hoursToMinutes(s.recorded.totalHours) - hoursToMinutes(s.recorded.movingHours),
    minutes: hoursToMinutes(s.recorded.totalHours),
    movingKmh: s.recorded.movingHours > 0 ? s.recorded.movingKm / s.recorded.movingHours : null,
  } : null;

  // Temperature over the hiking hours at the trail start. Waits briefly so dragging the speed slider
  // does not send a request for every step.
  const firstPoint = data[0];
  const weatherHours = timing?.hours;
  useEffect(() => {
    const start = parseDateTimeLocal(startDateTime);
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (!firstPoint || !start || !(weatherHours >= 0)) { setWeather({ status: 'idle' }); return; }
      setWeather((w) => ({ ...w, status: 'loading' }));
      fetchHikeTemperature(firstPoint.lat, firstPoint.lon, start, weatherHours, controller.signal)
        .then((r) => setWeather({ status: 'ok', ...r }))
        .catch((e) => { if (e.name !== 'AbortError') setWeather({ status: 'error' }); });
    }, 600);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [firstPoint, startDateTime, weatherHours]);

  // Day ends the user typed (#20, km; null = automatic) and the selected day. Both are kept with the file
  // and the day mode they belong to, so a new file or a new number of typed days starts again.
  const splitKey = analysis ? `${planByDaylight ? 'daylight' : days}|${analysis.points.length}|${s?.totalDistance}` : null;
  const dayEnds = dayEndsState.for === splitKey ? dayEndsState.ends : NO_DAY_ENDS;
  const selectedDay = selectedDayState.for === splitKey ? selectedDayState.day : null;
  const setSelectedDay = (day) => setSelectedDayState({ for: splitKey, day });
  // Hiking days (#17, #19, #20): by daylight (each day ends before sunset, next days start in the morning),
  // or the typed number of days with equal hiking time. A typed end km overrides where that day ends.
  const dayPlan = useMemo(() => {
    if (!timing?.start) return NO_PLAN;
    const timeAt = (km, ascentM) => estimateTiming(km, ascentM, {
      movingSpeed: timing.packSpeed, breakMinPerKm: breakPerKm, breakMinPer100m: breakPer100m,
    }).totalHours;
    if (planByDaylight) {
      return planDaylightDays(analysis.points, timing.hours, timing.start, timeAt, { stopBeforeSunsetMin: stopBeforeSunset, morning: morningStart, endsKm: dayEnds });
    }
    return { legs: splitDays(analysis.points, timing.hours, days, timing.start, timeAt, dayEnds), startMoved: false, tooLong: false };
  }, [analysis, timing, days, breakPerKm, breakPer100m, planByDaylight, stopBeforeSunset, morningStart, dayEnds]);
  const weatherDays = dayPlan.legs;
  // Number of days in use: from the daylight plan, or as typed
  const effectiveDays = planByDaylight ? Math.max(1, weatherDays.length) : days;
  const selectedLeg = effectiveDays > 1 && selectedDay ? weatherDays.find((d) => d.day === selectedDay) : null;

  // Key climbs and descents (#21); clicking one highlights it on the profile and map
  const keySections = useMemo(() => (analysis ? findKeySections(analysis.points, analysis.slopes) : { climbs: [], descents: [] }), [analysis]);
  const [selectedSectionState, setSelectedSectionState] = useState({ for: null, id: null });
  const selectedSectionId = selectedSectionState.for === analysis ? selectedSectionState.id : null;
  const selectSection = (id) => setSelectedSectionState({ for: analysis, id: selectedSectionId === id ? null : id });
  const selectedSection = [...keySections.climbs, ...keySections.descents].find((x) => x.id === selectedSectionId) ?? null;
  // One highlighted range at a time: a key section, else the selected day
  const highlight = selectedSection
    ? { ...selectedSection, label: selectedSection.id, color: selectedSection.kind === 'climb' ? '#dc2626' : '#2563eb' }
    : selectedLeg ? { ...selectedLeg, label: `Day ${selectedLeg.day}`, color: '#6366f1' } : null;
  // Daylight at each day's finish (#19), computed locally from the sun's position at the day's end point
  const daylight = useMemo(() => weatherDays.map((d) => {
    const finish = computeFinish(d.start, d.hours);
    const greenH = planByDaylight ? stopBeforeSunset / 60 : undefined;
    return { day: d.day, start: d.start, finish, ...daylightCheck(d.start, finish, d.hours, d.endLat, d.endLon, greenH) };
  }), [weatherDays, planByDaylight, stopBeforeSunset]);
  // Multi-day hikes finish at the end of the last hiking day, not start + total time without nights
  const finishAt = weatherDays.length > 1 ? daylight[daylight.length - 1].finish : timing?.finish ?? null;
  const [dayWeather, setDayWeather] = useState({ status: 'idle', days: [] });
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (weatherDays.length === 0) { setDayWeather({ status: 'idle', days: [] }); return; }
      setDayWeather((w) => ({ ...w, status: 'loading' }));
      Promise.all(weatherDays.map((d) => fetchDayWeather(d.lat, d.lon, d.start, d.hours, controller.signal)
        .then((r) => ({ ...d, ...r, summary: summarizeDay(r.hours, { maxElevation: d.maxElevation, gridElevation: r.gridElevation }) }))
        .catch((e) => { if (e.name === 'AbortError') throw e; return { ...d, error: true }; })))
        .then((list) => setDayWeather({ status: 'ok', days: list }))
        .catch((e) => { if (e.name !== 'AbortError') setDayWeather({ status: 'error', days: [] }); });
    }, 800);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [weatherDays]);

  const lphFromTemp = weather.status === 'ok' ? litresPerHourFromTemp(weather.temp) : LPH_FALLBACK;
  const litresPerHour = lphOverride ?? lphFromTemp;
  const water = timing ? (() => {
    const hiking = hikingWater(litresPerHour, timing.hours);
    const nights = effectiveDays - 1;
    const ascent = ascentWater(s.totalAscent, ascentMl);
    const overnight = nights * overnightLitres;
    const perPerson = hiking + ascent + overnight;
    return { hiking, ascent, nights, overnight, perPerson, group: perPerson * groupSize };
  })() : null;

  // Water per hiking day (#20): hiking + ascent + the night after it (not after the last day)
  const dayWater = timing ? (() => {
    let total = 0;
    return weatherDays.map((d) => {
      const night = d.day < effectiveDays ? overnightLitres : 0;
      const perPerson = hikingWater(litresPerHour, d.hours) + ascentWater(d.ascent, ascentMl) + night;
      total += perPerson;
      return { day: d.day, perPerson, cumulative: total };
    });
  })() : [];

  // Map geometry is computed once per file
  const map = useMemo(() => {
    const pts = analysis?.points;
    if (!pts || pts.length < 2) return null;
    const lats = pts.map((p) => p.lat);
    const lons = pts.map((p) => p.lon);
    return {
      lines: buildTrailLines(pts, analysis.slopes),
      gradientStops: buildSlopeGradientStops(pts, analysis.slopes),
      bounds: [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]],
    };
  }, [analysis]);

  const shownWaterPoints = waterPoints.points.filter((wp) => wp.offTrailM <= wpMaxM && !wpHiddenTypes.includes(wp.type));

  // Water points are loaded once per trail
  useEffect(() => {
    if (!map) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setWaterPoints({ status: 'loading', points: [] });
      fetchWaterPoints(map.bounds, controller.signal)
        .then((wps) => setWaterPoints({ status: 'ok', points: waterPointsAlongTrail(wps, analysis.points) }))
        .catch((e) => { if (e.name !== 'AbortError') setWaterPoints({ status: 'error', points: [] }); });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [map, analysis, waterPointsTry]);

  return (
    <div className="p-4 max-w-6xl mx-auto">
      <h1 className="text-3xl font-bold mb-6 text-center">GPX Trail Analyzer</h1>

      {/* File upload section */}
      <div className="mb-8 bg-blue-50 p-6 rounded-lg">
        <h2 className="text-xl font-semibold mb-4">Upload a GPX or FIT File</h2>
        <div className="flex flex-col items-center">
          <label
            className={`flex flex-col items-center px-4 py-6 rounded-lg shadow-lg tracking-wide border cursor-pointer hover:bg-blue-100 w-full max-w-lg mb-4 ${dragOver ? 'bg-blue-100 border-2 border-dashed border-blue-500' : 'bg-white border-blue-200'}`}
            onDragOver={handleDragOver}
            onDragLeave={() => setDragOver(false)}
            onDrop={handleDrop}
          >
            <svg className="w-8 h-8 text-blue-500" fill="currentColor" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20">
              <path d="M16.88 9.1A4 4 0 0 1 16 17H5a5 5 0 0 1-1-9.9V7a3 3 0 0 1 4.52-2.59A4.98 4.98 0 0 1 17 8c0 .38-.04.74-.12 1.1zM11 11h3l-4-4-4 4h3v3h2v-3z" />
            </svg>
            <span className="mt-2 text-base leading-normal">Select or drop a GPX or Garmin FIT file</span>
            <input type="file" className="hidden" accept=".gpx,.fit" onChange={handleFileUpload} />
          </label>
          {fileName && <p className="mt-2 text-sm text-gray-600">Selected file: {fileName}</p>}
          {error && <p className="mt-2 text-sm text-red-600">{error}</p>}

          {/* Start date/time input */}
          <div className="w-full max-w-lg mt-4">
            <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="startDateTime">
              Planned Start Date and Time:
            </label>
            <input
              type="datetime-local"
              id="startDateTime"
              className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
              value={startDateTime}
              onChange={(e) => setStartDateTime(e.target.value)}
            />
            <p className="text-sm text-gray-500 mt-1">Enter your planned hike start date and time</p>
          </div>

          {/* Moving speed slider */}
          <div className="w-full max-w-lg mt-4">
            <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="movingSpeed">
              Moving Speed: <span className="text-blue-600">{movingSpeed.toFixed(1)} km/h</span>
            </label>
            <div className="flex items-center">
              <span className="text-sm mr-2">{MOVING_SPEED_MIN} km/h</span>
              <input
                type="range"
                id="movingSpeed"
                min={MOVING_SPEED_MIN}
                max={MOVING_SPEED_MAX}
                step="0.1"
                className="w-full h-2 bg-gray-200 rounded-lg appearance-none cursor-pointer"
                value={movingSpeed}
                onChange={(e) => setMovingSpeed(parseFloat(e.target.value))}
              />
              <span className="text-sm ml-2">{MOVING_SPEED_MAX} km/h</span>
            </div>
            <div className="flex justify-between text-xs text-gray-500 px-1">
              <span>Slow</span>
              <span>Moderate</span>
              <span>Fast</span>
            </div>
            <p className="text-sm text-gray-500 mt-1">Speed while walking, without breaks</p>
          </div>

          {/* Break time */}
          <div className="w-full max-w-lg mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="breakPerKm">
                Break Minutes per km:
              </label>
              <input
                type="number"
                id="breakPerKm"
                min="0"
                max={BREAK_INPUT_MAX}
                step="0.1"
                className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                value={breakPerKm}
                onChange={(e) => setBreakPerKm(clampNumber(e.target.value, 0, BREAK_INPUT_MAX))}
              />
              <p className="text-sm text-gray-500 mt-1">Default {BREAK_MIN_PER_KM_DEFAULT}</p>
            </div>
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="breakPer100m">
                Break Minutes per 100 m Ascent:
              </label>
              <input
                type="number"
                id="breakPer100m"
                min="0"
                max={BREAK_INPUT_MAX}
                step="1"
                className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                value={breakPer100m}
                onChange={(e) => setBreakPer100m(clampNumber(e.target.value, 0, BREAK_INPUT_MAX))}
              />
              <p className="text-sm text-gray-500 mt-1">Default {BREAK_MIN_PER_100M_DEFAULT}</p>
            </div>
          </div>

          {/* Pack weight and body weight */}
          <div className="w-full max-w-lg mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="packWeight">
                Pack Weight (kg):
              </label>
              <input
                type="number"
                id="packWeight"
                min={0}
                max={PACK_WEIGHT_MAX}
                step="0.5"
                className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                value={packWeight}
                onChange={(e) => setPackWeight(clampNumber(e.target.value, 0, PACK_WEIGHT_MAX))}
              />
              <p className="text-sm text-gray-500 mt-1">Default 0. Slows moving speed, most on steep climbs and descents</p>
            </div>
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="bodyWeight">
                Body Weight (kg):
              </label>
              <input
                type="number"
                id="bodyWeight"
                min={BODY_WEIGHT_MIN}
                max={BODY_WEIGHT_MAX}
                step="0.1"
                className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                value={bodyWeightText}
                onChange={(e) => setBodyWeightText(e.target.value)}
              />
              <p className="text-sm text-gray-500 mt-1">Default {BODY_WEIGHT_DEFAULT_KG} (Garmin Index S2), {BODY_WEIGHT_MIN} to {BODY_WEIGHT_MAX}</p>
            </div>
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="packBreakRate">
                Pack Break Minutes per Moving Hour per kg:
              </label>
              <input
                type="number"
                id="packBreakRate"
                min="0"
                max={PACK_BREAK_INPUT_MAX}
                step="0.05"
                className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                value={packBreakRate}
                onChange={(e) => setPackBreakRate(clampNumber(e.target.value, 0, PACK_BREAK_INPUT_MAX))}
              />
              <p className="text-sm text-gray-500 mt-1">Default {PACK_BREAK_MIN_PER_KG_HOUR_DEFAULT} (from your Garmin hikes)</p>
            </div>
          </div>

          {/* Group size and trip length */}
          <div className="w-full max-w-lg mt-4 grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="groupSize">
                Number of People:
              </label>
              <input
                type="number"
                id="groupSize"
                min={GROUP_MIN}
                max={GROUP_MAX}
                step="1"
                className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                value={groupSize}
                onChange={(e) => setGroupSize(clampInt(e.target.value, GROUP_MIN, GROUP_MAX))}
              />
              <p className="text-sm text-gray-500 mt-1">{GROUP_MIN} to {GROUP_MAX}</p>
            </div>
            <div>
              <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="days">
                Number of Days:
              </label>
              <input
                type="number"
                id="days"
                min={DAYS_MIN}
                max={DAYS_MAX}
                step="1"
                className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                value={effectiveDays}
                disabled={planByDaylight}
                onChange={(e) => setDays(clampInt(e.target.value, DAYS_MIN, DAYS_MAX))}
              />
              <p className="text-sm text-gray-500 mt-1">
                {effectiveDays - 1} {effectiveDays - 1 === 1 ? 'night' : 'nights'} on the trail{planByDaylight && ', from daylight'}
              </p>
              <label className="flex items-center gap-2 mt-1 text-sm">
                <input type="checkbox" checked={planByDaylight} onChange={(e) => setPlanByDaylight(e.target.checked)} />
                Plan days by daylight
              </label>
            </div>
            {planByDaylight && (
              <>
                <div>
                  <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="morningStart">Next Days Start At:</label>
                  <label className="flex items-center gap-2 text-sm mb-1">
                    <input
                      type="checkbox"
                      checked={morningStart === 'sunrise'}
                      onChange={(e) => setMorningStart(e.target.checked ? 'sunrise' : MORNING_START_DEFAULT)}
                    />
                    Sunrise
                  </label>
                  {morningStart !== 'sunrise' && (
                    <input
                      type="time"
                      id="morningStart"
                      className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                      value={morningStart}
                      onChange={(e) => setMorningStart(e.target.value || MORNING_START_DEFAULT)}
                    />
                  )}
                  <p className="text-sm text-gray-500 mt-1">Default {MORNING_START_DEFAULT}, or tick Sunrise. Day 1 starts at the planned start.</p>
                </div>
                <div>
                  <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="stopBeforeSunset">Stop Hiking Before Sunset (minutes):</label>
                  <input
                    type="number"
                    id="stopBeforeSunset"
                    min="0"
                    max="180"
                    step="5"
                    className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                    value={stopBeforeSunset}
                    onChange={(e) => setStopBeforeSunset(clampInt(e.target.value, 0, 180))}
                  />
                  <p className="text-sm text-gray-500 mt-1">Default {STOP_BEFORE_SUNSET_MIN_DEFAULT}. Each day ends this long before sunset.</p>
                </div>
              </>
            )}
            {effectiveDays > 1 && (
              <div className="sm:col-span-2">
                <label className="block text-gray-700 text-sm font-bold mb-2" htmlFor="overnightLitres">
                  Overnight Water per Person per Night (litres):
                </label>
                <input
                  type="number"
                  id="overnightLitres"
                  min="0"
                  max="10"
                  step="0.1"
                  className="shadow appearance-none border rounded w-full py-2 px-3 text-gray-700 leading-tight focus:outline-none"
                  value={overnightLitres}
                  onChange={(e) => {
                    const v = parseFloat(e.target.value);
                    setOvernightLitres(Number.isFinite(v) ? Math.min(10, Math.max(0, v)) : 0);
                  }}
                />
                <p className="text-sm text-gray-500 mt-1">Dinner, drinking during the night and breakfast</p>
              </div>
            )}
          </div>
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center h-64">
          <div className="text-center">
            <div className="inline-block h-8 w-8 animate-spin rounded-full border-4 border-solid border-blue-600 border-r-transparent align-middle"></div>
            <p className="mt-4 text-lg">Analyzing trail data...</p>
          </div>
        </div>
      )}

      {!loading && s && timing && (
        <>
          <h1 className="text-2xl font-bold mb-4">{trailName || 'Trail Analysis'}</h1>

          <div className="mb-8">
            <h2 className="text-xl font-semibold mb-2">Trail Statistics</h2>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Distance & Time */}
              <div className="bg-blue-50 p-4 rounded-lg">
                <h3 className="font-medium text-blue-800">Distance & Time</h3>
                <ul className="mt-2">
                  <li><strong>Total Distance:</strong> {s.totalDistance.toFixed(2)} km</li>
                  <li><strong>Moving Speed:</strong> {movingSpeed.toFixed(1)} km/h{packWeight > 0 && ` (${timing.packSpeed.toFixed(1)} km/h with ${packWeight} kg pack)`}</li>
                  <li><strong>Moving Time:</strong> {formatDuration(timing.movingMinutes)}</li>
                  <li><strong>Break Time:</strong> {formatDuration(timing.breakMinutes)}</li>
                  <li><strong>Total Time:</strong> {formatDuration(timing.minutes)}</li>
                  <li className="pt-2 border-t mt-2"><strong>Start:</strong> {timing.start ? formatDateTime(timing.start) : 'Not set'}</li>
                  <li><strong>Estimated Finish:</strong> {finishAt ? formatDateTime(finishAt) : 'Not set'}{effectiveDays > 1 && finishAt && ` (end of day ${effectiveDays})`}</li>
                  {daylight.length > 0 && <DaylightList items={daylight} greenMin={planByDaylight ? stopBeforeSunset : 60} />}
                  {dayPlan.startMoved && <li className="text-sm text-amber-800">The start is too close to sunset, so hiking begins the next morning.</li>}
                  {dayPlan.tooLong && <li className="text-sm text-red-700">The trail needs more than 30 days at this pace; the last day is shown as the rest.</li>}
                </ul>
              </div>

              {/* Elevation */}
              <div className="bg-green-50 p-4 rounded-lg">
                <h3 className="font-medium text-green-800">Elevation</h3>
                <ul className="mt-2">
                  <li><strong>Starting Elevation:</strong> {data[0].elevation.toFixed(2)} m</li>
                  <li><strong>Max Elevation:</strong> {s.maxElevation.toFixed(2)} m</li>
                  <li><strong>Min Elevation:</strong> {s.minElevation.toFixed(2)} m</li>
                  <li><strong>Elevation Range:</strong> {s.elevationRange.toFixed(2)} m</li>
                </ul>
              </div>

              {/* Climbing */}
              <div className="bg-amber-50 p-4 rounded-lg">
                <h3 className="font-medium text-amber-800">Climbing</h3>
                <ul className="mt-2">
                  <li><strong>Total Ascent:</strong> {s.totalAscent.toFixed(2)} m</li>
                  <li><strong>Total Descent:</strong> {s.totalDescent.toFixed(2)} m</li>
                  <li><strong>Max Ascent Slope:</strong> <span className="font-semibold">{s.maxAscentSlope.toFixed(2)}%</span></li>
                  <li><strong>Max Descent Slope:</strong> <span className="font-semibold">{s.maxDescentSlope.toFixed(2)}%</span></li>
                  <li><strong>Average Slope:</strong> {s.averageSlope.toFixed(2)}%</li>
                </ul>
                <p className="text-xs text-gray-500 mt-1">Max slopes are measured over at least {SLOPE_WINDOW_M} m.</p>
                <KeySections sections={keySections} selected={selectedSectionId} onSelect={selectSection} />
              </div>

              {/* Difficulty & Water */}
              <div className="bg-purple-50 p-4 rounded-lg">
                <h3 className="font-medium text-purple-800">Difficulty & Water</h3>
                <ul className="mt-2">
                  <li><strong>Trail Difficulty:</strong> {s.difficulty}</li>
                </ul>
                <div className="mt-3 pt-2 border-t">
                  <p>
                    <strong>Temperature:</strong>{' '}
                    {weather.status === 'loading' && 'loading…'}
                    {weather.status === 'error' && 'not available'}
                    {weather.status === 'ok' && (
                      <>
                        {weather.temp.toFixed(1)} °C{' '}
                        <span className="text-xs text-gray-500">
                          {weather.source === 'forecast' && '(forecast for the hiking hours)'}
                          {weather.source === 'archive' && '(measured on that day)'}
                          {weather.source === 'history' && `(average for these dates, ${weather.years})`}
                        </span>
                      </>
                    )}
                  </p>
                  <label className="block mt-2" htmlFor="litresPerHour">
                    <strong>Water per hour per person:</strong>{' '}
                    <input
                      id="litresPerHour"
                      type="number"
                      min="0.1"
                      max="3"
                      step="0.05"
                      className="w-20 border rounded px-1"
                      value={litresPerHour}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setLphOverride(Number.isFinite(v) && v > 0 ? v : null);
                      }}
                    />{' '}
                    L/h
                  </label>
                  {lphOverride !== null ? (
                    <button type="button" className="text-xs text-blue-600 underline" onClick={() => setLphOverride(null)}>
                      Reset to {lphFromTemp.toFixed(2)} L/h from temperature
                    </button>
                  ) : (
                    <p className="text-xs text-gray-500">
                      {weather.status === 'ok'
                        ? `From temperature: ${LPH_MIN} L/h at ${LPH_COOL_TEMP} °C up to ${LPH_MAX} L/h at ${LPH_HOT_TEMP} °C.`
                        : `Default ${LPH_FALLBACK} L/h until a temperature is available.`}
                    </p>
                  )}
                  <label className="block mt-2" htmlFor="ascentMl">
                    <strong>Extra water per 100 m ascent:</strong>{' '}
                    <input
                      id="ascentMl"
                      type="number"
                      min="0"
                      max={ASCENT_ML_MAX}
                      step="10"
                      className="w-20 border rounded px-1"
                      value={ascentMl}
                      onChange={(e) => {
                        const v = parseFloat(e.target.value);
                        setAscentMl(Number.isFinite(v) ? Math.min(ASCENT_ML_MAX, Math.max(0, v)) : 0);
                      }}
                    />{' '}
                    ml
                  </label>
                  <p className="text-xs text-gray-500">
                    Per person, for {s.totalAscent.toFixed(0)} m of ascent. Descent adds none. 0 switches it off.
                  </p>
                  <table className="mt-2 w-full text-sm">
                    <thead>
                      <tr className="text-left">
                        <th className="font-semibold">Water</th>
                        <th className="font-semibold text-right">Per person</th>
                        {groupSize > 1 && <th className="font-semibold text-right">Group ({groupSize})</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {(water.ascent > 0 || water.nights > 0) && (
                        <tr>
                          <td>Hiking</td>
                          <td className="text-right">{water.hiking.toFixed(1)} L</td>
                          {groupSize > 1 && <td className="text-right">{(water.hiking * groupSize).toFixed(1)} L</td>}
                        </tr>
                      )}
                      {water.ascent > 0 && (
                        <tr>
                          <td>Ascent ({s.totalAscent.toFixed(0)} m)</td>
                          <td className="text-right">{water.ascent.toFixed(1)} L</td>
                          {groupSize > 1 && <td className="text-right">{(water.ascent * groupSize).toFixed(1)} L</td>}
                        </tr>
                      )}
                      {water.nights > 0 && (
                        <tr>
                          <td>Overnight ({water.nights} {water.nights === 1 ? 'night' : 'nights'})</td>
                          <td className="text-right">{water.overnight.toFixed(1)} L</td>
                          {groupSize > 1 && <td className="text-right">{(water.overnight * groupSize).toFixed(1)} L</td>}
                        </tr>
                      )}
                      <tr className="font-bold border-t">
                        <td>Total</td>
                        <td className="text-right">{water.perPerson.toFixed(1)} L</td>
                        {groupSize > 1 && <td className="text-right">{water.group.toFixed(1)} L</td>}
                      </tr>
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          {effectiveDays > 1 && weatherDays.length > 1 && (
            <DaySplit
              legs={weatherDays}
              water={dayWater}
              groupSize={groupSize}
              totalKm={s.totalDistance}
              selected={selectedDay}
              onSelect={(d) => setSelectedDay(selectedDay === d ? null : d)}
              onEndKm={(i, km) => {
                const next = Array.from({ length: Math.max(dayEnds.length, i + 1) }, (_, k) => dayEnds[k] ?? null);
                next[i] = km;
                setDayEndsState({ for: splitKey, ends: next });
              }}
              onReset={() => setDayEndsState({ for: splitKey, ends: [] })}
            />
          )}

          {/* Map and elevation graph. When maximised they fill the window: map on top, slightly smaller graph below */}
          <div className={maximized ? 'fixed inset-0 z-[2000] bg-white p-3 flex flex-col gap-2' : ''}>
          {/* Elevation profile */}
          <div className={maximized ? 'order-2 flex-[1] min-h-[140px] flex flex-col' : 'mb-6'}>
            {!maximized && <h2 className="text-xl font-semibold mb-2">Elevation Profile</h2>}
            <div className={maximized ? 'flex-1 min-h-0 w-full' : 'h-64 w-full'}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={data}
                  margin={{ top: 5, right: 20, left: 10, bottom: 5 }}
                  onMouseMove={handleChartHover}
                  onMouseLeave={() => setHover((prev) => (prev?.source === 'chart' ? null : prev))}
                >
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    dataKey="distance"
                    type="number"
                    domain={[0, 'dataMax']}
                    tickFormatter={(v) => v.toFixed(1)}
                    label={{ value: 'Distance (km)', position: 'insideBottomRight', offset: -5 }}
                  />
                  <YAxis
                    label={{ value: 'Elevation (m)', angle: -90, position: 'insideLeft' }}
                    domain={[Math.floor(s.minElevation / 50) * 50, Math.ceil(s.maxElevation / 50) * 50]}
                  />
                  <Tooltip
                    formatter={(value) => [typeof value === 'number' ? `${value.toFixed(1)} m` : value, 'Elevation']}
                    labelFormatter={(value) => `Distance: ${typeof value === 'number' ? value.toFixed(2) : value} km`}
                  />
                  {map && (
                    <defs>
                      <linearGradient id="slopeGradient" x1="0" y1="0" x2="1" y2="0">
                        {map.gradientStops.map((stop, i) => (
                          <stop key={i} offset={stop.offset} stopColor={stop.color} />
                        ))}
                      </linearGradient>
                    </defs>
                  )}
                  <Line
                    type="monotone"
                    dataKey="elevation"
                    stroke={map ? 'url(#slopeGradient)' : '#8884d8'}
                    strokeWidth={3}
                    dot={false}
                    activeDot={{ r: 5, fill: '#2563eb', stroke: '#fff' }}
                    name="Elevation"
                    isAnimationActive={false}
                  />
                  {[...keySections.climbs, ...keySections.descents].map((x) => (
                    <ReferenceArea
                      key={x.id}
                      x1={x.fromKm}
                      x2={x.toKm}
                      fill={x.kind === 'climb' ? '#dc2626' : '#2563eb'}
                      fillOpacity={x.id === selectedSectionId ? 0.18 : 0.06}
                      label={{ value: x.id, position: 'insideTop', fontSize: 11 }}
                      onClick={() => selectSection(x.id)}
                    />
                  ))}
                  {highlight && !selectedSection && (
                    <ReferenceArea x1={highlight.fromKm} x2={highlight.toKm} fill={highlight.color} fillOpacity={0.12} label={{ value: highlight.label, position: 'insideTop', fontSize: 12 }} />
                  )}
                  {/* Point hovered on the map, shown on the graph */}
                  {hover?.source === 'map' && hoverPoint && (
                    <ReferenceLine x={hoverPoint.distance} stroke="#2563eb" strokeDasharray="4 2" />
                  )}
                  {hover?.source === 'map' && hoverPoint && (
                    <ReferenceDot
                      x={hoverPoint.distance}
                      y={hoverPoint.elevation}
                      r={5}
                      fill="#2563eb"
                      stroke="#fff"
                      label={{ value: `${hoverPoint.distance.toFixed(2)} km · ${hoverPoint.elevation.toFixed(0)} m`, position: hoverPoint.distance < s.totalDistance * 0.1 ? 'right' : hoverPoint.distance > s.totalDistance * 0.9 ? 'left' : 'top', fontSize: 12 }}
                    />
                  )}
                </LineChart>
              </ResponsiveContainer>
            </div>
            <div className="flex flex-wrap justify-center gap-4 mt-1 text-xs">
              {SLOPE_LEGEND.map(([color, label]) => (
                <span key={color} className="flex items-center gap-1">
                  <span className="inline-block w-6 h-1 rounded" style={{ background: color }} />
                  {label}
                </span>
              ))}
            </div>
          </div>

          {/* Trail Map */}
          {map && (
            <div className={maximized ? 'order-1 flex-[3] min-h-0 flex flex-col' : 'mb-6'}>
              {!maximized && <h2 className="text-xl font-semibold mb-2">Trail Map with Slope Difficulty</h2>}
              <div className={`relative border rounded-lg overflow-hidden ${maximized ? 'flex-1 min-h-0' : 'h-[32rem]'}`}>
                <MapContainer bounds={map.bounds} className="h-full w-full" scrollWheelZoom>
                  <LayersControl position="topright">
                    <LayersControl.BaseLayer checked name="OpenTopoMap (topographic)">
                      <TileLayer
                        url="https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png"
                        maxZoom={17}
                        attribution='Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)'
                      />
                    </LayersControl.BaseLayer>
                    <LayersControl.BaseLayer name="OpenStreetMap">
                      <TileLayer
                        url="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
                        maxZoom={19}
                        attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
                      />
                    </LayersControl.BaseLayer>
                    <LayersControl.Overlay checked name="Water points">
                      <LayerGroup>
                        {shownWaterPoints.map((wp) => (
                          <CircleMarker
                            key={wp.id}
                            center={[wp.lat, wp.lon]}
                            radius={6}
                            pathOptions={{ color: '#fff', weight: 2, fillColor: WATER_POINT_COLOR[wp.drinkable], fillOpacity: 1 }}
                          >
                            <MapTooltip direction="top" offset={[0, -6]}>
                              <strong>{wp.type}</strong>{wp.name && ` · ${wp.name}`}<br />
                              {wp.drinkable === true && 'Drinking water'}
                              {wp.drinkable === false && 'Not drinking water'}
                              {wp.drinkable === null && 'Drinkable: unknown'}
                              <br />
                              At {wp.atKm.toFixed(1)} km, {Math.round(wp.offTrailM)} m off the trail
                            </MapTooltip>
                          </CircleMarker>
                        ))}
                      </LayerGroup>
                    </LayersControl.Overlay>
                  </LayersControl>
                  {highlight && (
                    <Polyline
                      positions={data.slice(highlight.fromIndex, highlight.toIndex + 1).map((p) => [p.lat, p.lon])}
                      pathOptions={{ color: highlight.color, weight: 12, opacity: 0.35 }}
                    />
                  )}
                  {map.lines.map((line, i) => (
                    <Polyline key={i} positions={line.positions} pathOptions={{ color: line.color, weight: 4, opacity: 0.9 }} />
                  ))}
                  {effectiveDays > 1 && weatherDays.slice(0, -1).map((d) => (
                    <CircleMarker key={`night-${d.day}`} center={[d.endLat, d.endLon]} radius={6} pathOptions={{ color: '#fff', weight: 2, fillColor: '#6366f1', fillOpacity: 1 }}>
                      <MapTooltip>End of day {d.day}, km {d.toKm.toFixed(1)}</MapTooltip>
                    </CircleMarker>
                  ))}
                  {/* Point hovered on the graph or the map, shown on the map */}
                  {hoverPoint && (
                    <CircleMarker
                      center={[hoverPoint.lat, hoverPoint.lon]}
                      radius={7}
                      pathOptions={{ color: '#fff', weight: 2, fillColor: '#2563eb', fillOpacity: 1 }}
                      interactive={false}
                    >
                      <MapTooltip permanent direction="top" offset={[0, -8]}>
                        {hoverPoint.distance.toFixed(2)} km · {hoverPoint.elevation.toFixed(0)} m
                      </MapTooltip>
                    </CircleMarker>
                  )}
                  <MapHover points={data} onHover={handleMapHover} />
                  <ScaleControl position="bottomleft" metric imperial={false} />
                  <FitBounds bounds={map.bounds} />
                  <MapResize bounds={map.bounds} fitKey={maximized} />
                </MapContainer>

                {/* Maximise / restore button, below the zoom buttons */}
                <button
                  type="button"
                  onClick={() => setMaximized((m) => !m)}
                  title={maximized ? 'Back to normal view (Esc)' : 'Maximise map and elevation profile'}
                  aria-label={maximized ? 'Back to normal view' : 'Maximise map and elevation profile'}
                  className="absolute top-[82px] left-[10px] z-[1000] w-[34px] h-[34px] flex items-center justify-center bg-white rounded border-2 border-black/20 bg-clip-padding hover:bg-gray-100 cursor-pointer"
                >
                  <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#333" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    {maximized
                      ? <path d="M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5" />
                      : <path d="M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5" />}
                  </svg>
                </button>

                {/* Legend */}
                <div className="absolute bottom-6 right-2 z-[1000] bg-white/90 rounded-md shadow px-3 py-2 text-xs">
                  <div className="font-bold mb-1">Slope Difficulty</div>
                  {SLOPE_LEGEND.map(([color, label]) => (
                    <div key={color} className="flex items-center gap-2">
                      <span className="inline-block w-6 h-1 rounded" style={{ background: color }} />
                      {label}
                    </div>
                  ))}
                  <div className="font-bold mt-2 mb-1">Water Points</div>
                  {[['true', 'Drinking water'], ['null', 'Drinkable: unknown'], ['false', 'Not drinking water']].map(([k, label]) => (
                    <div key={k} className="flex items-center gap-2">
                      <span className="inline-block w-3 h-3 rounded-full border border-white" style={{ background: WATER_POINT_COLOR[k] }} />
                      {label}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          </div>

          {/* Water points, right below the map (#25) */}
            <div className="p-4 bg-sky-50 rounded-lg mb-6">
              <h2 className="text-xl font-semibold mb-2 text-sky-800">Water Points Along the Trail</h2>
              {waterPoints.status === 'loading' && <p>Loading water points…</p>}
              {waterPoints.status === 'error' && (
                <p>
                  Water points could not be loaded: all OpenStreetMap servers are busy.{' '}
                  <button type="button" className="text-sky-700 underline" onClick={() => setWaterPointsTry((n) => n + 1)}>Try again</button>
                </p>
              )}
              {waterPoints.status === 'ok' && waterPoints.points.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3 text-sm">
                  {WATER_TYPES.map(([, , label]) => (
                    <label key={label} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        checked={!wpHiddenTypes.includes(label)}
                        onChange={(e) => setWpHiddenTypes((cur) => (e.target.checked ? cur.filter((t) => t !== label) : [...cur, label]))}
                      />
                      {label} ({waterPoints.points.filter((wp) => wp.type === label).length})
                    </label>
                  ))}
                  <label className="flex items-center gap-1">
                    Max. off trail:
                    <select className="border rounded px-1" value={wpMaxM} onChange={(e) => setWpMaxM(Number(e.target.value))}>
                      {WATER_POINT_FILTER_M.map((m) => <option key={m} value={m}>{m < 1000 ? `${m} m` : `${m / 1000} km`}</option>)}
                    </select>
                  </label>
                  <span className="text-gray-600">{shownWaterPoints.length} of {waterPoints.points.length} shown</span>
                </div>
              )}
              {waterPoints.status === 'ok' && shownWaterPoints.length === 0 && (
                <p>
                  {waterPoints.points.length === 0
                    ? `No water points found within ${WATER_POINT_MAX_M / 1000} km of the trail.`
                    : 'No water points match the filters.'}
                </p>
              )}
              {waterPoints.status === 'ok' && shownWaterPoints.length > 0 && (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left">
                      <th className="font-semibold">At km</th>
                      <th className="font-semibold">Type</th>
                      <th className="font-semibold">Name</th>
                      <th className="font-semibold">Drinkable</th>
                      <th className="font-semibold text-right">Off trail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownWaterPoints.map((wp) => (
                      <tr key={wp.id} className="border-t">
                        <td>{wp.atKm.toFixed(1)}</td>
                        <td>{wp.type}</td>
                        <td>{wp.name || '–'}</td>
                        <td>{wp.drinkable === true ? 'Yes' : wp.drinkable === false ? 'No' : 'Unknown'}</td>
                        <td className="text-right">{Math.round(wp.offTrailM)} m</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
              <p className="text-xs text-gray-500 mt-2">
                Springs, taps and drinking water up to {WATER_POINT_MAX_M / 1000} km off the trail, from OpenStreetMap. The filters also apply to the map. Check locally that they flow.
              </p>
            </div>

          {/* Details sections */}
          <div className="mt-6 grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="p-4 bg-red-50 rounded-lg">
              <h2 className="text-xl font-semibold mb-2 text-red-800">Detailed Difficulty Assessment</h2>
              <p className="mb-2">This trail is rated as <strong>{s.difficulty.split(' - ')[0]}</strong>.</p>
            </div>

            <div className="p-4 bg-blue-50 rounded-lg">
              <h2 className="text-xl font-semibold mb-2 text-blue-800">Estimated Time Breakdown</h2>
              <ul className="list-disc pl-5 space-y-1">
                <li><strong>Moving Time:</strong> {formatDuration(timing.movingMinutes)} ({s.totalDistance.toFixed(1)} km at {timing.packSpeed.toFixed(1)} km/h{packWeight > 0 && `, ${movingSpeed.toFixed(1)} km/h slowed ${Math.round((timing.packFactor - 1) * 100)}% by a ${packWeight} kg pack`})</li>
                <li><strong>Breaks for Distance:</strong> {formatDuration(timing.distanceBreakMinutes)} ({breakPerKm} min per km)</li>
                <li><strong>Breaks for Climbing:</strong> {formatDuration(timing.climbBreakMinutes)} ({breakPer100m} min per 100 m ascent)</li>
                {packWeight > 0 && (
                  <li><strong>Breaks for Pack:</strong> {formatDuration(timing.packBreakMinutes)} ({packBreakRate} min per moving hour per kg, {packWeight} kg)</li>
                )}
                <li><strong>Total Time:</strong> {formatDuration(timing.minutes)}</li>
              </ul>
              {recorded && (
                <ActualVsPlanned
                  s={s}
                  timing={timing}
                  recorded={recorded}
                  onUseSpeed={(kmh) => setMovingSpeed(Math.min(MOVING_SPEED_MAX, Math.max(MOVING_SPEED_MIN, Math.round(kmh * 10) / 10)))}
                />
              )}
            </div>

            <WeatherSection state={dayWeather} />

          </div>
        </>
      )}
    </div>
  );
}
