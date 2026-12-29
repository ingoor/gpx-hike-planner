import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_POINTS, coursesOf, readKey, sendCourse, stopName } from '../src/garmin.js';

const points = Array.from({ length: 25000 }, (_, i) => ({ lat: 32 + i / 1e5, lon: 35, elevation: i === 1 ? undefined : 100.04, distance: i / 1000 }));
const days = [{ day: 1, fromIndex: 0, toIndex: 10 }, { day: 2, fromIndex: 10, toIndex: 24999 }];
const KEY = 'k'.repeat(43);

test('the whole trail, thinned, with its first and last point', () => {
  const [course, ...more] = coursesOf({ id: 'x', name: ' Trail ', points, days, perDay: false });
  assert.equal(more.length, 0);
  assert.equal(course.name, 'Trail');
  assert.ok(course.points.length <= MAX_POINTS);
  assert.deepEqual([course.points[0], course.points.at(-1)], [[32, 35, 100], [32.24999, 35, 100]]);
});
test('one course for each day: they meet, and each has its own id', () => {
  const [a, b] = coursesOf({ id: 'x', name: 'T'.repeat(200), points, days, perDay: true });
  assert.deepEqual(a.points.at(-1), b.points[0]);
  assert.equal(a.points[1][2], null);
  assert.notEqual(a.id, b.id);
  assert.ok(b.name.startsWith('Day 2 T') && b.name.length <= 128);
});
test('the key of a link, and what is no key', () => {
  assert.equal(readKey(`#garmin=${KEY}`), KEY);
  assert.equal(readKey('#garmin=short'), null);
});
test('errors of the service and of the connection', async () => {
  const kind = (send) => sendCourse(KEY, {}, send).then(() => null, (e) => e.kind);
  assert.equal(await kind(async () => Response.json({ course: { id: 1 } })), null);
  assert.equal(await kind(async () => Response.json({ error: 'signin' }, { status: 409 })), 'signin');
  assert.equal(await kind(async () => new Response('<html>', { status: 502 })), 'unreachable');
  assert.equal(await kind(async () => { throw new TypeError(); }), 'unreachable');
});
test('names of points fit on a watch and mark what is not certain', () => {
  assert.equal(stopName({ type: 'Water tap', confidence: 'confirmed', offTrailM: 20 }), 'Tap');
  assert.equal(stopName({ type: 'Spring', confidence: 'possible', offTrailM: 1240 }), 'Spring? 1.2km');
  assert.equal(stopName({ type: 'Spring', drinkable: null, offTrailM: 996 }), 'Spring? 1.0km');
  assert.ok(stopName({ type: 'Convenience storehouse', confidence: 'possible', offTrailM: 640 }).length <= 15);
});
test('each day gets its own points, without water that is not for drinking', () => {
  const water = [{ type: 'Water tap', drinkable: true, confidence: 'confirmed', offTrailM: 0, atKm: 0.005, lat: 32, lon: 35 },
    { type: 'Spring', drinkable: false, confidence: 'possible', offTrailM: 0, atKm: 0.006, lat: 32, lon: 35 }];
  const resupply = [{ type: 'Bakery', confidence: 'likely', offTrailM: 100, atKm: 24.999, lat: 32, lon: 35 }];
  const [a, b] = coursesOf({ id: 'x', name: 'T', points, days, perDay: true, water, resupply });
  assert.deepEqual(a.stops, [{ name: 'Tap', type: 'WATER', lat: 32, lon: 35, at: 0.5 }]);
  assert.deepEqual(b.stops.map((s) => [s.name, s.type, s.at]), [['Bakery 100m', 'FOOD', 1]]);
});
test('too many points: the surest and nearest stay', () => {
  const water = Array.from({ length: 300 }, (_, i) => ({ type: 'Water tap', confidence: i < 150 ? 'possible' : 'confirmed', offTrailM: i, atKm: 1, lat: 32, lon: 35 }));
  const [{ stops }] = coursesOf({ id: 'x', name: 'T', points, days, perDay: false, water });
  assert.equal(stops.length, 190);
  assert.equal(stops.filter((s) => s.name.includes('?')).length, 40);
});
