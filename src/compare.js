// Comparing two or three routes (Compare tab): the figures of each route, which one is easier and why, how much path
// they share, and where a hiker is at any moment (ghost race). No React, so it can be tested on its own.
import { clock24, computeFinish, formatDateTime, hm, roundUpHalf, waterL } from './trail.js';
import { biggestSection } from './climbs.js';
import { isLoopTrail } from './routePlan.js';
import { levelRank, rateTrip } from './difficulty.js';
import { HEAT_FROM_C, heatLevel } from './heat.js';
import { MOVING } from './timing.js';

const TIGHT_MIN = 120; // more time than this before sunset is plenty, so it is no advantage
const STEEP_PCT = 15; // "steep" on this tab: the two upper colours of the slope legend
export const SLOPE_CLASSES = [5, 15, 30]; // limits (%) between the four slope colours
const finite = (v) => typeof v === 'number' && Number.isFinite(v);
const maxOf = (vs) => { const f = vs.filter(finite); return f.length ? Math.max(...f) : null; };
const minOf = (vs) => { const f = vs.filter(finite); return f.length ? Math.min(...f) : null; };

// The longest stretch (km) between two of the given points along the trail; the start and the end count as
// points too, since you can fill up before you leave. points: [{ atKm }]
export function longestGap(points, totalKm) {
  const at = [0, ...points.map((p) => p.atKm).sort((a, b) => a - b), totalKm];
  let best = { km: 0, fromKm: 0, toKm: 0 };
  for (let i = 1; i < at.length; i++) if (at[i] - at[i - 1] > best.km) best = { km: at[i] - at[i - 1], fromKm: at[i - 1], toKm: at[i] };
  return best;
}

// km of trail in each slope class: [easy, moderate, challenging, difficult]
export function slopeKm({ points, slopes }) {
  const km = [0, 0, 0, 0];
  slopes.forEach((v, i) => {
    if (v === null) return;
    const k = SLOPE_CLASSES.filter((limit) => Math.abs(v) >= limit).length;
    km[k] += points[i + 1].distance - points[i].distance;
  });
  return km;
}

// Every figure of one route.
// r: { analysis, timing, dayPlan, daylight, finishAt, dayWeather, heat, water, dayWater, keySections, countries,
//      waterPoints and resupply: { status, points, source }, roadKm (km along roads), quiet (share, 0 to 1), townKm, repeatKm (walked twice),
//      extraKm (longer than without "Wild route"); missing when not known }
export function routeSummary(r) {
  const s = r.analysis.stats;
  const { legs } = r.dayPlan;
  const slope = slopeKm(r.analysis);
  const rating = rateTrip(r.analysis, legs);
  // Only weather of the current plan: after a change the old answer is there until the new one is loaded
  const current = (d) => { const leg = legs[d.day - 1]; return leg && leg.start.getTime() === d.start.getTime() && leg.hours === d.hours && leg.lat === d.lat && leg.lon === d.lon; };
  const wx = r.dayWeather.status === 'ok' ? r.dayWeather.days.filter((d) => !d.error && current(d)) : [];
  // Weather counts only when every hiking day has it, or the two routes would be compared on different days
  const wxOk = wx.length > 0 && wx.length === legs.length;
  const dark = r.daylight.map((d) => (d.level === 'none' ? 0 : d.startsInDark || d.level === 'red' ? 2 : d.marginH < 0 ? 1 : 0));
  const drinkable = r.waterPoints.points.filter((p) => p.drinkable !== false);
  const along = (list, points) => (list.status === 'ok' ? { count: points.length, gap: longestGap(points, s.totalDistance), source: list.source } : null);
  const peak = wxOk ? maxOf(r.heat.map((h) => h.heat.peak)) : null;
  return {
    km: s.totalDistance, ascent: s.totalAscent, descent: s.totalDescent, maxElevation: s.maxElevation, minElevation: s.minElevation,
    difficulty: rating.level, hardestEffort: rating.hardest.effort,
    slope, steepKm: slope[2] + slope[3], maxUp: s.maxAscentSlope, maxDown: s.maxDescentSlope,
    climb: biggestSection(r.keySections.climbs), descentPart: biggestSection(r.keySections.descents),
    loop: isLoopTrail(r.analysis.points),
    countries: r.countries.status === 'ok' ? r.countries.list.map((c) => c.name) : null,
    minutes: r.timing.minutes, movingMinutes: r.timing.movingMinutes, breakMinutes: r.timing.breakMinutes, kmh: r.timing.packSpeed,
    days: Math.max(1, legs.length), finish: r.finishAt,
    dark: Math.max(0, ...dark), marginMin: minOf(r.daylight.map((d) => (d.marginH === undefined ? null : Math.round(d.marginH * 60)))),
    weather: !wxOk ? null : {
      min: minOf(wx.map((d) => d.summary.minTemp)), max: maxOf(wx.map((d) => d.summary.maxTemp)),
      rain: wx.reduce((t, d) => t + (d.summary.precip ?? 0), 0), rainChance: maxOf(wx.map((d) => d.summary.rainChance)),
      gust: maxOf(wx.map((d) => d.summary.gust)), typical: wx.some((d) => d.weather.source === 'history'),
      warnings: wx.flatMap((d) => d.summary.warnings.map((text) => (legs.length > 1 ? `Day ${d.day}: ${text}` : text))),
    },
    peak, heat: heatLevel(peak),
    water: r.water, maxDayWater: maxOf(r.dayWater.map((d) => d.perPerson)),
    waterPoints: along(r.waterPoints, drinkable), resupply: along(r.resupply, r.resupply.points),
    recorded: r.recorded, roadKm: r.roadKm ?? null, quiet: r.quiet ?? null, townKm: r.townKm ?? null, repeatKm: r.repeatKm ?? null, extraKm: r.extraKm ?? null,
    startMoved: r.dayPlan.startMoved, tooLong: r.dayPlan.tooLong,
  };
}

const km1 = (v) => `${v.toFixed(1)} km`;
const m0 = (v) => `${Math.round(v)} m`;
// Heat has its own criterion, so its weather warnings do not count twice
const isHeat = (warning) => /(^|: )Heat:/.test(warning);
const notHeat = (s) => s.weather.warnings.filter((w) => !isHeat(w)).length;
// Two lists of points can only be compared when they come from the same source
const sameSource = (a, b) => a && b && a.source === b.source;

// What makes a route easier. value: lower is better, null = not known; min: the smallest difference that counts;
// reason: why the winner wins, in words. onlyChosen: counts only when the person chooses it, because another one says
// nearly the same (quiet, time) and would count twice
export const CRITERIA = [
  { key: 'days', chip: 'Fewer days', value: (s) => s.days, min: () => 1,
    reason: (w, l) => `Takes ${w.days} ${w.days === 1 ? 'day' : 'days'} instead of ${l.days}` },
  { key: 'time', chip: 'Less time', value: (s) => s.minutes, min: (a, b) => Math.max(10, 0.05 * Math.min(a, b)),
    reason: (w, l) => `${hm(l.minutes - w.minutes)} less hiking time (${hm(w.minutes)})` },
  { key: 'ascent', chip: 'Less climbing', value: (s) => s.ascent, min: (a, b) => Math.max(50, 0.1 * Math.min(a, b)),
    reason: (w, l) => `${m0(Math.round(l.ascent) - Math.round(w.ascent))} less climbing (${m0(w.ascent)})` },
  { key: 'steep', chip: 'Gentler slopes', value: (s) => s.steepKm, min: () => 0.3,
    reason: (w, l) => `${w.steepKm < 0.05 ? 'Nothing' : km1(w.steepKm)} steeper than ${STEEP_PCT} % instead of ${km1(l.steepKm)}` },
  // Known for routes made in this app; left out when no route has it
  { key: 'road', chip: 'Less road', optional: true, value: (s) => s.roadKm ?? null, min: () => 0.3,
    reason: (w, l) => `${w.roadKm < 0.05 ? 'Nothing' : km1(w.roadKm)} along roads instead of ${km1(l.roadKm)}` },
  { key: 'quiet', chip: 'Quieter', optional: true, value: (s) => (s.quiet == null ? null : -Math.round(s.quiet * 100)), min: () => 5,
    reason: (w, l) => `${Math.round(w.quiet * 100)} % quiet instead of ${Math.round(l.quiet * 100)} %` },
  { key: 'towns', chip: 'Fewer towns', optional: true, onlyChosen: true, value: (s) => s.townKm ?? null, min: () => 0.3,
    reason: (w, l) => `${w.townKm < 0.05 ? 'Nothing' : km1(w.townKm)} through towns instead of ${km1(l.townKm)}` },
  { key: 'extra', chip: 'Shorter detour', optional: true, onlyChosen: true, value: (s) => s.extraKm ?? null, min: () => 0.5,
    reason: (w, l) => `${w.extraKm < 0.05 ? 'No detour' : `Only ${km1(w.extraKm)} longer`} for “Wild route” instead of ${km1(l.extraKm)}` },
  { key: 'repeat', chip: 'No way twice', optional: true, value: (s) => s.repeatKm ?? null, min: () => 0.3,
    reason: (w, l) => `${w.repeatKm < 0.05 ? 'Nothing' : km1(w.repeatKm)} walked twice instead of ${km1(l.repeatKm)}` },
  { key: 'daylight', chip: 'Daylight', value: (s) => s.dark, min: () => 1,
    reason: (w) => (w.dark === 0 ? 'Walked in daylight, not partly after sunset or before sunrise' : 'Less walking in the dark') },
  { key: 'heat', chip: 'Cooler', value: (s, other) => (s.peak === null || other.peak === null ? null : Math.max(HEAT_FROM_C, s.peak)), min: () => 1,
    reason: (w, l) => `Feels like ${Math.round(w.peak)} °C in the sun at the hottest moment instead of ${Math.round(l.peak)} °C` },
  { key: 'weather', chip: 'Better weather', value: (s) => (s.weather ? notHeat(s) * 100 + s.weather.rain : null), min: () => 2,
    reason: (w, l) => (notHeat(w) !== notHeat(l) ? `Fewer weather warnings (${notHeat(w)} instead of ${notHeat(l)})`
      : `Less rain (${w.weather.rain.toFixed(0)} mm instead of ${l.weather.rain.toFixed(0)} mm)`) },
  { key: 'water', chip: 'Water on the way', value: (s, other) => (sameSource(s.waterPoints, other.waterPoints) ? s.waterPoints.gap.km : null), min: () => 1,
    reason: (w, l) => `Longest stretch without a water point ${km1(w.waterPoints.gap.km)} instead of ${km1(l.waterPoints.gap.km)}` },
  { key: 'shops', chip: 'Shops on the way', value: (s, other) => (sameSource(s.resupply, other.resupply) ? s.resupply.gap.km : null), min: () => 1,
    reason: (w, l) => `Longest stretch without a shop, café, fuel station or village ${km1(w.resupply.gap.km)} instead of ${km1(l.resupply.gap.km)}` },
];

export const criteriaFor = (sums) => CRITERIA.filter((c) => !c.optional || sums.some((s) => c.value(s) !== null));

// Which of two or three routes is easier. sums: { a, b, c? }; keys: the criteria that matter to the person; none = all
// of them. On each criterion the best route gets a point if another is clearly worse, and so does one about as good that is clearly better than another too.
// Returns { winner: 'a' | 'b' | 'c' | null, a: [reasons], b, c, same: [chips], unknown: [chips], total: criteria that differ }
export function judgeAll(sums, keys = []) {
  const sides = Object.keys(sums);
  const out = { winner: null, ...Object.fromEntries(sides.map((k) => [k, []])), same: [], unknown: [], total: 0 };
  criteriaFor(Object.values(sums)).filter((c) => (keys.length === 0 ? !c.onlyChosen : keys.includes(c.key))).forEach((c) => {
    // Every pair must be comparable
    const known = sides.every((k) => sides.every((o) => o === k || c.value(sums[k], sums[o]) !== null));
    if (!known) { out.unknown.push(c.chip); return; }
    const v = Object.fromEntries(sides.map((k) => [k, c.value(sums[k], sums[sides.find((o) => o !== k)])]));
    const best = Math.min(...Object.values(v));
    // The routes that one is clearly better than, the nearest first
    const beats = (k) => sides.filter((o) => v[o] > v[k] && v[o] - v[k] >= c.min(v[k], v[o]) - 1e-9).sort((x, y) => v[x] - v[y]);
    const good = sides.filter((k) => beats(k).length && (v[k] === best || v[k] - best < c.min(best, v[k]) - 1e-9));
    if (!good.length) { out.same.push(c.chip); return; }
    out.total += 1;
    good.forEach((k) => { const [next] = beats(k); out[k].push(c.reason(sums[k], sums[next]) + (sides.length > 2 ? ` (against ${next.toUpperCase()})` : '')); });
  });
  const most = Math.max(...sides.map((k) => out[k].length));
  const first = sides.filter((k) => out[k].length === most);
  if (first.length === 1) [out.winner] = first;
  return out;
}
export const judge = (a, b, keys = []) => judgeAll({ a, b }, keys);

// Things to know before choosing a route, whatever else speaks for it
export function cautions(s) {
  const out = [];
  if (s.tooLong) out.push('Needs more than 30 days at this pace.');
  if (s.startMoved) out.push('The start is too close to sunset, so hiking begins the next morning.');
  if (s.dark === 2) out.push('Part of the hike is in the dark.');
  else if (s.dark === 1) out.push('Ends after sunset.');
  const hot = s.heat && s.heat.key !== 'warm';
  if (hot) out.push(`${s.heat.label}: feels like ${Math.round(s.peak)} °C in the sun.`);
  return [...out, ...(s.weather?.warnings ?? []).filter((w) => !hot || !isHeat(w))];
}

// ---------- Side by side ----------
const to1 = (v) => Math.round(v * 10) / 10;
const signed = (v, text) => (v > 0 ? `+${text}` : v < 0 ? `−${text}` : 'Same');

// Rows of the table, in groups: [{ title, rows: [{ label, a, b, c?, diff, better: ['a', …], badge }] }].
// sums: { a, b, c? }. diff: B compared with A, for two routes. better: only where less is clearly easier.
export function compareRows(sums, shared) {
  const sides = Object.keys(sums);
  const each = (fn) => Object.fromEntries(sides.map((k) => [k, fn(sums[k], k)]));
  const some = (fn) => sides.some((k) => fn(sums[k]));
  const sameFor = (key) => sides.every((k) => sameSource(sums.a[key], sums[k][key]));
  // The best sides of a row, each better than another one by at least `min`
  const bestOf = (v, dir, min) => {
    const best = dir < 0 ? Math.min(...Object.values(v)) : Math.max(...Object.values(v));
    const apart = (x, y) => x !== y && Math.abs(x - y) >= min - 1e-9;
    return sides.filter((k) => !apart(v[k], best) && sides.some((o) => (v[o] - v[k]) * dir < 0 && apart(v[o], v[k])));
  };
  // A number: text of a value, direction (-1 = lower is easier, 0 = neither), smallest difference to mark,
  // and how the text rounds it, so that the difference fits the two values shown
  const num = (label, get, text, { dir = 0, min = 0, round = Math.round } = {}) => {
    const v = each(get);
    if (!some((s) => finite(get(s)))) return null;
    const row = { label, ...each((_, k) => (finite(v[k]) ? text(v[k]) : '–')), diff: '', better: [] };
    if (!sides.every((k) => finite(v[k]))) return row;
    const r = each((_, k) => round(v[k]));
    if (sides.length === 2) { const d = r.b - r.a; row.diff = Math.abs(d) < 1e-9 ? 'Same' : signed(d, text(Math.abs(d))); }
    if (dir) row.better = bestOf(r, dir, min);
    return row;
  };
  const words = (label, get) => ({ label, ...each((s) => get(s) ?? '–'), diff: sides.length === 2 && get(sums.a) === get(sums.b) ? 'Same' : '', better: [] });
  const section = (x) => (x ? `${m0(Math.abs(x.heightM))} over ${km1(x.lengthKm)}, ${Math.abs(x.avgSlope).toFixed(0)} %` : 'None over 20 m');
  // With the date when the routes do not all end on the day they start, or on different days
  const dated = some((s) => s.days > 1) || new Set(sides.map((k) => sums[k].finish?.toDateString())).size > 1;
  const finishText = (s) => (!s.finish ? null : dated ? formatDateTime(s.finish) : clock24(s.finish));
  const wx = (get) => (s) => (s.weather ? get(s.weather) : null);
  const pts = (label, key, noun) => [
    num(label, (s) => s[key]?.count ?? null, (v) => String(v), sameFor(key) ? { dir: 1, min: 1 } : {}),
    num(`Longest stretch without ${noun}`, (s) => s[key]?.gap.km ?? null, km1, { round: to1, ...(sameFor(key) ? { dir: -1, min: 1 } : {}) }),
  ];
  const groups = [
    ['Route', [
      num('Distance', (s) => s.km, km1, { dir: -1, min: 0.5, round: to1 }),
      num('Ascent', (s) => s.ascent, m0, { dir: -1, min: 25 }),
      num('Descent', (s) => s.descent, m0, { dir: -1, min: 25 }),
      { ...words('Difficulty', (s) => s.difficulty), badge: true, better: bestOf(each((s) => levelRank(s.difficulty)), -1, 1) },
      num(some((s) => s.days > 1) ? 'Effort of the hardest day' : 'Effort', (s) => s.hardestEffort, (v) => `${v.toFixed(1)} effort km`, { dir: -1, min: 1, round: to1 }),
      num('Along roads', (s) => s.roadKm, km1, { dir: -1, min: 0.3, round: to1 }),
      num('Quiet', (s) => (s.quiet === null ? null : s.quiet * 100), (v) => `${Math.round(v)} %`, { dir: 1, min: 5 }),
      num('Through towns', (s) => s.townKm, km1, { dir: -1, min: 0.3, round: to1 }),
      num('Extra length for “Wild route”', (s) => s.extraKm, (v) => (v < 0 ? `−${km1(-v)}` : km1(v)), { dir: -1, min: 0.5, round: to1 }),
      num('Walked twice', (s) => s.repeatKm, km1, { dir: -1, min: 0.3, round: to1 }),
      num(`Steeper than ${STEEP_PCT} %`, (s) => s.steepKm, km1, { dir: -1, min: 0.3, round: to1 }),
      num('Steepest uphill', (s) => s.maxUp, (v) => `${v.toFixed(0)} %`, { dir: -1, min: 3 }),
      num('Steepest downhill', (s) => s.maxDown, (v) => `${v.toFixed(0)} %`, { dir: -1, min: 3 }),
      words('Biggest climb', (s) => section(s.climb)),
      words('Biggest descent', (s) => section(s.descentPart)),
      num('Highest point', (s) => s.maxElevation, m0),
      num('Lowest point', (s) => s.minElevation, m0),
      words('Shape', (s) => (s.loop ? 'Loop' : 'One way')),
      sides.every((k) => sums[k].countries) ? words('Countries', (s) => s.countries.join(' → ') || 'Unknown') : null,
      { label: sides.length > 2 ? 'On the same path as another' : 'On the same path as the other', ...each((_, k) => km1(shared[k])), diff: '', better: [] },
    ]],
    ['Time', [
      num('Hiking days', (s) => s.days, String, { dir: -1, min: 1 }),
      num('Total time', (s) => s.minutes, hm, { dir: -1, min: 10 }),
      num('Moving time', (s) => s.movingMinutes, hm, { dir: -1, min: 10 }),
      num('Break time', (s) => s.breakMinutes, hm),
      num('Average moving speed', (s) => s.kmh, (v) => `${v.toFixed(1)} km/h`, { round: to1 }),
      words('Finish', finishText),
      num('Time left before sunset', (s) => s.marginMin, (v) => (v < 0 ? `−${hm(-v)}` : hm(v)), some((s) => (s.marginMin ?? 0) < TIGHT_MIN) ? { dir: 1, min: 15 } : {}),
    ]],
    ['Weather while hiking', [
      some((s) => s.weather) ? words('Temperature', wx((w) => (finite(w.min) ? `${w.min.toFixed(0)} to ${w.max.toFixed(0)} °C` : null))) : null,
      num('Hottest moment, in the sun', (s) => s.peak, (v) => `${v.toFixed(0)} °C`, some((s) => (s.peak ?? 0) >= HEAT_FROM_C) ? { dir: -1, min: 1 } : {}),
      num('Rain', wx((w) => w.rain), (v) => `${v.toFixed(1)} mm`, { dir: -1, min: 1, round: to1 }),
      num('Chance of rain', wx((w) => w.rainChance), (v) => `${Math.round(v)} %`, { dir: -1, min: 10 }),
      num('Strongest gusts', wx((w) => w.gust), (v) => `${Math.round(v)} km/h`, { dir: -1, min: 10 }),
      num('Warnings', wx((w) => w.warnings.length), String, { dir: -1, min: 1 }),
    ]],
    ['Water and food', [
      num('Water needed', (s) => s.water?.perPerson ?? null, waterL, { dir: -1, min: 0.5, round: roundUpHalf }),
      some((s) => s.days > 1) ? num('Most water on one day', (s) => s.maxDayWater, waterL, { dir: -1, min: 0.5, round: roundUpHalf }) : null,
      ...pts('Water points', 'waterPoints', 'a water point'),
      ...pts('Resupply points', 'resupply', 'resupply'),
    ]],
    ['As recorded in the file', some((s) => s.recorded) ? [
      num('Total time', (s) => s.recorded?.minutes ?? null, hm),
      num('Moving time', (s) => s.recorded?.movingMinutes ?? null, hm),
      num('Break time', (s) => s.recorded?.breakMinutes ?? null, hm),
      num('Moving speed', (s) => s.recorded?.movingKmh ?? null, (v) => `${v.toFixed(1)} km/h`, { round: to1 }),
    ] : []],
  ];
  return groups.map(([title, rows]) => ({ title, rows: rows.filter(Boolean) })).filter((g) => g.rows.length > 0);
}

// ---------- Shared path ----------
export const SAME_PATH_M = 40; // two trails closer than this count as the same path (GPS error included)
const SAMPLE_M = 20;

// Calls fn(lat, lon, km) about every SAMPLE_M metres along the trail; km: length of the piece it stands for
function samples(points, fn) {
  for (let i = 1; i < points.length; i++) {
    const [p, q] = [points[i - 1], points[i]];
    if (p.segment !== q.segment) continue;
    const km = q.distance - p.distance;
    const n = Math.max(1, Math.ceil((km * 1000) / SAMPLE_M));
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n;
      fn(p.lat + (q.lat - p.lat) * f, p.lon + (q.lon - p.lon) * f, km / n);
    }
  }
}

// km of each trail that runs on another one: { a, b, c? }. trails: { a: points, b: points, c? }
export function sharedPath(trails, maxM = SAME_PATH_M) {
  const sides = Object.keys(trails);
  const cos = Math.cos((trails.a[0].lat * Math.PI) / 180);
  const xy = (lat, lon) => [lon * 111195 * cos, lat * 111195];
  const cell = (v) => Math.floor(v / maxM);
  const grid = (points) => {
    const cells = new Map();
    samples(points, (lat, lon) => {
      const [x, y] = xy(lat, lon);
      const key = `${cell(x)},${cell(y)}`;
      if (!cells.has(key)) cells.set(key, []);
      cells.get(key).push([x, y]);
    });
    return cells;
  };
  const kmNear = (points, grids) => {
    let km = 0;
    samples(points, (lat, lon, length) => {
      const [x, y] = xy(lat, lon);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          const key = `${cell(x) + i},${cell(y) + j}`;
          if (grids.some((cells) => cells.get(key)?.some(([u, v]) => (u - x) ** 2 + (v - y) ** 2 <= maxM * maxM))) { km += length; return; }
        }
      }
    });
    return km;
  };
  const grids = Object.fromEntries(sides.map((k) => [k, grid(trails[k])]));
  return Object.fromEntries(sides.map((k) => [k, kmNear(trails[k], sides.filter((o) => o !== k).map((o) => grids[o]))]));
}

// ---------- Ghost race ----------
const HOUR = 3600000;

// A hiker following the plan. t: planned hours at each point. Returns { points, slopes, hoursAt, stages, kinds }
// with stages [{ start, end (ms), from, to (hours along hoursAt) }], one for each hiking day
export function plannedHiker({ analysis, dayPlan, t }) {
  const stages = dayPlan.legs.map((d) => ({ start: d.start.getTime(), end: computeFinish(d.start, d.hours).getTime(), from: t[d.fromIndex], to: t[d.toIndex] }));
  return { points: analysis.points, slopes: analysis.slopes, hoursAt: t, stages, kinds: null };
}

// The same hiker, with times counted from the own start instead of the clock
export function fromOwnStart(hiker) {
  const t0 = hiker.stages[0]?.start ?? 0;
  return { ...hiker, stages: hiker.stages.map((x) => ({ ...x, start: x.start - t0, end: x.end - t0 })) };
}

// A hiker walking exactly as recorded, from time 0 on, rests included
export function recordedHiker(analysis) {
  const first = analysis.points.find((p) => p.time)?.time.getTime();
  let last = 0;
  const hoursAt = analysis.points.map((p) => { if (p.time) last = Math.max(last, (p.time.getTime() - first) / HOUR); return last; });
  return { points: analysis.points, slopes: analysis.slopes, hoursAt, stages: [{ start: 0, end: last * HOUR, from: 0, to: last }], kinds: analysis.stats.recorded.kinds };
}

// First index whose value is at least v (binary search; values never go down)
export function indexFrom(values, v) {
  let lo = 0;
  let hi = values.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (values[mid] >= v) hi = mid; else lo = mid + 1;
  }
  return lo;
}

export const HIKER_STATE = {
  waiting: 'Not started yet', night: 'Camping for the night', rest: 'Resting', up: 'Climbing', down: 'Going down', level: 'On level ground', done: 'Finished',
};

// Where a hiker is at a moment (ms): { index (next trail point), km, lat, lon, elevation, hours, done (0 to 1), state }
export function hikerAt(hiker, now) {
  const { points, slopes, hoursAt, stages, kinds } = hiker;
  const total = hoursAt[hoursAt.length - 1];
  const stage = stages.find((x) => now < x.end);
  const hours = !stage ? total : stage.from + Math.min(1, Math.max(0, now - stage.start) / Math.max(1, stage.end - stage.start)) * (stage.to - stage.from);
  const i = Math.max(1, indexFrom(hoursAt, hours - 1e-9));
  const [p, q] = [points[i - 1], points[i]];
  const span = hoursAt[i] - hoursAt[i - 1];
  // Across a gap between two segments the hiker stays at its near side
  const f = !stage ? 1 : p.segment !== q.segment || !(span > 0) ? 0 : Math.min(1, Math.max(0, (hours - hoursAt[i - 1]) / span));
  const mix = (k) => p[k] + (q[k] - p[k]) * f;
  const slope = slopes[i - 1] ?? 0;
  let state = slope >= SLOPE_CLASSES[0] ? 'up' : slope <= -SLOPE_CLASSES[0] ? 'down' : 'level';
  if (!stage) state = 'done';
  else if (now < stage.start) state = stage === stages[0] ? 'waiting' : 'night';
  else if (kinds && kinds[i] !== MOVING) state = 'rest';
  const km = mix('distance');
  return { index: i, km, lat: mix('lat'), lon: mix('lon'), elevation: mix('elevation'), hours, done: km / (points[points.length - 1].distance || 1), state };
}

// The race of the hikers: { start, end } in ms, and skip(now): when nobody is walking (nights), the moment
// the next one starts; otherwise now
export function raceTimes(hikers) {
  const stages = hikers.flatMap((h) => h.stages);
  const walking = (now) => stages.some((x) => now >= x.start && now < x.end);
  return {
    start: Math.min(...stages.map((x) => x.start)),
    end: Math.max(...stages.map((x) => x.end)),
    skip: (now) => {
      if (walking(now)) return now;
      const next = stages.map((x) => x.start).filter((x) => x > now);
      return next.length ? Math.min(...next) : now;
    },
  };
}

// Round steps for an axis: about n ticks from lo to hi
export function axisTicks(lo, hi, n) {
  const raw = (hi - lo) / n || 1;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 5, 10].map((k) => k * mag).find((x) => x >= raw);
  const out = [];
  for (let v = Math.ceil(lo / step - 1e-9) * step; v <= hi + step * 1e-9; v += step) out.push(Math.round(v * 1e6) / 1e6);
  return out;
}
