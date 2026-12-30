// Plans ticked in Start, compared with each other: every plan keeps its own settings (date, pack, speed, …).
// No React, so it can be tested on its own.
import { formatDateTime, parseDateTimeLocal, readTrailFile, reverseAnalysis, trimAnalysis } from './trail.js';
import { findHeights, hasHeights, putHeights } from './trailHeights.js';
import { findWays } from './pathTypes.js';
import { usesKinds } from './surface.js';
import { RESUPPLY_LIST_VERSION } from './resupply.js';
import { WATER_LIST_VERSION } from './water.js';

export const MAX_TICKED = 3;
const MODE_LABEL = { km: 'By max km', hours: 'By max hours', daylight: 'Morning to evening' };

// A saved plan as the Compare page needs it, or null when its trail cannot be read.
// defaults: settings an older plan does not have; bodyWeightOf(text): the body weight in kg;
// fresh(cache, version): the saved points, or null when they are too old, with gen -1 when a newer kind of list exists; way: { roadKm, quiet, townKm } of its route, see wayOf in TrailAnalyzer.jsx, or null
export async function planItem(plan, { defaults, bodyWeightOf, fresh, way }) {
  const own = Object.fromEntries(Object.entries(plan.settings ?? {}).filter(([, v]) => v !== undefined));
  const st = { ...defaults, ...own };
  const { analysis: read } = await readTrailFile(new File([plan.file], plan.fileName), plan.fileName);
  if (!(read?.points.length > 1)) return null;
  const heights = hasHeights(read) ? null : plan.heights ?? await findHeights(read);
  const whole = heights ? putHeights(read, heights) : read;
  // The kinds of way, for the time
  const ways = plan.ways ?? st.ways ?? (usesKinds(st.waySpeeds) ? await findWays(whole.points) : null);
  if (ways) whole.ways = ways;
  // As the plan shows it: in its direction, from its start on the trail
  const directed = st.reversed ? reverseAnalysis(whole) : whole;
  const trimmed = Number(st.startKm) > 0 ? trimAnalysis(directed, Number(st.startKm)) : null;
  return {
    plan, settings: st, label: st.trailName || plan.fileName,
    analysis: trimmed ?? directed, dayEnds: plan.dayEnds ?? [],
    reversed: false, canReverse: !trimmed, // turned round on the Compare page
    water: fresh(plan.water, WATER_LIST_VERSION), resupply: fresh(plan.resupply, RESUPPLY_LIST_VERSION), netRef: { current: { weather: { ...plan.net?.weather } } },
    way: trimmed ? null : way,
    rules: {
      pace: {
        movingSpeed: st.movingSpeed, packWeight: st.packWeight, bodyWeight: bodyWeightOf(st.bodyWeightText), packSlowdown: st.bodyWeightText === '' ? st.packSlowdown ?? null : null, packBreakRate: st.packBreakRate,
        breakPerKm: st.breakPerKm, breakPer100m: st.breakPer100m, startDateTime: st.startDateTime, waySpeeds: st.waySpeeds,
      },
      dayRules: { planMode: MODE_LABEL[st.planMode] ? st.planMode : 'hours', maxDayHours: st.maxDayHours, maxDayKm: st.maxDayKm, stopBeforeSunset: st.stopBeforeSunset, morningStart: st.morningStart },
      waterRules: { lphOverride: st.lphOverride, overnightLitres: st.overnightLitres, ascentMl: st.ascentMl },
    },
  };
}

// The settings side by side: [{ label, name (in a sentence), values, differ }]. Date, pack and speed always, the others
// only where they differ. items: from planItem
export function settingRows(items) {
  const row = (label, name, get, always = false) => {
    const values = items.map((x) => get(x.rules, x));
    const differ = new Set(values).size > 1;
    return always || differ ? { label, name, values, differ } : null;
  };
  return [
    row('Start', 'start', ({ pace }) => { const d = parseDateTimeLocal(pace.startDateTime); return d ? formatDateTime(d) : 'Not set'; }, true),
    row('Pack weight', 'pack weight', ({ pace }) => `${pace.packWeight} kg`, true),
    row('Moving speed on flat ground', 'speed', ({ pace }) => `${pace.movingSpeed.toFixed(1)} km/h`, true),
    row('Speed on footpaths, dirt roads, paved ways', 'speed', ({ pace }) => (pace.waySpeeds ?? []).map((v) => `${v} %`).join(', ')),
    row('Break per km', 'breaks', ({ pace }) => `${pace.breakPerKm} min`),
    row('Break per 100 m ascent', 'breaks', ({ pace }) => `${pace.breakPer100m} min`),
    row('Pack break per hour and kg', 'breaks', ({ pace }) => `${pace.packBreakRate} min`),
    row('Body weight', 'body weight', ({ pace }) => (pace.packSlowdown ? 'Not shared' : `${pace.bodyWeight} kg`)),
    row('Hiking days', 'daily limits', ({ dayRules: d }) => (d.planMode === 'km' ? `Up to ${d.maxDayKm} km a day` : d.planMode === 'hours' ? `Up to ${d.maxDayHours} h a day` : MODE_LABEL.daylight)),
    row('Next days start at', 'daily limits', ({ dayRules: d }) => (d.morningStart === 'sunrise' ? 'Sunrise' : d.morningStart)),
    row('Stop hiking before sunset', 'daily limits', ({ dayRules: d }) => `${d.stopBeforeSunset} min`),
    row('Day ends set by hand', 'daily limits', (_, x) => ((x.reversed ? [] : x.dayEnds).some((km) => km !== null && km !== undefined) ? 'Yes' : 'No')),
    row('Water per hour', 'water', ({ waterRules: w }) => (w.lphOverride === null ? 'By temperature' : `${w.lphOverride} L`)),
    row('Extra water per 100 m ascent', 'water', ({ waterRules: w }) => `${w.ascentMl} ml`),
    row('Overnight water', 'water', ({ waterRules: w }) => `${w.overnightLitres} L`),
  ].filter(Boolean);
}
