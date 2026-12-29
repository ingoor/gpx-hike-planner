// Difficulty of a hiking day and of the whole trip. No React, so it can be tested on its own.
//
// A day is rated by its effort km: distance + 1 km per 100 m of ascent + a surcharge for steep ground, up or
// down. The surcharge covers steep descents, which the ascent does not count, and is close to the Swiss rule
// (1 km per 150 m of steep descent). The hardest day rates the trip, so easy days never add up to a hard one.

export const LEVELS = ['Easy', 'Moderate', 'Hard'];
// From this many effort km a day is moderate or hard: roughly 4 and 6 to 7 hours with breaks at the default pace
export const MODERATE_FROM = 15;
export const HARD_FROM = 25;
const ASCENT_PER_KM = 100; // m of ascent that count as 1 km
export const STEEP_PCT = 15; // each km steeper than this counts 1 km extra ...
export const VERY_STEEP_PCT = 30; // ... and steeper than this 2 km extra

const to1 = (v) => Math.round(v * 10) / 10;
export const levelRank = (level) => LEVELS.indexOf(level);

// Rating of the trail between two point indexes: { level, effort, km, ascent, climbKm, steepKm }.
// The parts are rounded to 0.1 km before they are added, so the sum shown always adds up and fits the level.
export function rateStretch({ points, slopes }, from = 0, to = points.length - 1) {
  let ascent = 0;
  let steep = 0;
  for (let i = from; i < to; i++) {
    if (slopes[i] === null) continue; // a gap between segments
    ascent += Math.max(0, points[i + 1].elevation - points[i].elevation);
    const grade = Math.abs(slopes[i]);
    const extra = grade > VERY_STEEP_PCT ? 2 : grade > STEEP_PCT ? 1 : 0;
    steep += extra * (points[i + 1].distance - points[i].distance);
  }
  const km = to1(points[to].distance - points[from].distance);
  const climbKm = to1(ascent / ASCENT_PER_KM);
  const steepKm = to1(steep);
  const effort = to1(km + climbKm + steepKm);
  return { level: effort >= HARD_FROM ? 'Hard' : effort >= MODERATE_FROM ? 'Moderate' : 'Easy', effort, km, ascent, climbKm, steepKm };
}

// "2 hard, 1 moderate, 3 easy days", hardest first
function splitText(days) {
  const parts = [...LEVELS].reverse().map((level) => [days.filter((d) => d.level === level).length, level.toLowerCase()]).filter(([n]) => n > 0);
  return `${parts.map(([n, level]) => `${n} ${level}`).join(', ')} ${parts[parts.length - 1][0] === 1 ? 'day' : 'days'}`;
}

// Rating of the trip: { level, days: [rating of each day], hardest: rating of the hardest day, hardestDay, split }.
// split is '' for a single day. Without planned days the trail counts as one day.
export function rateTrip(analysis, legs) {
  const days = legs.length ? legs.map((d) => rateStretch(analysis, d.fromIndex, d.toIndex)) : [rateStretch(analysis)];
  const at = days.reduce((best, d, i) => (d.effort > days[best].effort ? i : best), 0);
  return { level: days[at].level, days, hardest: days[at], hardestDay: at + 1, split: days.length > 1 ? splitText(days) : '' };
}

// "24.5 effort km = 19.0 km + 5.2 for 520 m ascent + 0.3 for steep sections"
export const effortText = (d) => `${d.effort.toFixed(1)} effort km = ${d.km.toFixed(1)} km + ${d.climbKm.toFixed(1)} for ${Math.round(d.ascent)} m ascent`
  + (d.steepKm > 0 ? ` + ${d.steepKm.toFixed(1)} for steep sections` : '');
export const RATING_RULE = `Effort km = distance + 1 km per ${ASCENT_PER_KM} m of ascent + 1 km for each km steeper than ${STEEP_PCT} %, up or down (2 km above ${VERY_STEEP_PCT} %). `
  + `Easy: under ${MODERATE_FROM}. Moderate: ${MODERATE_FROM} to under ${HARD_FROM}. Hard: ${HARD_FROM} or more.`;
