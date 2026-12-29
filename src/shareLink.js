// Short sharing links: the plan is encrypted here and kept in the online storage (server/), and the link holds only the
// key, after "#", which browsers never send. So the storage cannot read the plan. Without the storage, the app makes a
// long link with the plan inside (buildPlanLink in planShare.js).

export const SHORT_PREFIX = '#s=';
const MAX_BYTES = 4_000_000; // as in server/src/index.js

const utf8 = (s) => new TextEncoder().encode(s);
const pipe = (bytes, transform) => new Response(new Blob([bytes]).stream().pipeThrough(transform)).arrayBuffer();
const toText = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// The secret of a link → the id in the storage and the key
async function open(secret) {
  const base = await crypto.subtle.importKey('raw', utf8(secret), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const kind = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: utf8('hike-planner share 1'), info: utf8(info) });
  const id = [...new Uint8Array(await crypto.subtle.deriveBits(kind('id'), base, 128))].map((b) => b.toString(16).padStart(2, '0')).join('');
  return { id, key: await crypto.subtle.deriveKey(kind('plan'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']) };
}

// The secret comes from the plan and a random key of this browser: sharing the same version again gives the same link
async function secretOf(text, browserKey) {
  const key = await crypto.subtle.importKey('raw', utf8(browserKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return toText(new Uint8Array(await crypto.subtle.sign('HMAC', key, utf8(text))).slice(0, 16));
}
export function browserKey() {
  let key = localStorage.getItem('shareKey');
  if (!key) {
    key = toText(crypto.getRandomValues(new Uint8Array(32)));
    localStorage.setItem('shareKey', key);
  }
  return key;
}

// Stores the plan → the link. Throws when that is not possible now. send: netFetch of connection.js
export async function makeShortLink({ address, send, base, name, gpxText, browserKey: mine }) {
  const text = JSON.stringify({ v: 1, name, gpxText });
  const secret = await secretOf(text, mine);
  const { id, key } = await open(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, await pipe(utf8(text), new CompressionStream('gzip')));
  const body = new Blob([iv, sealed]);
  if (body.size > MAX_BYTES) throw new Error('Too large');
  const res = await send(`${address}/v1/share/${id}`, { method: 'PUT', body });
  if (!res.ok) throw new Error(`Status ${res.status}`);
  return `${base}${SHORT_PREFIX}${secret}`;
}

// A location hash → { name, gpxText }, or { error: 'gone' (deleted, or the link is damaged) | 'unreachable' }
export async function readShortLink({ address, send, hash }) {
  const secret = hash.slice(SHORT_PREFIX.length);
  if (!/^[\w-]{22}$/.test(secret)) return { error: 'gone' };
  const { id, key } = await open(secret);
  let bytes;
  try {
    const res = await send(`${address}/v1/share/${id}`, { cache: 'no-store' });
    if (res.status === 404) return { error: 'gone' };
    if (!res.ok) return { error: 'unreachable' };
    bytes = await res.arrayBuffer();
  } catch {
    return { error: 'unreachable' };
  }
  try {
    const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12) }, key, bytes.slice(12));
    const { name, gpxText } = JSON.parse(new TextDecoder().decode(await pipe(plain, new DecompressionStream('gzip'))));
    return { name: String(name || 'Shared plan'), gpxText };
  } catch {
    return { error: 'gone' };
  }
}
