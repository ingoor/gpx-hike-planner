import test from 'node:test';
import assert from 'node:assert/strict';
import { makeShortLink, readShortLink } from '../src/shareLink.js';

const stored = new Map();
const send = async (url, { method = 'GET', body } = {}) => {
  if (method === 'PUT') { stored.set(url, await body.arrayBuffer()); return new Response(null, { status: 201 }); }
  return stored.has(url) ? new Response(stored.get(url)) : new Response(null, { status: 404 });
};
const plan = { address: 'https://s', send, base: 'https://app/', name: 'שביל', gpxText: '<gpx>ה</gpx>', browserKey: 'k' };

test('a short link brings the plan back, and the storage sees neither the plan nor the key', async () => {
  const link = await makeShortLink(plan);
  assert.ok(link.length < 40);
  assert.deepEqual(await readShortLink({ ...plan, hash: new URL(link).hash }), { name: plan.name, gpxText: plan.gpxText });
  const [[url, bytes]] = stored;
  assert.ok(!url.includes(link.split('#s=')[1]));
  assert.ok(!Buffer.from(bytes).includes('gpx'));
});
test('the same plan gives the same link, another plan or browser another one', async () => {
  const link = await makeShortLink(plan);
  assert.equal(await makeShortLink(plan), link);
  assert.notEqual(await makeShortLink({ ...plan, gpxText: '<gpx/>' }), link);
  assert.notEqual(await makeShortLink({ ...plan, browserKey: 'x' }), link);
});
test('damaged and unknown links, and a storage that cannot be reached', async () => {
  const { hash } = new URL(await makeShortLink(plan));
  const read = (h, s = send) => readShortLink({ ...plan, send: s, hash: h });
  assert.deepEqual(await read(hash.slice(0, -1)), { error: 'gone' });
  assert.deepEqual(await read(`#s=${'A'.repeat(22)}`), { error: 'gone' });
  assert.deepEqual(await read(hash, async () => { throw new TypeError(); }), { error: 'unreachable' });
  await assert.rejects(makeShortLink({ ...plan, send: async () => new Response(null, { status: 429 }) }));
});
