import test from 'node:test';
import assert from 'node:assert/strict';
import { buildPdf } from '../src/pdfFile.js';
import { fitView, scaleBar, tilesOfView, worldPx } from '../src/mapImage.js';
import { firstPageRows, letterPlaces, verdictOf, wrapText } from '../src/compareReport.js';

const text = (bytes) => Buffer.from(bytes).toString('latin1');

test('the PDF has a page for each picture, and its table of objects points at them', () => {
  const page = { jpeg: new Uint8Array([0xff, 0xd8, 1, 2, 3, 0xff, 0xd9]), width: 1654, height: 2339 };
  const pdf = text(buildPdf([page, page, page], { title: 'מסלול 1, Route 2', made: new Date(Date.UTC(2026, 11, 30, 5, 6, 7)) }));
  assert.match(pdf, /^%PDF-1\.4/);
  assert.match(pdf, /\/Count 3 /);
  assert.match(pdf, /\/Title <FEFF05DE05E1/);
  assert.match(pdf, /D:20261230050607Z/);
  const xref = Number(pdf.match(/startxref\n(\d+)/)[1]);
  assert.equal(pdf.slice(xref, xref + 4), 'xref');
  const offsets = [...pdf.slice(xref).matchAll(/^(\d{10}) 00000 n $/gm)].map((m) => Number(m[1]));
  assert.equal(offsets.length, 3 + 3 * 3);
  offsets.forEach((o, i) => assert.ok(pdf.startsWith(`${i + 1} 0 obj\n`, o), `object ${i + 1}`));
});

test('a map view holds all points, with room around them, and its tiles cover it', () => {
  for (const [dLat, dLon] of [[0.05, 0.08], [0.4, 0.02], [0.0001, 0.0001], [3, 2]]) {
    const points = [{ lat: 32, lon: 35 }, { lat: 32 + dLat, lon: 35 + dLon }];
    const view = fitView(points, 1464, 600, { maxZoom: 16, room: 60 });
    for (const p of points) {
      const [x, y] = view.at(p.lat, p.lon);
      assert.ok(x >= 59 && x <= 1405 && y >= 59 && y <= 541, `${x}, ${y}`);
    }
    const tiles = tilesOfView(view);
    assert.ok(tiles.length > 0 && tiles.length < 40, `${tiles.length} tiles`);
    assert.ok(Math.min(...tiles.map((t) => t.left)) <= 0 && Math.max(...tiles.map((t) => t.left + t.size)) >= 1464);
    assert.ok(Math.min(...tiles.map((t) => t.top)) <= 0 && Math.max(...tiles.map((t) => t.top + t.size)) >= 600);
  }
  assert.deepEqual(worldPx(0, 0, 0), [128, 128]);
});

test('the scale bar is a round length that fits', () => {
  for (const m of [0.7, 3, 12, 88]) {
    const bar = scaleBar(m, 260);
    assert.ok(bar.px <= 260 && bar.px > 90, `${bar.px}`);
    assert.match(bar.label, /^[125]0* k?m$/);
  }
});

test('text wraps at words, and inside a word only when it is longer than a line', () => {
  const measure = (t) => t.length;
  assert.deepEqual(wrapText(measure, 'I prefer Route 2', 9), ['I prefer', 'Route 2']);
  assert.deepEqual(wrapText(measure, 'abcdefgh xy', 5), ['abcde', 'fgh', 'xy']);
  assert.deepEqual(wrapText(measure, 'a\n\nb', 5), ['a', '', 'b']);
});

const sum = (over) => ({
  km: 12, ascent: 400, descent: 400, maxElevation: 500, minElevation: 100, difficulty: 'Moderate', hardestEffort: 16, slope: [9, 2, 1, 0], steepKm: 1, maxUp: 20, maxDown: 20,
  climb: null, descentPart: null, loop: true, countries: null, minutes: 300, movingMinutes: 240, breakMinutes: 60, kmh: 3, days: 1, finish: new Date(2027, 0, 2, 13), dark: 0, marginMin: 200,
  weather: { min: 8, max: 15, rain: 0, rainChance: 10, gust: 20, typical: false, warnings: [] }, peak: 18, heat: null, water: { perPerson: 3 }, maxDayWater: 3,
  waterPoints: { count: 3, gap: { km: 5 }, source: 'osm' }, resupply: { count: 1, gap: { km: 8 }, source: 'osm' }, recorded: null, roadKm: 2, quiet: 0.8, townKm: 1, extraKm: 2, repeatKm: 0, startMoved: false, tooLong: false, ...over,
});

test('the first page finds all its figures by name, and marks the best', () => {
  const sums = { a: sum(), b: sum({ km: 9, roadKm: 0.2, days: 2 }), c: sum({ ascent: 200 }) };
  const rows = firstPageRows(sums, { a: 1, b: 1, c: 1 });
  assert.equal(rows.length, 18);
  assert.deepEqual(rows[0].better, ['b']);
  assert.deepEqual(rows[1].better, ['c']);
  assert.ok(!firstPageRows({ a: sum(), b: sum() }, { a: 1, b: 1 }).some((r) => r.label === 'Hiking days'));
});

test('the answer in words', () => {
  const names = { a: 'Route 1', b: 'Route 2' };
  assert.equal(verdictOf({ a: sum(), b: sum() }, names).title, 'No clear difference');
  const v = verdictOf({ a: sum(), b: sum({ ascent: 100 }) }, names);
  assert.equal(v.title, 'Route 2 is the easier route');
  assert.match(v.text, /^Better on the one point where .*less climbing/);
});

test('letters stand where a route is away from the others', () => {
  const shared = [{ lat: 32, lon: 35 }, { lat: 32.01, lon: 35 }];
  const at = letterPlaces({ a: [...shared, { lat: 32.02, lon: 35.02 }], b: [...shared, { lat: 32.02, lon: 34.98 }] });
  assert.equal(at.a.lon, 35.02);
  assert.equal(at.b.lon, 34.98);
});
