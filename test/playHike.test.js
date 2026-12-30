import test from 'node:test';
import assert from 'node:assert/strict';
import { plannedHiker, hikerAt } from '../src/compare.js';
import { movingProfile } from '../src/pack.js';
import { advance, jumpTo, msAtKm, paceAt, playEvents, playPlan, sectionNow } from '../src/playHike.js';

// 20 km in 10 hours: up to km 5, down to km 10, then level. Two days of 10 km, each from 8:00 to 13:00
const points = Array.from({ length: 201 }, (_, i) => ({ distance: i / 10, elevation: i <= 50 ? i * 10 : i <= 100 ? 1000 - i * 10 : 0, lat: 32 + i / 1000, lon: 35, segment: 0 }));
const slopes = points.map((_, i) => (i < 50 ? 10 : i < 100 ? -10 : 0));
const at = (day, h, min = 0) => new Date(2027, 0, day, h, min);
const legs = [1, 2].map((day) => ({ day, start: at(day, 8), hours: 5, fromIndex: (day - 1) * 100, toIndex: day * 100, fromKm: (day - 1) * 10, toKm: day * 10, distance: 10, ascent: 500, descent: 500 }));
const hiker = plannedHiker({ analysis: { points, slopes }, dayPlan: { legs }, t: points.map((p) => p.distance / 2) });
const sections = [
  { id: 'C1', kind: 'climb', fromIndex: 10, toIndex: 50, fromKm: 1, toKm: 5, lengthKm: 4, heightM: 400, avgSlope: 10 },
  { id: 'D1', kind: 'descent', fromIndex: 50, toIndex: 100, fromKm: 5, toKm: 10, lengthKm: 5, heightM: -500, avgSlope: -10 },
];
const water = [{ id: 'a', atKm: 12, type: 'Spring', name: '' }, { id: 'b', atKm: 12.1, type: 'Tap', name: 'Well' }, { id: 'c', atKm: 10.05, type: 'Tap', name: '', offTrailM: 84, note: 'Water likely' }];
const events = playEvents({ hiker, legs, sections, water, daylight: [{ sunset: at(1, 12) }, {}], clock: (ms) => new Date(ms).toTimeString().slice(0, 5) });
const event = (id) => events.find((e) => e.id === id);

test('the time at a km, also on the second day', () => {
  assert.equal(msAtKm(hiker, 0), at(1, 8).getTime());
  assert.equal(msAtKm(hiker, 4), at(1, 10).getTime());
  assert.equal(msAtKm(hiker, 10), at(1, 13).getTime());
  assert.equal(msAtKm(hiker, 14), at(2, 10).getTime());
  for (const km of [0.33, 7.77, 15.2]) assert.ok(Math.abs(hikerAt(hiker, msAtKm(hiker, km)).km - km) < 1e-6);
});

test('what the tooltips tell', () => {
  assert.equal(event('C1-start').title, 'Climb C1');
  assert.equal(event('C1-start').text, '400 m up in 4.0 km, 10 % on average');
  assert.ok(Math.abs(hikerAt(hiker, event('C1-start').at).km - 0.8) < 1e-6);
  assert.match(event('C1-end').text, /highest point of the route, 500 m/);
  assert.equal(event('highest'), undefined);
  assert.equal(event('water-a').title, '2 water points');
  assert.equal(event('water-a').text, 'Spring, Well');
  assert.equal(event('water-b'), undefined);
  assert.equal(event('water-c').text, 'Water likely · 80 m off the trail');
  assert.equal(event('sunset-1').title, 'Sunset, 12:00');
  assert.equal(event('sunset-1').text, 'Still 2.0 km to go today');
  assert.equal(event('end-1').title, 'End of day 1, 13:00');
  assert.equal(event('end-2').title, 'Finish, 13:00');
});

test('a point just after the overnight stop is told in the morning', () => {
  assert.equal(event('water-c').at, at(2, 8).getTime());
});

const playThrough = (plan, speed) => {
  let state = jumpTo(plan, plan.start, true);
  const seen = new Map();
  let seconds = 0;
  while (state.playing && seconds < 1000) {
    state.tips.forEach((t) => seen.set(t.id, (seen.get(t.id) ?? 0) + 0.04));
    state = advance(plan, state, 0.04, speed);
    seconds += 0.04;
  }
  state.tips.forEach((t) => seen.set(t.id, seen.get(t.id) ?? 0));
  return { state, seen, seconds };
};

test('playing shows every tooltip long enough, skips the night and stops at the end', () => {
  const plan = playPlan({ hiker, events });
  for (const speed of [0.25, 1, 8]) {
    const { state, seen, seconds } = playThrough(plan, speed);
    assert.equal(state.ms, plan.end);
    assert.deepEqual([...seen.keys()].sort(), events.map((e) => e.id).sort());
    for (const [id, s] of seen) if (id !== 'end-2') assert.ok(s >= 0.99, `${id} ${s} s at speed ${speed}`);
    assert.ok(seconds < 121 / speed); // two days of a minute each
  }
  assert.ok(playThrough(plan, 8).seconds < playThrough(plan, 1).seconds / 2);
});

test('a chosen day is played alone', () => {
  const plan = playPlan({ hiker, events, day: 1 });
  assert.equal(plan.start, at(2, 8).getTime());
  assert.deepEqual(plan.events.map((e) => e.id).sort(), ['day-2', 'end-2', 'water-a', 'water-c']);
  assert.equal(playThrough(plan, 1).state.ms, at(2, 13).getTime());
});

test('jumping shows what is at that place, and keeps inside what is played', () => {
  const plan = playPlan({ hiker, events });
  assert.deepEqual(jumpTo(plan, msAtKm(hiker, 11.9), false).tips.map((t) => t.id), ['water-a']);
  assert.deepEqual(jumpTo(plan, msAtKm(hiker, 15), true), { ms: at(2, 10, 30).getTime(), playing: true, tips: [] });
  assert.equal(jumpTo(plan, 0, false).ms, plan.start);
});

test('what is left of a climb', () => {
  assert.equal(sectionNow(sections, points, hikerAt(hiker, msAtKm(hiker, 3))), 'Climb C1: still 200 m up, 2.0 km');
  assert.equal(sectionNow(sections, points, hikerAt(hiker, msAtKm(hiker, 15))), null);
});

test('the clock runs evenly, so tooltips never change the pace', () => {
  const plan = playPlan({ hiker, events });
  let state = jumpTo(plan, plan.start, true);
  while (state.ms < at(1, 12, 50).getTime()) {
    const next = advance(plan, state, 0.04, 2);
    assert.ok(Math.abs(next.ms - state.ms - 0.08 * plan.perSecond) < 1e-3);
    state = next;
  }
});

test('the hiker is slower on a footpath than on a dirt road, as planned', () => {
  const ways = [[0, 5000], [1, 10000], [2, 20000]];
  const flat = points.map((p) => ({ ...p, elevation: 100 }));
  const profile = movingProfile(flat, flat.map(() => 0), 4, 0, 75, null, ways, [80, 100, 125]);
  const t = profile.movingAt;
  const total = t[t.length - 1];
  const day = { ...legs[0], hours: total, fromIndex: 0, toIndex: 200, fromKm: 0, toKm: 20, distance: 20 };
  const walker = plannedHiker({ analysis: { points: flat, slopes: flat.map(() => 0) }, dayPlan: { legs: [day] }, t });
  const speed = (a, b) => (b - a) / ((msAtKm(walker, b) - msAtKm(walker, a)) / 3600000);
  assert.ok(Math.abs(speed(2, 3) - 3.2) < 0.01);
  assert.ok(Math.abs(speed(7, 8) - 4) < 0.01);
  assert.ok(Math.abs(speed(14, 15) - 5) < 0.01);
});

test('speed and slope in the bubble: the moving speed, without breaks', () => {
  const movingAt = points.map((p) => (p.distance <= 5 ? p.distance / 3 : 5 / 3 + (p.distance - 5) / 4));
  const up = paceAt(hiker, movingAt, hikerAt(hiker, msAtKm(hiker, 3)));
  assert.ok(Math.abs(up.kmh - 3) < 1e-6);
  assert.equal(up.slope, 10);
  const down = paceAt(hiker, movingAt, hikerAt(hiker, msAtKm(hiker, 7)));
  assert.ok(Math.abs(down.kmh - 4) < 1e-6);
  assert.equal(down.slope, -10);
  assert.deepEqual(paceAt(hiker, movingAt, hikerAt(hiker, at(2, 14).getTime())), { kmh: null, slope: null });
});

test('the speed in the bubble follows the path type, at the same slope', () => {
  const uphill = points.map(() => 10);
  const analysis = { points, slopes: uphill };
  const { movingAt } = movingProfile(points, uphill, 4, 0, 75, null, [[0, 5000], [1, 10000], [2, 20000]], [80, 100, 125]);
  const walker = plannedHiker({ analysis, dayPlan: { legs }, t: points.map((p) => p.distance / 2) });
  const [foot, dirt, paved] = [3, 7, 15].map((km) => paceAt(walker, movingAt, hikerAt(walker, msAtKm(walker, km))));
  assert.deepEqual([foot.slope, dirt.slope, paved.slope], [10, 10, 10]);
  assert.ok(Math.abs(foot.kmh / dirt.kmh - 0.8) < 1e-6);
  assert.ok(Math.abs(paved.kmh / dirt.kmh - 1.25) < 1e-6);
});
