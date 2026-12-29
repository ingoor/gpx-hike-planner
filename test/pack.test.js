import test from 'node:test';
import assert from 'node:assert/strict';
import { movingProfile, sharedSlowdown } from '../src/pack.js';

// A 60 km trail with every steepness
const points = Array.from({ length: 1201 }, (_, i) => ({ distance: i * 0.05 }));
const slopes = Array.from({ length: 1200 }, (_, i) => 35 * Math.sin(i / 17) + 20 * Math.sin(i / 5));
const minutes = (...rules) => movingProfile(points, slopes, ...rules).hours * 60;

test('a shared plan shows the same time without the body weight', () => {
  for (const [speed, pack, body] of [[5.3, 13, 88.8], [4, 25, 52], [6.1, 7.5, 120]]) {
    const given = sharedSlowdown(speed, pack, body);
    assert.ok(Math.abs(minutes(speed, pack, 70, given) - minutes(speed, pack, body)) < 0.1);
    assert.deepEqual(sharedSlowdown(speed, pack, 70, given), given, 'shared on by the receiver');
    // Another pack or speed: worked out from the receiver's weight
    assert.equal(minutes(speed, pack + 1, 70, given), minutes(speed, pack + 1, 70));
    assert.equal(minutes(speed + 1, pack, 70, given), minutes(speed + 1, pack, 70));
  }
  assert.equal(sharedSlowdown(5, 0, 80), null);
});
