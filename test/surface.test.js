import test from 'node:test';
import assert from 'node:assert/strict';
import { cutParts, indexWays, joinParts, kindOfWay, kmByKind, matchKinds, partsOfKinds, SAME_SPEED, slowerBy, sliceParts, turnParts, UNKNOWN, waysOf } from '../src/surface.js';
import { movingProfile } from '../src/pack.js';
import { analyzePointGroups, reverseAnalysis, trimAnalysis } from '../src/trail.js';
import { mixRoutes } from '../src/mixRoute.js';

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

const PARTS = [[0, 1000], [1, 3000], [-1, 3500], [2, 4000]];

test('parts of a trail: turned, cut, joined, added up', () => {
  assert.deepEqual(turnParts(PARTS), [[2, 500], [-1, 1000], [1, 3000], [0, 4000]]);
  assert.deepEqual(turnParts(turnParts(PARTS)), PARTS);
  assert.deepEqual(cutParts(PARTS, 2000), [[1, 1000], [-1, 1500], [2, 2000]]);
  assert.deepEqual(sliceParts(PARTS, 500, 1500), [[0, 500], [1, 1000]]);
  assert.deepEqual(joinParts([[0, 10], [0, 20], [1, 20], [1, 30]]), [[0, 20], [1, 30]]);
  assert.deepEqual(kmByKind(PARTS), [1, 2, 0.5, 0.5]);
  assert.deepEqual(partsOfKinds([{ distance: 0 }, { distance: 0.5 }, { distance: 1 }, { distance: 2 }], [0, 0, 1]), [[0, 1000], [1, 2000]]);
});

test('the time follows the kinds of way, whatever the points and the direction', () => {
  const speeds = [80, 100, 125];
  const time = (points, ways, by = speeds) => movingProfile(points, points.map(() => 0), 4, 0, 80, null, ways, by);
  // 1 km at 3.2, 2 and 0.5 km at 4, 0.5 km at 5 km/h
  const right = 1 / 3.2 + 2.5 / 4 + 0.5 / 5;
  const points = (n) => Array.from({ length: n + 1 }, (_, i) => ({ distance: (4 * i) / n }));
  for (const n of [1, 3, 7, 400]) assert.ok(Math.abs(time(points(n), PARTS).hours - right) < 1e-9, `${n} pieces`);
  assert.ok(Math.abs(time(points(9), turnParts(PARTS)).hours - right) < 1e-9);
  assert.ok(Math.abs(time(points(9), PARTS).wayFactor - right) < 1e-9);
  assert.equal(time(points(9), PARTS, SAME_SPEED).hours, 1);
  assert.equal(time(points(9), null).hours, 1);
  // The same trail measured 1 % shorter
  const short = points(50).map((p) => ({ distance: p.distance * 0.99 }));
  assert.ok(Math.abs(time(short, PARTS).hours - right * 0.99) < 1e-9);
  assert.equal(slowerBy([], speeds, 4)(0, 1), 1);
});

test('a turned, a shortened and a mixed trail keep their kinds of way', () => {
  const go = (y) => Array.from({ length: 41 }, (_, i) => { const [lat, lon] = at(i * 100, i > 10 && i < 30 ? y : 0); return { lat, lon, elevation: 0, time: null }; });
  const a = Object.assign(analyzePointGroups([go(0)]), { ways: PARTS });
  assert.deepEqual(reverseAnalysis(a).ways, turnParts(PARTS));
  const later = trimAnalysis(a, 1.95);
  assert.equal(later.ways[0][0], 1);
  assert.ok(Math.abs(later.ways[later.ways.length - 1][1] - later.stats.totalDistance * 1000) < 20);
  const b = Object.assign(analyzePointGroups([go(800)]), { ways: [[2, 100000]] });
  const branch = { kind: 'middle', a: [1, 3], b: [1, b.stats.totalDistance - 1] };
  const mix = mixRoutes(a.points, b.points, [branch], ['b'], { a: a.ways, b: b.ways });
  assert.deepEqual(mix.ways.map(([k]) => k), [0, 2, -1, 2]);
  assert.equal(mixRoutes(a.points, b.points, [branch], ['b']).ways, undefined);
});
