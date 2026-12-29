import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_POINTS, coursesOf, readKey, sendCourse } from '../src/garmin.js';

const points = Array.from({ length: 25000 }, (_, i) => ({ lat: 32 + i / 1e5, lon: 35, elevation: i === 1 ? undefined : 100.04 }));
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
