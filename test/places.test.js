import test from 'node:test';
import assert from 'node:assert/strict';
import { samplePoints, saturdayOf, withoutDoubles } from '../src/places.js';
import { parseResupply, resupplyQuery } from '../src/resupply.js';
import { parseWaterPoints, waterCovers, waterLine, waterPointsQuery } from '../src/water.js';

const node = (id, lat, lon, tags) => ({ type: 'node', id, lat, lon, tags });
const way = (id, lat, lon, tags) => ({ type: 'way', id, center: { lat, lon }, tags });
const worship = { amenity: 'place_of_worship', religion: 'jewish' };
const trail = (lat, lon, km) => Array.from({ length: km * 20 + 1 }, (_, i) => ({ lat, lon: lon + (i / 20) / 93.5, distance: i / 20 }));

test('water places get a kind and a confidence', () => {
  const found = parseWaterPoints([
    node(1, 32.70, 35.00, { amenity: 'drinking_water' }), node(2, 32.71, 35.00, { man_made: 'water_tap' }), node(3, 32.72, 35.00, { man_made: 'water_tap', drinking_water: 'no' }),
    node(4, 32.73, 35.00, { natural: 'spring', name: 'Ein Oren' }), node(5, 32.74, 35.00, worship), way(6, 32.75, 35.00, { landuse: 'cemetery' }),
    node(7, 32.76, 35.00, { amenity: 'cafe', toilets: 'yes' }), node(8, 32.77, 35.00, { amenity: 'toilets', access: 'private' }), node(9, 32.78, 35.00, { amenity: 'bench' }),
  ]);
  assert.deepEqual(Object.fromEntries(found.map((p) => [p.id, [p.type, p.confidence, p.drinkable]])), {
    'node/1': ['Drinking water', 'confirmed', true], 'node/2': ['Water tap', 'confirmed', null], 'node/3': ['Water tap', 'possible', false],
    'node/4': ['Spring', 'possible', null], 'node/5': ['Synagogue', 'likely', null], 'way/6': ['Cemetery', 'possible', null], 'node/7': ['Public toilets', 'likely', null],
  });
});

test('what is known of places in Israel is not claimed in other countries', () => {
  const [p] = parseWaterPoints([node(1, 47.37, 8.53, worship)]);
  assert.equal(p.confidence, 'possible');
  const hours = { shop: 'supermarket', opening_hours: 'Mo-Fr 08:00-20:00' };
  assert.equal(parseResupply([node(1, 47.37, 8.53, hours)])[0].saturday, '');
  assert.equal(parseResupply([node(1, 32.0, 34.9, hours)])[0].saturday, 'closed');
});

test('a building with a mapped tap beside it is left out, a spring or an undrinkable tap is not', () => {
  const ids = (els) => parseWaterPoints(els).map((p) => p.id).sort();
  assert.deepEqual(ids([way(1, 32.7, 35, worship), node(2, 32.7001, 35, { amenity: 'drinking_water' })]), ['node/2']);
  assert.deepEqual(ids([way(1, 32.7, 35, worship), node(2, 32.7001, 35, { man_made: 'water_tap', drinking_water: 'no' })]), ['node/2', 'way/1']);
  assert.deepEqual(ids([node(1, 32.7, 35, { natural: 'spring' }), node(2, 32.7001, 35, { amenity: 'drinking_water' })]), ['node/1', 'node/2']);
  assert.deepEqual(ids([way(1, 32.7, 35, worship), node(2, 32.7010, 35, { amenity: 'drinking_water' })]), ['node/2', 'way/1']);
});

test('doubles are found across the edges of the search grid', () => {
  for (let i = 0; i < 200; i++) {
    const lat = 32 + i * 0.137; const lon = 35 + i * 0.211;
    assert.equal(withoutDoubles([{ lat, lon }, { lat: lat + 0.00018, lon: lon + 0.00018 }], () => true).length, 1);
    assert.equal(withoutDoubles([{ lat, lon }, { lat: lat + 0.0003, lon }], () => true).length, 2);
  }
});

test('a shop mapped twice counts once, neighbours with other names both stay', () => {
  const list = parseResupply([
    node(1, 32, 34.9, { shop: 'supermarket', name: 'A' }), way(2, 32.0001, 34.9, { shop: 'supermarket', name: 'A' }), way(3, 32.0001, 34.9, { shop: 'supermarket' }),
    node(4, 32.0001, 34.9, { shop: 'bakery', name: 'B' }), node(5, 32.01, 34.9, { amenity: 'fuel', shop: 'no' }),
  ]);
  assert.deepEqual(list.map((p) => [p.id, p.kind]).sort(), [['node/1', 'Supermarket'], ['node/4', 'Bakery'], ['node/5', 'Fuel station, no shop']]);
});

test('Saturday from opening hours', () => {
  for (const [hours, want] of [
    ['24/7', 'open'], ['24/6', 'closed'], ['Mo-Su 08:00-22:00', 'open'], ['Su-Th 07:00-22:00; Fr 07:00-14:00', 'closed'], ['Mo-Su 07:00-22:00; Sa off', 'closed'],
    ['Su-Th 07:00-22:00; Fr 07:00-14:00; Sa 20:30-23:00', 'open from 20:30'], ['Fr-Su 09:00-12:00', 'open'], ['Mo-Fr, Su 07:30-16:00', 'closed'], ['08:00-20:00', ''], ['', ''], ['Sa "please inquire"', ''],
  ]) assert.equal(saturdayOf(hours), want, hours);
});

test('the searches follow the trail, and a new one is needed only when the route moves away', () => {
  const t = trail(32.7, 35, 20);
  assert.ok(samplePoints(t).length > 70);
  const line = waterLine(t);
  assert.ok(line.length >= 20 && line.length < 25);
  assert.match(waterPointsQuery(t), /"natural"="spring"\]\(around:3000,32\.70000,35\.00000,/);
  assert.match(resupplyQuery(t), /grocery/);
  assert.ok(waterCovers(line, trail(32.704, 35, 20)));
  assert.ok(!waterCovers(line, trail(32.72, 35, 20)));
  assert.ok(!waterCovers(null, t));
});

test('the next server is asked when one fails or is slow, and the first good answer counts', async (t) => {
  const { askOverpass } = await import('../src/overpass.js');
  const real = globalThis.fetch;
  t.after(() => { globalThis.fetch = real; });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const asked = [];
  const ok = (n) => new Response(JSON.stringify({ elements: [n] }));
  const answers = { a: () => new Promise(() => {}), b: () => ok(2), c: () => new Response('busy', { status: 504 }), d: () => new Response(JSON.stringify({ elements: [1], remark: 'runtime error: timed out' })) };
  globalThis.fetch = async (url) => { asked.push(url); return answers[url](); };
  const slow = askOverpass('q', (x) => x, 'Test', undefined, ['a', 'b', 'c']);
  assert.deepEqual(asked, ['a']);
  t.mock.timers.tick(10000);
  assert.deepEqual(await slow, [2]);
  assert.deepEqual(asked, ['a', 'b']);
  assert.deepEqual(await askOverpass('q', (x) => x, 'Test', undefined, ['c', 'd', 'b']), [2]); // a cut short answer is no answer
  await assert.rejects(askOverpass('q', (x) => x, 'Test', undefined, ['c', 'd']), /Test service error: .*504.*timed out/);
  await assert.rejects(askOverpass('q', (x) => x, 'Test', AbortSignal.abort(), ['b']), { name: 'AbortError' });
});
