import test from 'node:test';
import assert from 'node:assert/strict';
import { indexWays, kindOfWay, matchKinds, UNKNOWN, waysOf } from '../src/surface.js';

const DEG = 1 / 111195;
const at = (x, y) => [33 + y * DEG, 35 + (x * DEG) / Math.cos((33 * Math.PI) / 180)];
const line = (...xy) => xy.map(([x, y]) => at(x, y));
const trail = (list) => list.map(([x, y]) => { const [lat, lon] = at(x, y); return { lat, lon }; });

test('kinds of ways', () => {
  assert.equal(kindOfWay({ highway: 'path' }), 0);
  assert.equal(kindOfWay({ highway: 'path', surface: 'asphalt' }), 2);
  assert.equal(kindOfWay({ highway: 'track' }), 1);
  assert.equal(kindOfWay({ highway: 'track', tracktype: 'grade1' }), 2);
  assert.equal(kindOfWay({ highway: 'track', tracktype: 'grade1', surface: 'gravel' }), 1);
  assert.equal(kindOfWay({ highway: 'unclassified', surface: 'unpaved' }), 1);
  assert.equal(kindOfWay({ highway: 'residential' }), 2);
  assert.equal(kindOfWay({ highway: 'footway' }), 2);
  assert.equal(kindOfWay({ highway: 'footway' }, true), 0);
  assert.equal(kindOfWay({ highway: 'motorway' }), UNKNOWN);
});

test('a shaky track goes over from dirt road to footpath, and a crossing road does not count', () => {
  const index = indexWays([
    { tags: { highway: 'track' }, line: line([0, 0], [500, 0]) },
    { tags: { highway: 'path' }, line: line([500, 0], [500, 500]) },
    { tags: { highway: 'residential' }, line: line([250, -200], [250, 200]) },
  ], 33);
  const xy = [];
  for (let m = 0; m <= 1000; m += 10) { const s = 5 * Math.sin(m); xy.push(m <= 500 ? [m, s] : [500 + s, m - 500]); }
  const { kinds } = matchKinds(trail(xy), index);
  const wrong = [...kinds].filter((k, i) => k !== (i < 50 ? 1 : 0)).length;
  assert.ok(wrong <= 3, `${wrong} wrong`);
});

test('beside two ways at once the kind is not clear, far from all it is unknown', () => {
  const index = indexWays([
    { tags: { highway: 'track' }, line: line([0, 0], [500, 0]) },
    { tags: { highway: 'path' }, line: line([0, 8], [500, 8]) },
  ], 33);
  const along = (y) => trail(Array.from({ length: 26 }, (_, i) => [i * 20, y]));
  assert.ok(matchKinds(along(4), index).clear.every((c) => c === 0));
  assert.ok(matchKinds(along(100), index).kinds.every((k) => k === UNKNOWN));
  assert.ok(matchKinds(along(-12), index).kinds.every((k) => k === 1));
});

test('ways from an Overpass answer', () => {
  const ways = waysOf([
    { type: 'node', id: 1, lat: 33, lon: 35 }, { type: 'node', id: 2, lat: 33.001, lon: 35 },
    { type: 'way', id: 9, nodes: [1, 2], tags: { highway: 'footway' } },
    { type: 'relation', id: 3, tags: { route: 'hiking' }, members: [{ type: 'way', ref: 9 }] },
  ]);
  assert.deepEqual(ways, [{ tags: { highway: 'footway' }, line: [[33, 35], [33.001, 35]], marked: true }]);
});
