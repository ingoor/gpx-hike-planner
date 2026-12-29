// Talks to the online storage of "Sync between devices" (server/src/index.js)
import { openCode } from './syncCode.js';
import { SyncError } from './sync.js';

const MAX_BYTES = 4_000_000; // as in server/src/index.js
const KINDS = { 401: 'refused', 403: 'refused', 404: 'unknown', 410: 'ended', 413: 'tooLarge', 429: 'busy', 507: 'full' };

// send: fetch, or netFetch of connection.js
export const connectTo = (address, send = fetch) => async (code) => {
  const pairing = await openCode(code);
  const ask = async (path, options = {}, fine = []) => {
    let res;
    // Without a connection, and also when the free allowance of the storage is used up, there is no readable answer
    try {
      res = await send(`${address}/v1/${pairing.id}${path}`, { ...options, cache: 'no-store', headers: { Authorization: `Bearer ${pairing.password}` } });
    } catch { throw new SyncError('unreachable'); }
    if (res.ok || fine.includes(res.status)) return res;
    throw new SyncError(KINDS[res.status] ?? 'unreachable');
  };
  const body = (res, read) => res[read]().catch(() => { throw new SyncError('unreachable'); });
  return {
    itemId: pairing.itemId,
    start: () => ask('', { method: 'PUT' }),
    end: () => ask('', { method: 'DELETE' }),
    changes: async (since) => body(await ask(`?since=${since}`), 'json'),
    async read(item) {
      const res = await ask(`/${item}`);
      return { rev: Number(res.headers.get('Revision')), payload: await pairing.open(await body(res, 'arrayBuffer'), item) };
    },
    // Stores it if it is still at revision `base` online. Returns the new revision, or null when it has changed.
    async write(item, base, payload) {
      const bytes = await pairing.seal(payload, item);
      if (bytes.byteLength > MAX_BYTES) throw new SyncError('tooLarge');
      const res = await ask(`/${item}?base=${base}`, { method: 'PUT', body: bytes }, [409]);
      return res.status === 409 ? null : (await body(res, 'json')).rev;
    },
  };
};
