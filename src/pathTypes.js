// The kinds of way along the trail of a file: asks the background worker, and keeps the answers while the app is open.

import { connectionState } from './connection.js';

const WAIT_MS = 90000;
const known = new WeakMap(); // points of a trail -> promise of its kinds of way

// Resolves with the parts by kind (see surface.js), or with null when they cannot be loaded now.
// points: [{ lat, lon, segment, distance }] of an analysis
export function findWays(points) {
  if (known.has(points)) return known.get(points);
  const answer = new Promise((resolve) => {
    let worker = null;
    let timer = null;
    const done = (ways) => { clearTimeout(timer); worker?.terminate(); if (!ways) known.delete(points); resolve(ways); };
    try {
      worker = new Worker(new URL('./ways.worker.js', import.meta.url), { type: 'module' });
    } catch { done(null); return; }
    timer = setTimeout(() => done(null), WAIT_MS);
    worker.onmessage = ({ data }) => done(data.ways ?? null);
    worker.onerror = () => done(null);
    worker.postMessage({ connection: connectionState() });
    worker.postMessage({ points: points.map(({ lat, lon, segment, distance }) => ({ lat, lon, segment, distance })) });
  });
  known.set(points, answer);
  return answer;
}
