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
  assert.deepEqual(nextTip([], screen, seen).rest.map((t) => t.id), ['plan-file', 'bar-menu']);
  assert.equal(nextTip(['plan-new'], screen, seen).tip.id, 'plan-file');
  assert.equal(nextTip(['plan-new', 'plan-file'], screen, seen).tip.id, 'bar-menu');
  assert.equal(nextTip(['plan-new', 'plan-file', 'bar-menu'], screen, seen), null);
});

test('few tips at first: the start screen, then five basics; the others wait for their panel', () => {
  const shown = (x) => { const first = nextTip([], x, () => true); return first ? TIPS.filter((t) => !t.when || t.when(x)).map((t) => t.id) : []; };
  const opened = { tile: 'time', has: true, comparing: false, touch: false, byItself: true };
  const basics = ['results', 'map-edit', 'bar-save', 'bar-ontrail', 'bar-plans'];
  assert.ok(!shown(screen).some((id) => basics.includes(id) || id.startsWith('map-') || id.startsWith('profile')));
  assert.deepEqual(TIPS.filter((t) => t.group === 'Basics' && t.when(opened)).map((t) => t.id), basics);
  for (const id of ['Duration', 'map-eye', 'profile', 'bar-compare']) assert.ok(!shown(opened).includes(id), id);
  assert.ok(shown({ ...opened, byItself: false }).includes('Duration'));
  assert.ok(shown({ ...opened, tile: null }).includes('map-eye'));
  assert.ok(shown({ ...opened, tile: 'plans' }).includes('bar-compare'));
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
