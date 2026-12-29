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
  if (json.remark && /error/i.test(json.remark) && json.elements.length === 0) throw new Error(`${url}: ${json.remark}`);
  return json.elements;
}

// Asks one Overpass server after the other until one answers
export async function askOverpass(query, parse, what, signal, urls = OVERPASS_URLS) {
  const errors = [];
  for (const url of urls) {
    if (signal?.aborted) break;
    try {
      return parse(await queryOverpass(url, query, signal));
    } catch (e) {
      if (signal?.aborted) throw e;
      errors.push(e.message);
    }
  }
  if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  throw new Error(`${what} service error: ${errors.join('; ')}`);
}
