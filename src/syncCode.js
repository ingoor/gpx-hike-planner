// The pairing code of "Sync between devices" and the encryption of what is synced. Everything is derived from the code:
// the id of the pairing, the password for the online storage, and the keys that the plans are encrypted with. The storage
// only ever gets the id, the password and encrypted plans, so it cannot read them.
import { pack, unpack } from './planBackup.js';

const LETTERS = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // without I, L, O and U, which are easily misread
const SECRET_CHARS = 26; // 130 bits
const CHECK_CHARS = 2;
export const PAIR_PREFIX = '#pair=';

const utf8 = (s) => new TextEncoder().encode(s);
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');

async function checkOf(secret) {
  const [a, b] = new Uint8Array(await crypto.subtle.digest('SHA-256', utf8(`hike-planner check ${secret}`)));
  return LETTERS[a % 32] + LETTERS[b % 32];
}

export async function newCode() {
  const secret = [...crypto.getRandomValues(new Uint8Array(SECRET_CHARS))].map((b) => LETTERS[b % 32]).join('');
  return secret + await checkOf(secret);
}

// What a person typed or a link holds → the code, or null when it is incomplete or has a typing mistake
export async function readCode(text) {
  const code = String(text).split(PAIR_PREFIX).pop().toUpperCase().replace(/[\s-]/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (code.length !== SECRET_CHARS + CHECK_CHARS || [...code].some((c) => !LETTERS.includes(c))) return null;
  const secret = code.slice(0, SECRET_CHARS);
  return await checkOf(secret) === code.slice(SECRET_CHARS) ? code : null;
}

export const showCode = (code) => code.match(/.{1,4}/g).join('-');
// The part after "#" is never sent to a server
export const pairLink = (code) => `${window.location.origin}${window.location.pathname}${PAIR_PREFIX}${code}`;

// { id, password, itemId(planId), seal(payload, item), open(bytes, item) }
export async function openCode(code) {
  const base = await crypto.subtle.importKey('raw', utf8(code.slice(0, SECRET_CHARS)), 'HKDF', false, ['deriveBits', 'deriveKey']);
  const kind = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: utf8('hike-planner sync 1'), info: utf8(info) });
  const id = hex(await crypto.subtle.deriveBits(kind('pairing id'), base, 128));
  const password = hex(await crypto.subtle.deriveBits(kind('password'), base, 256));
  const names = await crypto.subtle.deriveKey(kind('item names'), base, { name: 'HMAC', hash: 'SHA-256', length: 256 }, false, ['sign']);
  const key = await crypto.subtle.deriveKey(kind('plans'), base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  return {
    id,
    password,
    itemId: async (planId) => hex((await crypto.subtle.sign('HMAC', names, utf8(planId))).slice(0, 16)),
    // The item's name is bound to its content, so the storage cannot pass one plan off as another
    async seal(payload, item) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const sealed = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: utf8(item) }, key, await toBytes(payload));
      return new Blob([iv, sealed]).arrayBuffer();
    },
    async open(bytes, item) {
      const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData: utf8(item) }, key, bytes.slice(12));
      return fromBytes(plain);
    },
  };
}

// A payload is { v, at, plan } or { v, at, gone: 'deleted' | 'unsaved', id }. As bytes: the length of the JSON part, the JSON
// part, the trail file; all compressed.
const pipe = (parts, transform) => new Response(new Blob(parts).stream().pipeThrough(transform)).arrayBuffer();

async function toBytes(payload) {
  const { file, ...plan } = payload.plan ?? {};
  const json = utf8(JSON.stringify(pack({ ...payload, plan: payload.plan && plan })));
  return pipe([new Uint32Array([json.length]), json, ...(file ? [await file.arrayBuffer()] : [])], new CompressionStream('gzip'));
}
async function fromBytes(bytes) {
  const all = await pipe([bytes], new DecompressionStream('gzip'));
  const end = 4 + new DataView(all).getUint32(0, true);
  const payload = unpack(JSON.parse(new TextDecoder().decode(all.slice(4, end))));
  if (payload.plan) payload.plan.file = new File([all.slice(end)], payload.plan.fileName);
  return payload;
}

// What makes two versions of a plan the same: the trail, its name and the settings. Left out are the time it was last
// looked at, downloaded data, and settings that each device has its own of (which points are shown, see openFilters).
const OWN = /^(wpHidden|wpMaxM|rsHidden|hideSprings|waterOffline|resupplyOffline)/;
const sorted = (x) => {
  if (x === null || typeof x !== 'object') return x;
  if (Array.isArray(x)) return x.map(sorted);
  return Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])]));
};
export async function planHash({ fileName, trailName, settings, dayEnds, readOnly, file }) {
  const own = Object.fromEntries(Object.entries(settings ?? {}).filter(([k]) => !OWN.test(k)));
  const text = JSON.stringify(sorted(pack({ fileName, trailName: trailName ?? '', settings: own, dayEnds: dayEnds ?? [], readOnly: Boolean(readOnly) })));
  return hex(await crypto.subtle.digest('SHA-256', await new Blob([text, '\n', await file.arrayBuffer()]).arrayBuffer()));
}
