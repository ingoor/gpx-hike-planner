// A new hike starts on an empty map: the choices of last time are kept, its points are not.
import assert from 'node:assert/strict';
import test from 'node:test';
import { newHikeForm } from '../src/planner.js';

const stored = (value) => { globalThis.localStorage = { getItem: () => value }; };

test('the points of last time are taken off the form', () => {
  const points = { start: [33, 35.2], finish: null, waypoints: [[33.01, 35.21], [33.02, 35.22]] };
  stored(JSON.stringify({ type: 'loop', km: '15', roads: 500, view: { center: [33, 35.2], zoom: 14 }, ...points }));
  assert.deepEqual(newHikeForm(), { form: { type: 'loop', km: '15', roads: 500, view: { center: [33, 35.2], zoom: 14 } }, points });
});

test('without points or anything stored there is nothing to bring back', () => {
  stored(JSON.stringify({ type: 'back', start: null, finish: null, waypoints: [] }));
  assert.deepEqual(newHikeForm(), { form: { type: 'back' }, points: null });
  stored(null);
  assert.deepEqual(newHikeForm(), { form: {}, points: null });
});
