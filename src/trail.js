// Reading a trail file and measuring it: distance, ascent, slopes, time stamps, and the text formats the app
// shows them in. No React, so it can be tested on its own.

import { isFitFile, parseFitRecords, parseFitTotals } from './fit.js';
import { recordedTiming, recordedSpeedByGrade } from './timing.js';
import { cutParts, turnParts } from './surface.js';

// ---------- Constants ----------
export const SLOPE_WINDOW_M = 50; // slopes are measured over at least this distance
export const SLOPE_LEGEND = [
  ['#22c55e', 'Easy (<5%)'],
  ['#eab308', 'Moderate (5-15%)'],
  ['#f97316', 'Challenging (15-30%)'],
  ['#ef4444', 'Difficult (>30%)'],
];

// ---------- Helpers ----------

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

// Water amounts are rounded up to the next half or whole litre, never down (#68): 4.1 → 4.5 L, 4.9 → 5 L
export const roundUpHalf = (v) => Math.ceil(v * 2 - 1e-9) / 2;
export const waterL = (v) => { const r = roundUpHalf(v); return `${Number.isInteger(r) ? r : r.toFixed(1)} L`; };

// Short hours and minutes: "45 min", "2 h", "10 h 15 min" (#66)
export const hm = (min) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`);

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

// Reads a GPX or FIT file (a Blob or File): { analysis (null without points), fit, text (GPX only) }
export async function readTrailFile(file, fileName = '') {
  const buffer = await file.arrayBuffer();
  const fit = isFitFile(buffer) || /\.fit$/i.test(fileName);
  const text = fit ? '' : new TextDecoder().decode(buffer);
  return { analysis: fit ? analyzeFit(buffer) : analyzeGpx(text), fit, text };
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

// The same trail walked the other way (#49): points in reverse order, segments too.
// Time stamps are dropped, so a reversed recording is treated as a planned route.
export function reverseAnalysis(analysis) {
  const groups = [];
  analysis.points.forEach((p) => {
    (groups[p.segment] ??= []).push({ lat: p.lat, lon: p.lon, elevation: p.elevation, time: null });
  });
  const out = analyzePointGroups(groups.filter(Boolean).reverse().map((g) => g.reverse()));
  if (out && analysis.ways) out.ways = turnParts(analysis.ways);
  return out;
}

// The trail from `fromKm` on (#63, start from the current location): the points from there, as a new analysis
export function trimAnalysis(analysis, fromKm) {
  const groups = [];
  analysis.points.forEach((p) => {
    if (p.distance >= fromKm) (groups[p.segment] ??= []).push({ lat: p.lat, lon: p.lon, elevation: p.elevation, time: p.time });
  });
  const out = analyzePointGroups(groups.filter(Boolean));
  if (out && analysis.ways) out.ways = cutParts(analysis.ways, (analysis.stats.totalDistance - out.stats.totalDistance) * 1000);
  return out;
}

// The trail point nearest to a position: { index, km, offM }
export function nearestOnTrail(points, lat, lon) {
  let best = { index: 0, d: Infinity };
  points.forEach((p, i) => {
    const d = calculateDistance(lat, lon, p.lat, p.lon);
    if (d < best.d) best = { index: i, d };
  });
  return { index: best.index, km: points[best.index]?.distance ?? 0, offM: best.d * 1000 };
}

// "HH:MM" choices every 15 minutes (#63)
export const QUARTER_TIMES = Array.from({ length: 96 }, (_, i) => `${String(Math.floor(i / 4)).padStart(2, '0')}:${String((i % 4) * 15).padStart(2, '0')}`);
// A Date rounded up to the next quarter hour
export function nextQuarter(date) {
  const d = new Date(date);
  d.setSeconds(0, 0);
  d.setMinutes(Math.ceil(d.getMinutes() / 15) * 15);
  return d;
}

// Compass bearing (degrees, 0 = north, clockwise) from a to b
export function bearing(a, b) {
  const toRad = (d) => (d * Math.PI) / 180;
  const y = Math.sin(toRad(b.lon - a.lon)) * Math.cos(toRad(b.lat));
  const x = Math.cos(toRad(a.lat)) * Math.sin(toRad(b.lat)) - Math.sin(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.cos(toRad(b.lon - a.lon));
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

// Arrows along the trail showing the walking direction (#49): about `count` arrows, evenly spaced,
// each pointing along the next ~100 m. Returns [{ lat, lon, angle }]
export function directionArrows(points, count = 14) {
  if (points.length < 2) return [];
  const total = points[points.length - 1].distance;
  const step = total / (count + 1);
  const out = [];
  let i = 0;
  for (let k = 1; k <= count; k++) {
    const target = step * k;
    while (i < points.length - 1 && points[i].distance < target) i++;
    let j = i;
    while (j < points.length - 1 && points[j].distance - points[i].distance < 0.1 && points[j + 1].segment === points[i].segment) j++;
    if (j === i) continue;
    out.push({ lat: points[i].lat, lon: points[i].lon, angle: bearing(points[i], points[j]), km: points[i].distance });
  }
  return out;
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

  return {
    points,
    slopes,
    stats: {
      totalDistance, totalAscent, totalDescent, maxElevation, minElevation, elevationRange,
      maxAscentSlope, maxDescentSlope, averageSlope, recorded,
      gradeSpeeds: recorded ? recordedSpeedByGrade(points, slopes, recorded.kinds) : null,
    },
  };
}

export const WATER_POINT_MAX_M = 2000; // water points farther than this from the trail are not loaded

// For each water point: distance along the trail (km) of the nearest trail point and how far off the trail it is (m).
// Points more than maxM from the trail are dropped. Sorted by distance along the trail.
export function waterPointsAlongTrail(waterPoints, trailPoints, maxM = WATER_POINT_MAX_M) {
  return waterPoints.map((wp) => {
    // The nearest trail point on a flat map, which is quick; then the distance to it exactly
    let best = Infinity;
    let atIndex = 0;
    const width = Math.cos(wp.lat * (Math.PI / 180));
    for (let i = 0; i < trailPoints.length; i += 1) {
      const y = trailPoints[i].lat - wp.lat;
      const x = (trailPoints[i].lon - wp.lon) * width;
      const d = y * y + x * x;
      if (d < best) { best = d; atIndex = i; }
    }
    const at = trailPoints[atIndex];
    return { ...wp, offTrailM: at ? calculateDistance(wp.lat, wp.lon, at.lat, at.lon) * 1000 : Infinity, atIndex, atKm: trailPoints[atIndex]?.distance ?? 0 };
  }).filter((wp) => wp.offTrailM <= maxM).sort((a, b) => a.atKm - b.atKm);
}

// "HH:MM" of a Date
export const clock24 = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
