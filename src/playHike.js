// "Play the hike": one hiker walks the planned route on the map and the elevation profile, and tooltips tell what comes.
// Times are ms on the clock of the plan. No React, so it can be tested on its own. The parts on the screen: PlayHike.jsx
import { hikerAt, raceTimes } from './compare.js';

export const LEAD_KM = 0.2; // how far before, at least, a climb, a descent or a point its tooltip opens
const PAST_KM = 0.05; // and how far after it the tooltip stays
const GROUP_KM = 0.2; // points of the same kind this close to each other share one tooltip
const LEAD_S = 1.5; // but at least this long at normal speed, so that it can be read before the hiker is there
const DAY_S = 60; // one hiking day takes about this long at normal speed
const LONGEST_S = 180; // and a long tour at most this
const TIP_S = 2.6; // time to read a tooltip at normal speed; less when played faster
const TIP_MIN_S = 1;
const TIPS_MAX = 3; // open at the same time
export const SPEEDS = [0.25, 0.5, 1, 2, 4, 8];

// When the hiker passes a km. Where two days meet: the evening of the first
export function msAtKm({ points, hoursAt, stages }, km) {
  let lo = 0;
  let hi = points.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].distance >= km) hi = mid; else lo = mid + 1;
  }
  const i = Math.max(1, lo);
  const span = points[i].distance - points[i - 1].distance;
  const f = span > 0 ? Math.min(1, Math.max(0, (km - points[i - 1].distance) / span)) : 1;
  const hours = hoursAt[i - 1] + (hoursAt[i] - hoursAt[i - 1]) * f;
  const stage = stages.find((x) => hours <= x.to + 1e-9) ?? stages[stages.length - 1];
  const part = stage.to > stage.from ? Math.min(1, Math.max(0, (hours - stage.from) / (stage.to - stage.from))) : 0;
  return stage.start + part * (stage.end - stage.start);
}

const metres = (m) => `${Math.round(Math.abs(m))} m`;
const some = (names) => (names.length > 3 ? `${names.slice(0, 2).join(', ')} and ${names.length - 2} more` : names.join(', '));

// Points on the way with a tooltip each; neighbours of the same kind together. what: "water points"
function pointEvents(kind, what, list) {
  const groups = [];
  [...list].sort((a, b) => a.atKm - b.atKm).forEach((p) => {
    const group = groups[groups.length - 1];
    if (group && p.atKm - group[0].atKm <= GROUP_KM) group.push(p); else groups.push([p]);
  });
  const nameOf = (p) => p.name || p.type;
  return groups.map((group) => {
    const [p] = group;
    const base = { id: `${kind}-${p.id}`, km: p.atKm, lead: true, color: p.color };
    if (group.length > 1) return { ...base, title: `${group.length} ${what}`, text: some(group.map(nameOf)) };
    const facts = [p.note, p.offTrailM >= 30 && `${Math.round(p.offTrailM / 10) * 10} m off the trail`, p.hours && `Open: ${p.hours}`];
    return { ...base, title: p.name ? `${p.type} · ${p.name}` : p.type, text: facts.filter(Boolean).join(' · ') };
  });
}

// Everything the tooltips tell, in the order of the walk: [{ id, km, at, until (ms), title, text, color, lead }].
// hiker: see plannedHiker. sections: climbs and descents. water, resupply: [{ id, atKm, type, name, note, hours, offTrailM, color }].
// daylight: of each day { sunrise, sunset }. clock(ms): a time as text. heights: whether they are known
export function playEvents({ hiker, legs, sections = [], water = [], resupply = [], daylight = [], heights = true, colors = {}, clock }) {
  const { points, stages } = hiker;
  const lastKm = points[points.length - 1].distance;
  const events = [...pointEvents('water', 'water points', water), ...pointEvents('resupply', 'places for supplies', resupply)];
  const topOf = heights ? points.reduce((best, p) => (p.elevation > best.elevation ? p : best)) : null;
  let topTold = !topOf || topOf.elevation - Math.min(points[0].elevation, points[points.length - 1].elevation) < 20;
  sections.forEach((x) => {
    const up = x.kind === 'climb';
    const color = colors[x.kind];
    events.push({ id: `${x.id}-start`, km: x.fromKm, lead: true, color, title: `${up ? 'Climb' : 'Descent'} ${x.id}`,
      text: `${metres(x.heightM)} ${up ? 'up' : 'down'} in ${x.lengthKm.toFixed(1)} km, ${Math.abs(x.avgSlope).toFixed(0)} % on average` });
    if (legs.some((d) => Math.abs(d.toKm - x.toKm) < PAST_KM)) return; // the end of the day is told there
    const end = points[x.toIndex];
    const highest = up && !topTold && Math.abs(topOf.distance - x.toKm) <= 0.1;
    if (highest) topTold = true;
    events.push({ id: `${x.id}-end`, km: x.toKm, color, title: up ? `Top of ${x.id}` : `End of ${x.id}`,
      text: `${highest ? 'The highest point of the route, ' : ''}${metres(end.elevation)}${highest ? '' : ' high'}` });
  });
  if (!topTold) events.push({ id: 'highest', km: topOf.distance, color: '#0f172a', title: 'Highest point', text: metres(topOf.elevation) });

  const list = events.map((e) => {
    const there = msAtKm(hiker, e.km);
    const morning = stages.find((x) => there <= x.end)?.start ?? there; // never told the evening before
    return { ...e, there, morning, at: e.lead ? Math.max(morning, msAtKm(hiker, Math.max(0, e.km - LEAD_KM))) : there, until: Math.max(there, msAtKm(hiker, Math.min(lastKm, e.km + PAST_KM))) };
  });
  const now = (id, ms, title, text, color = '#334155') => list.push({ id, km: hikerAt(hiker, ms).km, at: ms, until: ms, title, text, color });
  legs.forEach((d, i) => {
    const stage = stages[i];
    const many = legs.length > 1;
    const last = i === legs.length - 1;
    now(`day-${d.day}`, stage.start, many ? `Day ${d.day} starts, ${clock(stage.start)}` : `Start, ${clock(stage.start)}`, `${d.distance.toFixed(1)} km${heights ? `, ${metres(d.ascent)} up, ${metres(d.descent)} down` : ''}`);
    now(`end-${d.day}`, stage.end, last ? `Finish, ${clock(stage.end)}` : `End of day ${d.day}, ${clock(stage.end)}`, last ? `${lastKm.toFixed(1)} km walked` : `Overnight stop at km ${d.toKm.toFixed(1)}`);
    const { sunrise, sunset } = daylight[i] ?? {};
    const inDay = (time) => time && time.getTime() > stage.start && time.getTime() < stage.end;
    const kmLeft = (time) => (d.toKm - hikerAt(hiker, time.getTime()).km).toFixed(1);
    if (inDay(sunrise)) now(`sunrise-${d.day}`, sunrise.getTime(), `Sunrise, ${clock(sunrise.getTime())}`, 'Until here you walk in the dark', '#f59e0b');
    if (inDay(sunset)) now(`sunset-${d.day}`, sunset.getTime(), `Sunset, ${clock(sunset.getTime())}`, `Still ${kmLeft(sunset)} km to go today`, '#f59e0b');
  });
  return list.sort((a, b) => a.at - b.at || a.km - b.km);
}

// What is played: { hiker, events, start, end (ms), skip, perSecond }. day: only that one, or null for the whole route
export function playPlan({ hiker, events, day = null }) {
  const race = raceTimes([hiker]);
  const stage = day === null ? null : hiker.stages[day];
  const { start, end } = stage ?? race;
  const played = stage ? [stage] : hiker.stages;
  // The clock runs evenly, tooltips or not: only then does the hiker look slower where the plan is slower, as on a climb
  const perSecond = played.reduce((t, x) => t + x.end - x.start, 0) / Math.min(LONGEST_S, DAY_S * played.length);
  const early = events.map((e) => (e.lead ? { ...e, at: Math.max(e.morning, Math.min(e.at, e.there - LEAD_S * perSecond)) } : e));
  return { hiker, start, end, skip: race.skip, perSecond, events: early.filter((e) => e.at >= start && e.at <= end).sort((a, b) => a.at - b.at || a.km - b.km) };
}

// Puts the hiker at a moment, with the tooltips of that place. state: { ms, playing, tips: [{ id, age (s) }] }
export function jumpTo(plan, ms, playing) {
  const at = Math.min(plan.end, Math.max(plan.start, ms));
  return { ms: at, playing, tips: plan.events.filter((e) => e.at <= at && at <= e.until).slice(-TIPS_MAX).map(({ id }) => ({ id, age: 0 })) };
}

// dt seconds later, at a speed out of SPEEDS
export function advance(plan, state, dt, speed) {
  const read = Math.max(TIP_MIN_S, TIP_S / Math.sqrt(speed));
  const next = Math.min(plan.end, plan.skip(state.ms + dt * plan.perSecond * speed));
  const byId = new Map(plan.events.map((e) => [e.id, e]));
  const open = state.tips.map((t) => ({ ...t, age: t.age + dt })).filter((t) => byId.has(t.id) && (t.age < read || next <= byId.get(t.id).until));
  const fresh = plan.events.filter((e) => e.at > state.ms && e.at <= next).map(({ id }) => ({ id, age: 0 }));
  return { ms: next, playing: next < plan.end, tips: [...open, ...fresh].slice(-TIPS_MAX) };
}

// How the hiker walks at a place: { kmh, slope (%) }, each null when not known. The speed is the planned one while
// moving, without breaks, over about 100 m so that the number does not flicker. movingAt: see movingProfile
const PACE_KM = 0.05;
export function paceAt({ points, slopes }, movingAt, pos) {
  if (['waiting', 'night', 'done'].includes(pos.state)) return { kmh: null, slope: null };
  let a = pos.index - 1;
  let b = pos.index;
  while (a > 0 && pos.km - points[a].distance < PACE_KM) a -= 1;
  while (b < points.length - 1 && points[b].distance - pos.km < PACE_KM) b += 1;
  const hours = movingAt[b] - movingAt[a];
  return { kmh: hours > 0 ? (points[b].distance - points[a].distance) / hours : null, slope: slopes[pos.index - 1] ?? null };
}

// What the hiker does now: on a climb or descent how much of it is left, otherwise null
export function sectionNow(sections, points, pos) {
  if (['waiting', 'night', 'done'].includes(pos.state)) return null;
  const x = sections.find((s) => pos.km >= s.fromKm && pos.km < s.toKm);
  if (!x) return null;
  const left = Math.max(0, (points[x.toIndex].elevation - pos.elevation) * (x.kind === 'climb' ? 1 : -1));
  return `${x.kind === 'climb' ? 'Climb' : 'Descent'} ${x.id}: still ${metres(left)} ${x.kind === 'climb' ? 'up' : 'down'}, ${(x.toKm - pos.km).toFixed(1)} km`;
}
