// What the online searches for water (water.js) and resupply points (resupply.js) share. No React, so it can be tested
// on its own.

// How sure it is that a place has water or food
export const CONFIDENCE = [['confirmed', 'Confirmed'], ['likely', 'Likely'], ['possible', 'Possible']];
export const CONFIDENCE_LABEL = Object.fromEntries(CONFIDENCE);

const SAMPLE_M = 250; // the trail is sampled about this often for a query, unless it asks for something else
const MAX_SAMPLES = 400;
const SAME_PLACE_M = 30; // two points this close are taken for one place, such as a building and the tap at its wall

// Trail points about every `every` metres (at most MAX_SAMPLES), for the "around" filter
export function samplePoints(points, every = SAMPLE_M) {
  if (points.length === 0) return [];
  const total = points[points.length - 1].distance * 1000;
  const step = Math.max(every, total / MAX_SAMPLES);
  const out = [points[0]];
  let next = step;
  points.forEach((p) => {
    if (p.distance * 1000 >= next) { out.push(p); next += step; }
  });
  if (out[out.length - 1] !== points[points.length - 1]) out.push(points[points.length - 1]);
  return out;
}

// The trail as an Overpass "around" filter
export const aroundTrail = (points, metres, every) => `(around:${metres},${samplePoints(points, every).map((p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`).join(',')})`;

const M_PER_DEG = 111195;
// Metres between two places that are close to each other
export function metresApart(a, b) {
  const y = (a.lat - b.lat) * M_PER_DEG;
  const x = (a.lon - b.lon) * M_PER_DEG * Math.cos(((a.lat + b.lat) / 2) * (Math.PI / 180));
  return Math.hypot(x, y);
}

// Leaves out points at the same place as an earlier one: list goes from the most to the least important point
export function withoutDoubles(list, isSame, metres = SAME_PLACE_M) {
  const size = metres / M_PER_DEG;
  const cells = new Map();
  const cell = (p, dy = 0, dx = 0) => {
    const row = Math.floor(p.lat / size) + dy;
    return `${row}/${Math.floor((p.lon * Math.cos(p.lat * (Math.PI / 180))) / size) + dx}`;
  };
  return list.filter((p) => {
    // One more column on each side, because the width of the columns changes a little with the latitude
    for (let dy = -1; dy <= 1; dy += 1) {
      for (let dx = -2; dx <= 2; dx += 1) {
        if (cells.get(cell(p, dy, dx))?.some((q) => isSame(q, p) && metresApart(p, q) <= metres)) return false;
      }
    }
    const key = cell(p);
    if (!cells.has(key)) cells.set(key, []);
    cells.get(key).push(p);
    return true;
  });
}

// { id, lat, lon, tags } of an Overpass element, or null without a position
export function placeOf(el) {
  const lat = el.lat ?? el.center?.lat;
  const lon = el.lon ?? el.center?.lon;
  return Number.isFinite(lat) && Number.isFinite(lon) ? { id: `${el.type}/${el.id}`, lat, lon, tags: el.tags || {} } : null;
}
export const nameIn = (tags) => tags['name:en'] || tags.name || '';
// Places that only some people may enter
export const isPrivate = (tags) => tags.access === 'private' || tags.access === 'no';

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const DAY = '(?:Mo|Tu|We|Th|Fr|Sa|Su|PH|SH)';
const RULE = new RegExp(`(${DAY}(?:\\s*[-,]\\s*${DAY})*)\\s*:?([^A-Za-z]*(?:off|closed|unknown)?)`, 'gi');
// Whether OpenStreetMap opening hours include Saturday: 'open', 'open from 20:30', 'closed', or '' when they do not tell
export function saturdayOf(hours) {
  if (!hours) return '';
  if (/^\s*24\/7/.test(hours)) return 'open';
  if (/^\s*24\/6/.test(hours)) return 'closed';
  let answer = null;
  let anyDay = false;
  for (const [, days, rest] of hours.matchAll(RULE)) {
    const parts = days.split(',').map((part) => part.trim().split(/\s*-\s*/).map((d) => DAYS.findIndex((x) => x.toLowerCase() === d.toLowerCase())));
    if (parts.some(([a]) => a >= 0)) anyDay = true;
    const saturday = parts.some(([a, b = a]) => a >= 0 && b >= 0 && (a <= b ? a <= 5 && b >= 5 : a <= 5 || b >= 5));
    if (!saturday) continue;
    if (/unknown|"/i.test(rest)) { answer = ''; continue; }
    if (/off|closed/i.test(rest)) { answer = 'closed'; continue; }
    const from = rest.match(/^\s*(\d{1,2}):(\d\d)/);
    answer = from && Number(from[1]) >= 16 ? `open from ${from[0].trim()}` : 'open';
  }
  return answer ?? (anyDay ? 'closed' : '');
}
