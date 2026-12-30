// The plan of one trail: time, hiking days, daylight, water, weather and heat. Used for the open trail and for
// the second trail on the Compare tab, so both are worked out in exactly the same way. No React.
import { calculateDistance, computeFinish, hoursToMinutes, parseDateTimeLocal } from './trail.js';
import { estimateTiming } from './timing.js';
import { movingProfile, packBreakHours } from './pack.js';
import { daylightCheck, planDaylightDays } from './daylight.js';
import { isOnline } from './connection.js';
import { fetchDayWeather, summarizeDay, trailProfile, weatherIsOld } from './weather.js';
import { ascentWater, hikingWater, hourKeys, litresPerHourFromTemp, LPH_FALLBACK, meanTemperature } from './water.js';
import { dayHeat, heatSuggestion } from './heat.js';
import { findKeySections } from './climbs.js';

// Keeps the newest `max` entries of a cache object (#63)
export const pruneCache = (obj, max = 12) => Object.fromEntries(Object.entries(obj || {}).slice(-max));
export const netKey = (...parts) => parts.map((v) => (typeof v === 'number' ? v.toFixed(4) : v instanceof Date ? v.toISOString() : String(v))).join('|');

export const NO_PLAN = { legs: [], startMoved: false, tooLong: false };

// Total time = moving time + breaks; the finish and the water estimate use the total.
// pace: { movingSpeed, packWeight, bodyWeight, packSlowdown (of a shared plan, or null), packBreakRate, breakPerKm,
// breakPer100m, startDateTime, waySpeeds }. analysis.ways: the kinds of way along the trail, see surface.js, if known
export function planTiming(analysis, { movingSpeed, packWeight, bodyWeight, packSlowdown, packBreakRate, breakPerKm, breakPer100m, startDateTime, waySpeeds }) {
  const s = analysis.stats;
  // Steep pieces, up or down, the kind of way and a pack (Pandolf) change the moving speed
  const { movingAt, hours: movingHours, gradeFactor, wayFactor, packFactor } = movingProfile(analysis.points, analysis.slopes, movingSpeed, packWeight, bodyWeight, packSlowdown, analysis.ways, waySpeeds);
  // Hours from the start up to a trail point, breaks included
  const partTiming = (km, ascentM, i) => estimateTiming(movingAt[i], km, ascentM, {
    breakMinPerKm: breakPerKm, breakMinPer100m: breakPer100m, scaleHours: movingHours,
    packBreakHours: packBreakHours(packWeight, packBreakRate, movingAt[i]),
  });
  const timeAt = (km, ascentM, i) => partTiming(km, ascentM, i).totalHours;
  const t = partTiming(s.totalDistance, s.totalAscent, movingAt.length - 1);
  // Moving and break minutes are rounded on their own; the total is their sum, so the lines always add up
  const movingMinutes = hoursToMinutes(t.movingHours);
  const packBreakMinutes = hoursToMinutes(t.packBreakHours);
  const breakMinutes = hoursToMinutes(t.breakHours);
  const minutes = movingMinutes + breakMinutes;
  const hours = minutes / 60;
  const start = parseDateTimeLocal(startDateTime);
  const finish = start ? computeFinish(start, hours) : null;
  return {
    hours,
    minutes,
    packFactor,
    gradeFactor,
    wayFactor,
    timeAt,
    movingAt,
    flatSpeed: movingSpeed,
    packSpeed: movingSpeed / (gradeFactor * wayFactor * packFactor), // average over the trail, steepness, kinds of way and pack included
    movingMinutes,
    breakMinutes,
    distanceBreakMinutes: hoursToMinutes(t.distanceBreakHours),
    climbBreakMinutes: breakMinutes - packBreakMinutes - hoursToMinutes(t.distanceBreakHours),
    packBreakMinutes,
    start,
    finish,
  };
}

// Actual times of a recorded file in whole minutes, or null
export function recordedMinutes(stats) {
  const r = stats?.recorded;
  if (!r) return null;
  const movingMinutes = hoursToMinutes(r.movingHours);
  const minutes = hoursToMinutes(r.totalHours);
  return { movingMinutes, breakMinutes: minutes - movingMinutes, minutes, movingKmh: r.movingHours > 0 ? r.movingKm / r.movingHours : null };
}

// Hiking days (#17, #19, #20, #29): each day ends before sunset (and at the max hours or km per day in
// those modes), next days start in the morning. A typed end km overrides where that day ends.
export function planDays(analysis, timing, { planMode, maxDayHours, maxDayKm, stopBeforeSunset, morningStart }, dayEnds = []) {
  if (!timing?.start) return NO_PLAN;
  return planDaylightDays(analysis.points, timing.hours, timing.start, timing.timeAt, {
    stopBeforeSunsetMin: stopBeforeSunset,
    morning: morningStart,
    endsKm: dayEnds,
    maxHours: planMode === 'hours' ? maxDayHours : null,
    maxKm: planMode === 'km' ? maxDayKm : null,
  });
}

// Daylight at each day's finish (#19), computed locally from the sun's position at the day's end point
export function planDaylight(legs, stopBeforeSunset) {
  return legs.map((d) => {
    const finish = computeFinish(d.start, d.hours);
    return { day: d.day, start: d.start, finish, ...daylightCheck(d.start, finish, d.hours, d.endLat, d.endLon, stopBeforeSunset / 60) };
  });
}

// The end of the last hiking day: later than start + total time when there are nights in between, or when the
// hike begins the next morning because the start is too close to sunset
export const planFinish = (daylight, timing) => daylight[daylight.length - 1]?.finish ?? timing?.finish ?? null;

// Saved weather of a place near a hiking day's, for a route changed without a connection: the day's hours are picked
// anew from the whole days that are saved. null when there is none within NEAR_WEATHER_KM for all these hours
const NEAR_WEATHER_KM = 10;
export function weatherNearby(weather, d) {
  const keys = hourKeys(d.start, d.hours);
  let best = null;
  for (const [key, w] of Object.entries(weather ?? {})) {
    const [lat, lon] = key.split('|').map(Number);
    const km = calculateDistance(lat, lon, d.lat, d.lon);
    if (!w?.allHours || !(km <= NEAR_WEATHER_KM) || (best && km >= best.km)) continue;
    const hours = w.allHours.filter((h) => keys.includes(h.time));
    if (hours.length === keys.length) best = { km, w: { ...w, hours } };
  }
  return best?.w ?? null;
}

const dayOfWeather = (d, w) => ({
  ...d, weather: w, old: weatherIsOld(w, d.start, d.hours), summary: summarizeDay(w.hours, { maxElevation: d.maxElevation, gridElevation: w.gridElevation }),
});
const weatherKey = (d) => netKey(d.lat, d.lon, d.start, d.hours);

// The saved weather of each hiking day, of any age, to show until the latest is there; null when a day has none
export function savedPlanWeather(legs, cacheRef) {
  const days = legs.map((d) => cacheRef.current.weather?.[weatherKey(d)] ?? weatherNearby(cacheRef.current.weather, d));
  return days.every(Boolean) ? legs.map((d, i) => dayOfWeather(d, days[i])) : null;
}

// Weather of each hiking day. cacheRef.current.weather keeps the answers by request, with the time they were loaded (at).
// Old ones, and those loaded before `since` (ms), are loaded again with a connection, and stay in use when that fails.
export function loadPlanWeather(legs, cacheRef, since, signal) {
  return Promise.all(legs.map((d) => {
    const key = weatherKey(d);
    const cached = cacheRef.current.weather?.[key];
    const good = cached && (!isOnline() || ((cached.at ?? 0) >= since && !weatherIsOld(cached, d.start, d.hours)));
    return (good ? Promise.resolve(cached) : fetchDayWeather(d.lat, d.lon, d.start, d.hours, signal).then((r) => {
      const w = { ...r, at: Date.now() };
      const { [key]: _old, ...others } = cacheRef.current.weather ?? {};
      cacheRef.current.weather = pruneCache({ ...others, [key]: w }, 30);
      return w;
    }, (e) => {
      const known = cached ?? weatherNearby(cacheRef.current.weather, d);
      if (e.name === 'AbortError' || !known) throw e;
      return known;
    }))
      .then((w) => dayOfWeather(d, w))
      .catch((e) => { if (e.name === 'AbortError') throw e; return { ...d, error: true }; });
  }));
}

// Water rate and amounts, for one person. Each hiking day uses the mean temperature of its own hiking hours (#87); a day
// without a temperature takes the mean of the other days, or the fallback rate.
export function planWater(analysis, timing, legs, dayWeather, { lphOverride, overnightLitres, ascentMl }) {
  const days = Math.max(1, legs.length);
  const dayTemps = legs.map((d) => {
    const w = dayWeather.days.find((x) => x.day === d.day && !x.error && x.start.getTime() === d.start.getTime() && x.hours === d.hours && x.lat === d.lat && x.lon === d.lon);
    return w ? meanTemperature(w.weather.hours) : null;
  });
  const knownTemps = dayTemps.filter((t) => t !== null);
  const otherDaysTemp = knownTemps.length ? knownTemps.reduce((a, b) => a + b, 0) / knownTemps.length : NaN;
  const dayLphFromTemp = dayTemps.map((t) => litresPerHourFromTemp(t ?? otherDaysTemp));
  const plannedHours = legs.reduce((t, d) => t + d.hours, 0);
  // Average over all hiking hours; the day-by-day rates are the ones used
  const lphFromTemp = plannedHours > 0
    ? Math.round((legs.reduce((t, d, i) => t + d.hours * dayLphFromTemp[i], 0) / plannedHours) * 100) / 100 : LPH_FALLBACK;
  const litresPerHour = lphOverride ?? lphFromTemp;
  // Water per hiking day (#20): hiking + ascent + the night after it (not after the last day)
  const dayWater = timing ? legs.map((d, i) => {
    const lph = lphOverride ?? dayLphFromTemp[i];
    const hiking = hikingWater(lph, d.hours);
    const night = d.day < days ? overnightLitres : 0;
    return { day: d.day, temp: dayTemps[i], lph, hiking, perPerson: hiking + ascentWater(d.ascent, ascentMl) + night };
  }) : [];
  let water = null;
  if (timing) {
    // Without a start time there are no hiking days yet: all hours at one rate
    const hiking = dayWater.length ? dayWater.reduce((t, d) => t + d.hiking, 0) : hikingWater(litresPerHour, timing.hours);
    const nights = days - 1;
    const ascent = ascentWater(analysis.stats.totalAscent, ascentMl);
    const overnight = nights * overnightLitres;
    const perPerson = hiking + ascent + overnight;
    water = { hiking, ascent, nights, overnight, perPerson };
  }
  return { dayTemps, knownTemps, dayLphFromTemp, lphFromTemp, litresPerHour, dayWater, water };
}

// Heat and sun risk per hiking day (#45): sun feel along the hike, hot climbs, and a better start time.
// t: planned hours at each trail point (trailProfile)
export function planHeat({ dayWeather, t, keySections, legs, daylight, stopBeforeSunset }) {
  if (dayWeather.status !== 'ok' || !t) return [];
  return dayWeather.days.filter((d) => !d.error && d.weather?.allHours).map((d) => {
    const i = legs.findIndex((w) => w.day === d.day);
    const climbs = keySections.climbs
      .filter((x) => x.day === d.day)
      .map((x) => ({ id: x.id, fromH: t[x.fromIndex] - t[d.fromIndex], toH: t[x.toIndex] - t[d.fromIndex] }));
    const args = { allHours: d.weather.allHours, start: d.start, hours: d.hours, climbs };
    const dl = daylight[i];
    const earliest = dl?.sunrise ? new Date(dl.sunrise.getTime() - 30 * 60000) : null;
    const latest = dl?.sunset ? new Date(dl.sunset.getTime() - (stopBeforeSunset / 60 + d.hours) * 3600000) : null;
    return { day: d.day, start: d.start, heat: dayHeat(args), suggestion: heatSuggestion({ ...args, earliest, latest }) };
  });
}

// Trail ends within 200 m of where it starts
export const isLoopTrail = (pts) => pts.length > 1 && calculateDistance(pts[0].lat, pts[0].lon, pts[pts.length - 1].lat, pts[pts.length - 1].lon) < 0.2;

// Everything about a trail that needs no online data. t: planned hours at each point. dayEnds: typed day ends, if any
export function planRoute(analysis, { pace, dayRules, dayEnds }) {
  const timing = planTiming(analysis, pace);
  const dayPlan = planDays(analysis, timing, dayRules, dayEnds);
  const daylight = planDaylight(dayPlan.legs, dayRules.stopBeforeSunset);
  return {
    analysis, timing, dayPlan, daylight,
    finishAt: planFinish(daylight, timing),
    keySections: findKeySections(analysis.points, analysis.slopes, dayPlan.legs),
    t: trailProfile(analysis.points, timing.hours, timing.timeAt).t,
  };
}
