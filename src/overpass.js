// Searches in OpenStreetMap through the Overpass API
import { netFetch } from './connection.js';

// Public Overpass servers, tried in order. The main server often answers 502/504 "at capacity";
// some mirrors answer 200 with an HTML error page, so only a JSON answer counts as success.
export const OVERPASS_URLS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
];
const OVERPASS_TIMEOUT_MS = 30000;

export async function queryOverpass(url, query, signal) {
  const timeout = AbortSignal.timeout(OVERPASS_TIMEOUT_MS);
  const res = await netFetch(url, {
    method: 'POST',
    body: new URLSearchParams({ data: query }),
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
  });
  if (!res.ok) throw new Error(`${url}: status ${res.status}`);
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`${url}: not JSON`); }
  if (!Array.isArray(json.elements)) throw new Error(`${url}: no elements`);
  // A remark about an error means the answer is cut short: places would be missing without a sign of it
  if (/error/i.test(json.remark ?? '')) throw new Error(`${url}: ${json.remark}`);
  return json.elements;
}

const PATIENCE_MS = 10000; // a server that needs longer gets company from the next one
// The first good answer of the Overpass servers: the next one is asked when one fails or takes long
export async function askOverpass(query, parse, what, signal, urls = OVERPASS_URLS) {
  signal?.throwIfAborted();
  const done = new AbortController();
  const stop = signal ? AbortSignal.any([signal, done.signal]) : done.signal;
  const errors = [];
  try {
    const elements = await new Promise((resolve, reject) => {
      let next = 0;
      let open = 0;
      const begin = () => {
        const url = urls[next];
        next += 1; open += 1;
        const last = next === urls.length;
        let waiting = !last;
        const goOn = () => { if (waiting && !stop.aborted) { waiting = false; begin(); } };
        const timer = setTimeout(goOn, PATIENCE_MS);
        queryOverpass(url, query, stop).then((list) => { clearTimeout(timer); resolve(list); }, (e) => {
          clearTimeout(timer);
          open -= 1;
          errors.push(e.message);
          if (signal?.aborted) reject(e);
          else if (waiting) goOn();
          else if (!open && next === urls.length) reject(new Error(`${what} service error: ${errors.join('; ')}`));
        });
      };
      begin();
    });
    return parse(elements);
  } finally {
    done.abort(); // the servers that did not answer yet
  }
}
