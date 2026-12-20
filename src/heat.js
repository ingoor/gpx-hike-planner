// Heat and sun risk (#45). An estimate, not an official warning.
// "Sun feel" = the feels-like (apparent) temperature, plus up to SUN_BONUS_C in full sun, because most
// trails give little shade. Climbs count double: the effort adds heat.

const finite = (v) => typeof v === 'number' && Number.isFinite(v);

export const HEAT_FROM_C = 24; // sun feel where heat starts to count
const SUN_BONUS_C = 5; // added at FULL_SUN_WM2 of sunshine
const FULL_SUN_WM2 = 900;
const CLIMB_EFFORT_C = 2; // climbing feels this much hotter
const STEP_H = 0.25; // the hike is sampled every 15 minutes

// [from °C, key, label], hottest first
export const HEAT_LEVELS = [
  [32, 'very-hot', 'Very hot'],
  [28, 'hot', 'Hot'],
  [HEAT_FROM_C, 'warm', 'Warm'],
];

// Sun feel of one hour: { temp, feels, sun (W/m²) } -> °C, or null
export function sunFeel(h) {
  if (!h) return null;
  const base = finite(h.feels) ? h.feels : h.temp;
  if (!finite(base)) return null;
  const sun = finite(h.sun) ? Math.min(1, Math.max(0, h.sun) / FULL_SUN_WM2) * SUN_BONUS_C : 0;
  return base + sun;
}

// { key, label } for a sun feel, or null under HEAT_FROM_C
export function heatLevel(feel) {
  if (!finite(feel)) return null;
  const hit = HEAT_LEVELS.find(([from]) => feel >= from);
  return hit ? { key: hit[1], label: hit[2] } : null;
}

const pad = (n) => String(n).padStart(2, '0');
const hourKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
const stress = (feel) => (finite(feel) ? Math.max(0, feel - HEAT_FROM_C) ** 2 : 0);

// Sun feel along a day's hike, every 15 minutes.
// allHours: [{ time: 'YYYY-MM-DDTHH:00', temp, feels, sun }]; start: Date; hours: hiking hours;
// climbs: [{ id, fromH, toH }] in hours from the start.
// Returns { peak, peakAt, level, exposure, climbs: [{ id, at, feel, level }] }
export function dayHeat({ allHours, start, hours, climbs = [] }) {
  const byKey = new Map(allHours.map((h) => [h.time, h]));
  const feelAt = (date) => sunFeel(byKey.get(hourKey(date)));
  let peak = null;
  let peakAt = null;
  let exposure = 0;
  for (let t = 0; t <= hours + 1e-9; t += STEP_H) {
    const at = new Date(start.getTime() + t * 3600000);
    const feel = feelAt(at);
    if (!finite(feel)) continue;
    const climbing = climbs.some((c) => t >= c.fromH && t <= c.toH);
    exposure += stress(feel + (climbing ? CLIMB_EFFORT_C : 0)) * (climbing ? 2 : 1) * STEP_H;
    if (peak === null || feel > peak) { peak = feel; peakAt = at; }
  }
  const climbRisk = climbs.map((c) => {
    const at = new Date(start.getTime() + ((c.fromH + c.toH) / 2) * 3600000);
    const feel = feelAt(at);
    const withEffort = finite(feel) ? feel + CLIMB_EFFORT_C : null;
    return { id: c.id, at, feel: withEffort, level: heatLevel(withEffort) };
  });
  return { peak, peakAt, level: heatLevel(peak), exposure, climbs: climbRisk };
}

// The start time between `earliest` and `latest` (Dates, same day) with the least heat exposure.
// Returns { start, exposure } or null when there is no choice.
export function bestStart({ allHours, hours, climbs, earliest, latest }) {
  if (!earliest || !latest || latest < earliest) return null;
  let best = null;
  const first = new Date(earliest);
  first.setMinutes(Math.ceil(first.getMinutes() / 15) * 15, 0, 0);
  for (let s = first; s <= latest; s = new Date(s.getTime() + STEP_H * 3600000)) {
    const { exposure } = dayHeat({ allHours, start: s, hours, climbs });
    if (best === null || exposure < best.exposure - 1e-6) best = { start: s, exposure };
  }
  return best;
}

// A start-time suggestion when it lowers the heat clearly (at least 15 % less, 30 minutes or more earlier or later)
export function heatSuggestion({ allHours, start, hours, climbs, earliest, latest }) {
  const now = dayHeat({ allHours, start, hours, climbs });
  const atRisk = (now.level && now.level.key !== 'warm') || now.climbs.some((c) => c.level && c.level.key !== 'warm');
  if (!atRisk || now.exposure <= 0) return null;
  const best = bestStart({ allHours, hours, climbs, earliest, latest });
  if (!best) return null;
  const shiftMin = Math.round((best.start - start) / 60000);
  if (Math.abs(shiftMin) < 30 || best.exposure > now.exposure * 0.85) return null;
  return { start: best.start, shiftMin, less: Math.round((1 - best.exposure / now.exposure) * 100) };
}
