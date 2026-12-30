import test from 'node:test';
import assert from 'node:assert/strict';
import { keepOnly, keepRoutes, noOf, picksLeft, searchKey } from '../src/foundRoutes.js';

const r = (name) => ({ name, track: [name] });
const [A, B, C] = ['A', 'B', 'C'].map(r);
const state = (more) => ({ result: { routes: [A, B, C], before: null }, chosen: 0, ticks: [], names: {}, ...more });

test('the routes left keep their numbers, also when one more goes', () => {
  const one = keepRoutes(state(), [1, 2]);
  assert.deepEqual(one.result.routes, [B, C]);
  assert.deepEqual([0, 1].map((i) => noOf(one.result, i)), [1, 2]);
  const two = keepRoutes(one, [1]);
  assert.equal(noOf(two.result, 0), 2);
  assert.deepEqual(two.result.gone, [['A'], ['B']]);
  assert.equal(noOf(state().result, 1), 1);
});

test('the chosen route stays chosen; when it goes, the next one or the last is', () => {
  assert.equal(keepRoutes(state({ chosen: 2 }), [1, 2]).chosen, 1);
  assert.equal(keepRoutes(state({ chosen: 1 }), [0, 2]).chosen, 1);
  assert.equal(keepRoutes(state({ chosen: 2 }), [0, 1]).chosen, 1);
});

test('ticks and typed names stay with their routes', () => {
  const left = keepRoutes(state({ ticks: [0, 2], names: { 0: 'x', 2: 'z' } }), [1, 2]);
  assert.deepEqual(left.ticks, [1]);
  assert.deepEqual(left.names, { 1: 'z' });
});

test('continuing with one drops earlier searches, but not the trail of the file', () => {
  const loaded = { loaded: true, routes: [r('file')], before: null };
  const before = { routes: [r('old')], gone: [['older']], before: loaded };
  const left = keepOnly(state({ result: { routes: [A, B], before } }), 1);
  assert.deepEqual(left.result.routes, [B]);
  assert.equal(left.result.before, loaded);
  assert.deepEqual(left.result.gone, [['A'], ['old'], ['older']]);
  assert.equal(left.chosen, 0);
});

test('Compare goes on with the routes left', () => {
  const gone = (...list) => (i) => list.includes(i);
  assert.deepEqual(picksLeft({ a: 0, b: 1, c: 2 }, 3, gone()), { a: 0, b: 1, c: 2 });
  assert.deepEqual(picksLeft({ a: 0, b: 1, c: 2 }, 3, gone(0)), { a: 1, b: 2, c: null });
  assert.deepEqual(picksLeft({ a: 0, b: 1, c: null }, 3, gone(1)), { a: 0, b: 2, c: null });
  assert.equal(picksLeft({ a: 0, b: 1, c: null }, 2, gone(1)), null);
  // Against another file one route is enough
  assert.deepEqual(picksLeft({ a: 0, b: null, c: null }, 2, gone(0)), { a: 1, b: null, c: null });
  assert.deepEqual(picksLeft({ a: 0, b: null, c: 2 }, 3, gone(0)), { a: 2, b: null, c: null });
});

test('whether routes are from other settings', () => {
  const req = { type: 'direct', start: [1, 2], finish: [3, 4], waypoints: [], limit: { km: 20 }, startWithin: 0, maxKm: 20, inOrder: false, roads: 500, kinds: [], footpaths: false, difficulty: 'any', pace: { movingSpeed: 4, packSlowdown: null } };
  const same = (more) => searchKey(req) === searchKey({ ...req, ...more });
  assert.ok(same({ pace: { movingSpeed: 5 } })); // another speed gives other times, not other routes
  assert.ok(!same({ roads: 0 }) && !same({ limit: { km: 30 } }) && !same({ waypoints: [[1, 1]] }));
  const { inOrder, footpaths, startWithin, ...old } = req; // a plan saved by an older version
  assert.deepEqual([inOrder, footpaths, startWithin], [false, false, 0]);
  assert.equal(searchKey(old), searchKey(req));
  const timed = { ...req, limit: { hours: 5 } };
  assert.notEqual(searchKey(timed), searchKey({ ...timed, pace: { movingSpeed: 5 } }));
  assert.equal(searchKey(timed), searchKey({ ...timed, pace: { movingSpeed: 4 } }));
});
