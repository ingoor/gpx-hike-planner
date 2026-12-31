// Labels of the map and the graph never lie on each other and stay in view.
import assert from 'node:assert/strict';
import test from 'node:test';
import { placeGraphLabels, placeMapLabels } from '../src/labels.js';

const size = { x: 360, y: 440 };
const label = { x: 180, y: 230, w: 240, h: 90, gap: 14, rank: 2 };

test('of two map labels at one point the one with the higher rank stays', () => {
  const [route, picked] = placeMapLabels([{ ...label, w: 100, h: 30, rank: 1 }, label], size);
  assert.equal(route.shown, false);
  assert.deepEqual(picked, { below: false, shift: 0, shown: true, away: 0 });
});

test('map labels apart from each other are both shown', () => {
  assert.ok(placeMapLabels([{ ...label, y: 400, h: 30, rank: 1 }, label], size).every((p) => p.shown));
});

test('a map label at the side moves into view, one at the top goes under its point', () => {
  assert.equal(placeMapLabels([{ ...label, x: 20 }], size)[0].shift, 104);
  assert.equal(placeMapLabels([{ ...label, x: 340 }], size)[0].shift, -104);
  assert.equal(placeMapLabels([{ ...label, y: 80 }], size)[0].below, true);
  assert.equal(placeMapLabels([{ ...label, y: 130 }], size, 48)[0].below, true);
  assert.equal(placeMapLabels([{ ...label, x: -50 }], size)[0].shift, 0, 'its point is out of view');
});

const plot = { x: 50, y: 6, width: 280, height: 90 };

test('graph labels: the second goes to the other row, a name under them is left out', () => {
  const places = placeGraphLabels([{ x: 150, w: 130, y: 50 }, { x: 150, w: 110, y: 50 }, { x: 155, w: 20, row: 'top' }, { x: 300, w: 20, row: 'top' }], plot, 18);
  assert.deepEqual(places, [{ x: 85, y: 7 }, { x: 95, y: 77 }, null, { x: 290, y: 7 }]);
});

test('a graph label stays off its point and inside the graph', () => {
  assert.deepEqual(placeGraphLabels([{ x: 55, w: 130, y: 12 }], plot, 18), [{ x: 50, y: 77 }]);
  assert.deepEqual(placeGraphLabels([{ x: 325, w: 130, y: 90 }], plot, 18), [{ x: 200, y: 7 }]);
});

test('the two labels of the played hiker: the numbers stay closest, the other one goes below, or further out at an edge', () => {
  const size = { x: 390, y: 500 };
  const both = (y) => placeMapLabels([
    { x: 200, y, w: 160, h: 50, gap: 20, rank: 5, stack: 'play' },
    { x: 200, y, w: 200, h: 80, gap: 20, rank: 4, stack: 'play', under: true },
  ], size, 48).map(({ below, away, shown }) => ({ below, away, shown }));
  assert.deepEqual(both(250), [{ below: false, away: 0, shown: true }, { below: true, away: 0, shown: true }]);
  assert.deepEqual(both(60), [{ below: true, away: 0, shown: true }, { below: true, away: 52, shown: true }]);
  assert.deepEqual(both(470), [{ below: false, away: 0, shown: true }, { below: false, away: 52, shown: true }]);
});
