import test from 'node:test';
import assert from 'node:assert/strict';
import { partsInBox, rangeInBox, sameRange } from '../src/profileZoom.js';

// One unit of lon or lat counts as 1 km here
const line = (...corners) => {
  let distance = 0;
  return corners.map(([lon, lat], i) => {
    if (i) distance += Math.hypot(lon - corners[i - 1][0], lat - corners[i - 1][1]);
    return { lon, lat, distance, segment: 0 };
  });
};
const box = (west, south, east, north) => ({ west, south, east, north });
const near = (got, want) => { assert.equal(got?.length, want.length); got.forEach((x, i) => assert.ok(Math.abs(x - want[i]) < 1e-9, `${got} is not ${want}`)); };

test('the part in view, cut where the trail crosses the edge', () => {
  const straight = line([0, 0], [10, 0]);
  near(rangeInBox(straight, box(2, -1, 5, 1), 10), [2, 5]); // no trail point lies inside the box
  assert.equal(rangeInBox(straight, box(-1, -1, 11, 1), 10), null); // all of it
  assert.equal(rangeInBox(straight, box(2, 3, 5, 4), 10), undefined); // none of it
});

test('there and back: the chosen day wins, then what was shown before', () => {
  const back = line([0, 0], [10, 0], [0, 0]);
  const view = box(2, -1, 5, 1);
  assert.equal(partsInBox(back, view).length, 2);
  near(rangeInBox(back, view, 20, { day: [10, 20] }), [15, 18]);
  near(rangeInBox(back, view, 20, { day: [0, 10] }), [2, 5]);
  near(rangeInBox(back, view, 20, { range: [14, 19] }), [15, 18]);
});

test('a loop seen near its start shows one end, not the whole loop', () => {
  const loop = line([0, 0], [10, 0], [10, 10], [0, 10], [0, 0]);
  near(rangeInBox(loop, box(-1, -1, 4, 3), 40), [0, 4]);
});

test('a short stretch outside the view is bridged, a gap between segments is not trail', () => {
  const detour = line([0, 0], [4, 0], [4, 1.2], [4.2, 1.2], [4.2, 0], [9, 0]);
  near(rangeInBox(detour, box(1, -1, 8, 1), detour.at(-1).distance), [1, 10.4]);
  const two = [{ lon: 0, lat: 0, distance: 0, segment: 0 }, { lon: 1, lat: 0, distance: 1, segment: 0 }, { lon: 5, lat: 0, distance: 1, segment: 1 }, { lon: 6, lat: 0, distance: 2, segment: 1 }];
  assert.equal(partsInBox(two, box(2, -1, 4, 1)).length, 0);
});

test('the whole trail (null) is never the same as a part of it', () => {
  assert.equal(sameRange(null, null), true);
  assert.equal(sameRange([2, 5], null), false);
  assert.equal(sameRange(null, [2, 5]), false);
  assert.equal(sameRange([2, 5], [2.0004, 5]), true);
  assert.equal(sameRange([2, 5], [2, 5.1]), false);
});
