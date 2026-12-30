import test from 'node:test';
import assert from 'node:assert/strict';
import { biggestSection, findKeySections, namedSections } from '../src/climbs.js';
import { computeSegmentSlopes } from '../src/trail.js';

// A trail with a point every 20 m, from pieces of [length in m, slope in %]
function trail(...pieces) {
  const points = [{ distance: 0, elevation: 500 }];
  pieces.forEach(([m, pct]) => {
    for (let k = 0; k < m / 20; k++) {
      const p = points[points.length - 1];
      points.push({ distance: p.distance + 0.02, elevation: p.elevation + 0.2 * pct });
    }
  });
  return points;
}
const find = (points, days) => findKeySections(points, computeSegmentSlopes(points), days);
const near = (a, b, by) => assert.ok(Math.abs(a - b) <= by, `${a} is not within ${by} of ${b}`);

test('a long climb below 10 % is marked, and so is a long descent', () => {
  const { climbs, descents } = find(trail([1000, 0], [6000, 8], [1000, 0], [3000, -8]));
  assert.equal(climbs.length, 1);
  near(climbs[0].heightM, 480, 5);
  near(climbs[0].fromKm, 1, 0.1);
  assert.equal(descents.length, 1);
  near(descents[0].heightM, -240, 5);
});

test('gentle or low climbs are not marked', () => {
  assert.equal(find(trail([500, 0], [10000, 6], [500, 0])).climbs.length, 0, '6 % over 600 m');
  assert.equal(find(trail([500, 0], [1500, 9], [500, 0])).climbs.length, 0, '135 m at 9 %');
  assert.equal(find(trail([500, 0], [150, 12], [500, 0])).climbs.length, 0, '18 m at 12 %');
});

test('a climb that is 7 % on average counts whole, whichever part is easier', () => {
  for (const parts of [[[2200, 7]], [[1100, 6], [1100, 9]], [[1100, 9], [1100, 6]]]) {
    const { climbs } = find(trail([1000, 0], ...parts, [1000, 0]));
    assert.equal(climbs.length, 1);
    near(climbs[0].lengthKm, 2.2, 0.05);
  }
  // A long gentle start does not hide the climb after it
  const { climbs } = find(trail([5000, 5], [3000, 8], [1000, 0]));
  assert.equal(climbs.length, 1);
  assert.ok(climbs[0].heightM >= 239);
  assert.ok(climbs[0].avgSlope >= 7 - 1e-6);
});

test('a short steep climb still counts', () => {
  const { climbs } = find(trail([500, 0], [400, 15], [500, 0]));
  assert.equal(climbs.length, 1);
  near(climbs[0].heightM, 60, 5);
});

test('steep parts of a long climb belong to it', () => {
  const { climbs } = find(trail([500, 0], [1000, 7], [400, 18], [1000, 7], [500, 0]));
  assert.equal(climbs.length, 1);
  near(climbs[0].heightM, 212, 6);
  near(climbs[0].maxSlope, 18, 0.5);
});

test('200 m of level ground does not end a long climb, 500 m does', () => {
  assert.equal(find(trail([2200, 8], [200, 0], [2200, 8])).climbs.length, 1);
  assert.equal(find(trail([2200, 8], [500, 0], [2200, 8])).climbs.length, 2);
});

test('three per day, numbered along the trail', () => {
  const day = [300, 200, 600, 400, 500].flatMap((m) => [[m, 15], [400, 0]]);
  const points = trail(...day, ...day);
  const half = (points.length - 1) / 2;
  const { climbs } = find(points, [{ day: 1, fromIndex: 0, toIndex: half }, { day: 2, fromIndex: half, toIndex: 2 * half }]);
  assert.deepEqual(climbs.map((x) => `${x.day} ${x.id}`), ['1 C1', '1 C2', '1 C3', '2 C4', '2 C5', '2 C6']);
  assert.deepEqual(climbs.slice(0, 3).map((x) => Math.round(x.heightM / 15)), [6, 4, 5]);
  near(biggestSection(climbs).heightM, 90, 3);
  assert.equal(find(points).climbs.length, 3, 'one day');
});

test('a climb over the overnight stop is split there', () => {
  const { climbs } = find(trail([4000, 8]), [{ day: 1, fromIndex: 0, toIndex: 100 }, { day: 2, fromIndex: 100, toIndex: 200 }]);
  assert.deepEqual(climbs.map((x) => [x.day, x.fromIndex, x.toIndex]), [[1, 0, 100], [2, 100, 200]]);
  // A part that is too small for a long climb is not marked
  assert.deepEqual(find(trail([4000, 8]), [{ day: 1, fromIndex: 0, toIndex: 50 }, { day: 2, fromIndex: 50, toIndex: 200 }]).climbs.map((x) => x.day), [2]);
});

test('a gap in the trail ends a climb', () => {
  const points = trail([4000, 8]);
  const slopes = computeSegmentSlopes(points);
  slopes[100] = null;
  assert.equal(findKeySections(points, slopes).climbs.length, 2);
  assert.deepEqual(findKeySections([], []), { climbs: [], descents: [] });
  assert.equal(biggestSection([]), null);
});

test('names in the graph do not cover each other, the bigger section keeps its name', () => {
  const at = (id, heightM, km) => ({ id, heightM, from: km, to: km + 1 });
  const named = namedSections([at('C1', 100, 0), at('D1', -300, 1), at('C2', 50, 10)], 3);
  assert.deepEqual([...named].sort(), ['C2', 'D1']);
});
