import test from 'node:test';
import assert from 'node:assert/strict';
import { TIPS, nextTip, placeTip, readTips } from '../src/helpTips.js';

const screen = { tile: 'plans', has: false, comparing: false };
const only = (...ids) => (t) => ids.includes(t.id);

test('every tip has its own id, a title and a short text', () => {
  assert.equal(new Set(TIPS.map((t) => t.id)).size, TIPS.length);
  for (const t of TIPS) assert.ok(t.title && t.text.length > 10 && t.text.length <= 170, t.id);
});

test('tips come in the order of use, and a closed one does not come back', () => {
  const seen = only('bar-menu', 'plan-file', 'plan-new');
  assert.equal(nextTip([], screen, seen).tip.id, 'plan-new');
  assert.deepEqual(nextTip([], screen, seen).rest.map((t) => t.id), ['plan-file']);
  assert.equal(nextTip(['plan-new'], screen, seen).tip.id, 'plan-file');
  assert.equal(nextTip(['plan-new', 'plan-file'], screen, seen).tip.id, 'bar-menu');
  assert.equal(nextTip(['plan-new', 'plan-file', 'bar-menu'], screen, seen), null);
});

test('tips about results wait for a route', () => {
  assert.equal(nextTip([], screen, only('tile-time')), null);
  assert.equal(nextTip([], { ...screen, has: true }, only('tile-time')).tip.id, 'tile-time');
});

test('the box stays inside the app and off its element where there is room', () => {
  const size = { width: 288, height: 150 };
  const phone = { width: 390, height: 800 };
  assert.deepEqual(placeTip({ left: 10, top: 10, width: 40, height: 40 }, size, phone), { left: 8, top: 62 });
  assert.deepEqual(placeTip({ left: 340, top: 740, width: 40, height: 50 }, size, phone), { left: 94, top: 578 });
  assert.deepEqual(placeTip({ left: 0, top: 0, width: 390, height: 800 }, size, phone), { left: 51, top: 642 });
});

test('what was stored, also when it cannot be read', () => {
  assert.deepEqual(readTips(null), { on: true, closed: [] });
  assert.deepEqual(readTips('nonsense'), { on: true, closed: [] });
  assert.deepEqual(readTips('{"on":false,"closed":["a",3]}'), { on: false, closed: ['a'] });
});
