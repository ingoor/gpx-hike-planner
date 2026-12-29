// The online storage behind "Sync between devices" of Hike Planner: a Cloudflare Worker with Durable Objects.
//
// Devices that are paired share one Pairing object. It holds plans that the app has encrypted: nothing here can be read
// without the pairing code, and the code never comes here. The app sends a pairing id and a password, both derived from
// the code, and only a hash of the password is stored.
//
//   PUT    /v1/:pairing                    start a pairing, or find out that it exists
//   GET    /v1/:pairing?since=REV          what changed after REV: { rev, items: [{ id, rev }] }
//   GET    /v1/:pairing/:item              the encrypted item; its revision is in the Revision header
//   PUT    /v1/:pairing/:item?base=REV     store an item that was at REV (0: new) → { rev }, or 409 when it has changed
//   DELETE /v1/:pairing                    end the pairing and delete everything in it
//
// 404: no such pairing. 410: it was ended. 401: wrong password. 413: item too large. 429: too often. 507: full.
import { DurableObject } from 'cloudflare:workers';

const MAX_ITEM_BYTES = 4_000_000;
const MAX_PAIRING_BYTES = 30_000_000;
const MAX_ITEMS = 500; // deleted plans leave a small item behind
const MAX_REQUESTS_PER_MINUTE = 1200; // per pairing
const NEW_PAIRINGS_PER_DAY = 100;
const NEW_PAIRINGS_PER_ADDRESS = 10; // per day; people on one mobile network can share an address
const DAY = 86_400_000;
const UNUSED_DAYS = 365; // a pairing nobody used for this long is deleted

const hex = (buffer) => [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (text) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));

function cors(request, env) {
  const origin = request.headers.get('Origin');
  const allowed = env.ALLOWED_ORIGINS.split(/\s+/).includes(origin);
  return allowed ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'Revision', Vary: 'Origin' } : null;
}

export default {
  async fetch(request, env) {
    const headers = cors(request, env);
    if (!headers) return new Response('This address belongs to the Hike Planner app.', { status: 403 });
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: { ...headers, 'Access-Control-Allow-Methods': 'GET, PUT, DELETE', 'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400' } });
    }
    const { status, body = null, rev } = await answer(request, env).catch((e) => {
      console.error(e);
      return { status: 500 };
    });
    const bytes = body instanceof ArrayBuffer;
    return new Response(bytes || body === null ? body : JSON.stringify(body), {
      status,
      headers: { ...headers, 'Cache-Control': 'no-store', 'Content-Type': bytes ? 'application/octet-stream' : 'application/json', ...(rev ? { Revision: String(rev) } : {}) },
    });
  },
};

async function answer(request, env) {
  const url = new URL(request.url);
  const [, pairingId, itemId] = url.pathname.match(/^\/v1\/([0-9a-f]{32})(?:\/([0-9a-f]{32}))?$/) ?? [];
  const password = request.headers.get('Authorization')?.match(/^Bearer ([0-9a-f]{64})$/)?.[1];
  if (!pairingId) return { status: 400 };
  if (!password) return { status: 401 };
  const key = await sha256(password);
  const pairing = env.PAIRINGS.get(env.PAIRINGS.idFromName(pairingId));
  const number = (name) => { const n = Number(url.searchParams.get(name) ?? 0); return Number.isSafeInteger(n) && n >= 0 ? n : null; };

  if (request.method === 'GET' && itemId) return pairing.read(key, itemId);
  if (request.method === 'GET') return number('since') === null ? { status: 400 } : pairing.changes(key, number('since'));
  if (request.method === 'DELETE' && !itemId) return pairing.end(key);
  if (request.method === 'PUT' && itemId) {
    if (number('base') === null) return { status: 400 };
    if (Number(request.headers.get('Content-Length') ?? 0) > MAX_ITEM_BYTES) return { status: 413 };
    const data = await request.arrayBuffer();
    if (data.byteLength > MAX_ITEM_BYTES) return { status: 413 };
    return data.byteLength ? pairing.write(key, itemId, number('base'), data) : { status: 400 };
  }
  if (request.method === 'PUT') {
    const found = await pairing.changes(key, 0);
    if (found.status !== 404) return { status: found.status };
    const gate = env.GATE.get(env.GATE.idFromName('gate'));
    if (!await gate.mayStart(request.headers.get('CF-Connecting-IP') ?? '')) return { status: 429 };
    return pairing.start(key);
  }
  return { status: 405 };
}

// One pairing. Its tables are made when it starts, so that asking for an unknown pairing stores nothing.
export class Pairing extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.minute = 0;
    this.requests = 0;
    this.load();
  }

  load() {
    const exists = this.sql.exec("SELECT name FROM sqlite_master WHERE name = 'pairing'").toArray().length > 0;
    this.info = exists ? this.sql.exec('SELECT key, rev, bytes, ended, used FROM pairing').toArray()[0] ?? null : null;
  }

  // null when the request may go on, else the answer
  refuse(key) {
    const minute = Math.floor(Date.now() / 60_000);
    if (minute !== this.minute) { this.minute = minute; this.requests = 0; }
    this.requests += 1;
    if (this.requests > MAX_REQUESTS_PER_MINUTE) return { status: 429 };
    if (!this.info) return { status: 404 };
    if (this.info.key !== key) return { status: 401 };
    if (this.info.ended) return { status: 410 };
    // Noted at most once a day, to write little
    if (Date.now() - this.info.used > DAY) this.set({ used: Date.now() });
    return null;
  }

  set(changes) {
    Object.assign(this.info, changes);
    const { rev, bytes, ended, used } = this.info;
    this.sql.exec('UPDATE pairing SET rev = ?, bytes = ?, ended = ?, used = ?', rev, bytes, ended, used);
  }

  async start(key) {
    if (this.info) return this.refuse(key) ?? { status: 200 };
    this.sql.exec('CREATE TABLE IF NOT EXISTS pairing (key TEXT, rev INTEGER, bytes INTEGER, ended INTEGER, used INTEGER)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS items (id TEXT PRIMARY KEY, rev INTEGER, data BLOB) WITHOUT ROWID');
    this.sql.exec('INSERT INTO pairing VALUES (?, 0, 0, 0, ?)', key, Date.now());
    this.load();
    await this.ctx.storage.setAlarm(Date.now() + UNUSED_DAYS * DAY);
    return { status: 201 };
  }

  changes(key, since) {
    return this.refuse(key) ?? { status: 200, body: { rev: this.info.rev, items: this.sql.exec('SELECT id, rev FROM items WHERE rev > ? ORDER BY rev', since).toArray() } };
  }

  read(key, id) {
    const no = this.refuse(key);
    if (no) return no;
    const [item] = this.sql.exec('SELECT rev, data FROM items WHERE id = ?', id).toArray();
    return item ? { status: 200, body: item.data, rev: item.rev } : { status: 400 };
  }

  write(key, id, base, data) {
    const no = this.refuse(key);
    if (no) return no;
    const [old] = this.sql.exec('SELECT rev, length(data) AS bytes FROM items WHERE id = ?', id).toArray();
    if ((old?.rev ?? 0) !== base) return { status: 409 };
    const bytes = this.info.bytes - (old?.bytes ?? 0) + data.byteLength;
    if (bytes > MAX_PAIRING_BYTES && data.byteLength > (old?.bytes ?? 0)) return { status: 507 };
    if (!old && this.sql.exec('SELECT count(*) AS n FROM items').one().n >= MAX_ITEMS) return { status: 507 };
    const rev = this.info.rev + 1;
    try {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec('INSERT OR REPLACE INTO items VALUES (?, ?, ?)', id, rev, data);
        this.set({ rev, bytes });
      });
    } catch (e) {
      this.load();
      if (/SQLITE_FULL|full/i.test(e.message)) return { status: 507 };
      throw e;
    }
    return { status: 200, body: { rev } };
  }

  // Deletes the plans at once. That the pairing was ended is kept for a year, so that the other devices are told.
  end(key) {
    const no = this.refuse(key);
    if (no) return no;
    this.sql.exec('DELETE FROM items');
    this.set({ ended: 1, bytes: 0, used: Date.now() });
    return { status: 200 };
  }

  async alarm() {
    const until = (this.info?.used ?? 0) + UNUSED_DAYS * DAY;
    if (Date.now() < until - DAY) { await this.ctx.storage.setAlarm(until); return; }
    await this.ctx.storage.deleteAll();
    this.info = null;
  }
}

// Counts new pairings, because anyone can reach this address. Internet addresses are held in memory only.
export class Gate extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS days (day INTEGER PRIMARY KEY, started INTEGER)');
    this.day = 0;
    this.addresses = new Map();
  }

  mayStart(address) {
    const { sql } = this.ctx.storage;
    const day = Math.floor(Date.now() / DAY);
    if (day !== this.day) { this.day = day; this.addresses.clear(); }
    const mine = this.addresses.get(address) ?? 0;
    const today = sql.exec('SELECT started FROM days WHERE day = ?', day).toArray()[0]?.started ?? 0;
    if (mine >= NEW_PAIRINGS_PER_ADDRESS || today >= NEW_PAIRINGS_PER_DAY) return false;
    this.addresses.set(address, mine + 1);
    sql.exec('DELETE FROM days WHERE day < ?', day);
    sql.exec('INSERT OR REPLACE INTO days VALUES (?, ?)', day, today + 1);
    return true;
  }
}
