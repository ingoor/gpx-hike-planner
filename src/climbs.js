// Key climbs and descents (issue #21): the biggest continuous climbs and descents of each hiking day.
// Two kinds count: steep ones, and long ones that are less steep. Where they overlap they are one section.
// slopes[i] is the slope (%) of the line from point i to i + 1, measured over >= 50 m; null across a gap.

export const STEEP_PCT = 10; // a section is steep when its slope is at least this (up or down)
export const MAX_BREAK_M = 100; // flatter pieces shorter than this do not end a steep section
export const MIN_HEIGHT_M = 20; // sections with less height change are left out
export const LONG_PCT = 7; // a long section averages at least this ...
export const LONG_MIN_HEIGHT_M = 150; // ... and has at least this height change
export const LONG_BREAK_M = 300; // a level piece longer than this ends a long section; one going the other way ends it sooner
const GROW_PCT = [4, 5, 6, 7]; // slopes tried to find where a long section starts and ends, see longSections
export const TOP_N = 3; // per day, climbs and descents each

export const KEY_SECTION_RULE = `The ${TOP_N} biggest climbs (C) and descents (D) of each day by height, numbered in trail order. `
  + `Steep ones count from ${STEEP_PCT} % and ${MIN_HEIGHT_M} m of height, long ones from an average of ${LONG_PCT} % and ${LONG_MIN_HEIGHT_M} m of height. `
  + 'One that continues after an overnight stop is split there.';

// Steep sections between two point indexes: [{ from, to }]
function steepSections(points, slopes, sign, first, last) {
  const out = [];
  let cur = null; // { from, lastSteep }
  const close = () => {
    if (cur) out.push({ from: cur.from, to: cur.lastSteep + 1 });
    cur = null;
  };
  for (let i = first; i < last; i++) {
    const v = slopes[i];
    if (v === null || v === undefined) { close(); continue; }
    if (sign * v >= STEEP_PCT) {
      if (!cur) cur = { from: i, lastSteep: i };
      else cur.lastSteep = i;
    } else if (cur && (points[i + 1].distance - points[cur.lastSteep + 1].distance) * 1000 > MAX_BREAK_M) {
      close();
    }
  }
  close();
  return out;
}

// Long sections between two point indexes. The lead is the height above a line that rises at growPct: a section
// runs from its lowest to its highest lead, and ends once the lead has dropped as far as LONG_BREAK_M of level ground
// takes away. A gentle line keeps a climb with easier parts whole, a steeper one leaves out a long gentle start or
// end. So all of GROW_PCT are tried, and what averages LONG_PCT with enough height counts.
function longSections(points, slopes, sign, first, last) {
  const height = (a, b) => sign * (points[b].elevation - points[a].elevation);
  const slope = (a, b) => height(a, b) / (10 * (points[b].distance - points[a].distance));
  return GROW_PCT.flatMap((growPct) => {
    const out = [];
    const lead = (i) => sign * points[i].elevation - points[i].distance * 10 * growPct;
    const maxDrop = (LONG_BREAK_M * growPct) / 100;
    let from = first;
    let to = first;
    const restart = (i) => {
      if (height(from, to) >= LONG_MIN_HEIGHT_M && slope(from, to) >= LONG_PCT - 1e-6) out.push({ from, to });
      from = i;
      to = i;
    };
    for (let i = first + 1; i <= last; i++) {
      const gap = slopes[i - 1] === null || slopes[i - 1] === undefined;
      if (gap || lead(i) <= lead(from) || lead(to) - lead(i) > maxDrop) restart(i);
      else if (lead(i) > lead(to)) to = i;
    }
    restart(last);
    return out;
  });
}

// Overlapping sections become one
function merged(sections) {
  const out = [];
  [...sections].sort((a, b) => a.from - b.from).forEach((x) => {
    const prev = out[out.length - 1];
    if (prev && x.from < prev.to) prev.to = Math.max(prev.to, x.to);
    else out.push({ ...x });
  });
  return out;
}

// days: the hiking days [{ day, fromIndex, toIndex }]; without them the whole trail is one day.
// Returns { climbs: [...], descents: [...] } in trail order, each item
// { id, kind: 'climb' | 'descent', day, fromIndex, toIndex, fromKm, toKm, lengthKm, heightM, avgSlope, maxSlope }.
export function findKeySections(points, slopes, days = []) {
  const parts = days.length > 0 ? days : [{ day: 1, fromIndex: 0, toIndex: points.length - 1 }];
  const ofDay = (sign, { day, fromIndex, toIndex }) => {
    if (!(toIndex > fromIndex)) return [];
    return merged([steepSections, longSections].flatMap((find) => find(points, slopes, sign, fromIndex, toIndex)))
      .map(({ from, to }) => {
        const lengthKm = points[to].distance - points[from].distance;
        const heightM = points[to].elevation - points[from].elevation;
        let maxSlope = 0;
        for (let i = from; i < to; i++) maxSlope = Math.max(maxSlope, sign * (slopes[i] ?? 0));
        return {
          kind: sign > 0 ? 'climb' : 'descent',
          day,
          fromIndex: from,
          toIndex: to,
          fromKm: points[from].distance,
          toKm: points[to].distance,
          lengthKm,
          heightM,
          avgSlope: lengthKm > 0 ? (heightM / (lengthKm * 1000)) * 100 : 0,
          maxSlope: sign * maxSlope,
        };
      })
      .filter((x) => sign * x.heightM >= MIN_HEIGHT_M)
      .sort((a, b) => sign * (b.heightM - a.heightM))
      .slice(0, TOP_N)
      .sort((a, b) => a.fromIndex - b.fromIndex);
  };
  const find = (sign) => parts.flatMap((d) => ofDay(sign, d)).map((x, k) => ({ ...x, id: `${sign > 0 ? 'C' : 'D'}${k + 1}` }));
  return { climbs: find(1), descents: find(-1) };
}

// The one with the most height, or null
export const biggestSection = (sections) => sections.reduce((best, x) => (best && Math.abs(best.heightM) >= Math.abs(x.heightM) ? best : x), null);

// Which sections get their name in a graph without covering each other: the bigger ones first.
// parts: [{ id, heightM, from, to }] in km as drawn; gapKm: the least distance between two names
export function namedSections(parts, gapKm) {
  const placed = [];
  [...parts].sort((a, b) => Math.abs(b.heightM) - Math.abs(a.heightM)).forEach((x) => {
    const at = (x.from + x.to) / 2;
    if (placed.every((y) => Math.abs(y.at - at) >= gapKm)) placed.push({ id: x.id, at });
  });
  return new Set(placed.map((x) => x.id));
}
