import test from 'node:test';
import assert from 'node:assert/strict';
import { readChanges } from '../build/changes.js';

const LOG = [
  '2026-12-30\tMerge pull request #133 from ingoor/b\tSecond\r',
  'a further line of the description',
  '2026-12-29\tMerge pull request #132: Send to my Garmin\t',
  '2026-12-29\tMerge pull request #130: the one-screen planner\tReplace the app',
  '2026-12-20\tMerge pull request #12 from ingoor/a\t',
].join('\n');

test('versions count merged pull requests, 2.0 is the one-screen app', () => {
  assert.deepEqual(readChanges(LOG), [
    { version: '2.2', date: '2026-12-30', title: 'Second' },
    { version: '2.1', date: '2026-12-29', title: 'Send to my Garmin' },
    { version: '2.0', date: '2026-12-29', title: 'Replace the app' },
    { version: '1.1', date: '2026-12-20', title: 'Change 12' },
  ]);
});

test('an empty history gives no changes', () => assert.deepEqual(readChanges(''), []));
