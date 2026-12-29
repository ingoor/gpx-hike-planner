// Background worker that stores the paths and heights of map cells on this device ("Make available offline").
// Apart from the planner's worker, so a route can be planned meanwhile. To stop it, end the worker: what is stored
// stays, and the next try goes on from there.
// Messages in: { cells: [key], again: load paths again that are stored already }, and { connection: state }.
// Messages out: { type: 'progress', stage: 'paths' | 'wait' | 'heights', done, total, mb, seconds } | { type: 'done', cells, heights, bytes }
// | { type: 'error', code: 'load' | 'full' | 'offline', detail }.

import { setConnection } from './connection.js';
import { CELL, askPatiently, boxesOf, networkQuery, requestsFor } from './routeData.js';
import { fetchHeightTile, heightTilesFor } from './elevation.js';
import { FRESH_MS, splitByCell, storeCells, storeHeight, storedCells, storedHeights } from './offlineArea.js';

const TILES_AT_ONCE = 4;
const tell = (stage, x) => postMessage({ type: 'progress', stage, ...x });

onmessage = async ({ data: { cells, again, connection } }) => {
  if (connection) { setConnection(connection); return; }
  const { signal } = new AbortController();
  try {
    const have = again ? new Map() : await storedCells(cells, FRESH_MS);
    const requests = requestsFor(new Map(cells.filter((k) => !have.has(k)).map((k) => [k, 'full'])));
    let before = 0;
    for (const [i, { box, cells: keys, detail }] of requests.entries()) {
      const at = { done: i, total: requests.length };
      let size = 0;
      tell('paths', { ...at, mb: before / 1e6 });
      const elements = await askPatiently(networkQuery(box, detail), signal, (n) => { size = n; tell('paths', { ...at, mb: (before + n) / 1e6 }); }, (seconds) => tell('wait', { ...at, seconds }));
      before += size;
      await storeCells(splitByCell(elements, keys, CELL));
    }
    const heights = heightTilesFor(boxesOf(new Map(cells.map((k) => [k, 'full']))));
    const known = await storedHeights(heights);
    const missing = heights.filter((k) => !known.has(k));
    const total = missing.length;
    let done = 0;
    tell('heights', { done, total });
    await Promise.all(Array.from({ length: TILES_AT_ONCE }, async () => {
      while (missing.length) {
        const key = missing.pop();
        await storeHeight(key, await fetchHeightTile(key, signal));
        done += 1;
        tell('heights', { done, total });
      }
    }));
    const sizes = [...await storedCells(cells), ...await storedHeights(heights)];
    if (sizes.length < cells.length + heights.length) throw new Error('Not everything was stored');
    postMessage({ type: 'done', cells, heights, bytes: sizes.reduce((sum, [, n]) => sum + n, 0) });
  } catch (e) {
    postMessage({ type: 'error', code: { QuotaExceededError: 'full', OfflineError: 'offline' }[e?.name] ?? 'load', detail: e?.message });
  }
};
