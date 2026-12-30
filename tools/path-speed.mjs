// Measures how fast its owner walks on footpaths, dirt roads and paved ways, from a folder of recorded FIT files.
//   node tools/path-speed.mjs "<folder>"
// Reads the folder, changes nothing in it. The tracks stay on this computer: only map areas of about 2.5 km are asked
// from OpenStreetMap (Overpass), and the ways are matched here. Prints totals, no places, names or dates.
// The map is kept in the temporary folder of the system, so that a second run is quick.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { analyzeFit, calculateDistance } from '../src/trail.js';
import { isFitFile } from '../src/fit.js';
import { MOVING, breakScale, recordedKinds } from '../src/timing.js';
import { KINDS, UNKNOWN, indexWays, kindOfWay, matchKinds } from '../src/surface.js';

const folder = process.argv[2];
if (!folder || !fs.existsSync(folder)) { console.error('Give the folder with the FIT files.'); process.exit(1); }
const CACHE = path.join(os.tmpdir(), 'path-speed-map');
fs.mkdirSync(CACHE, { recursive: true });
const SERVERS = process.env.OVERPASS ? [process.env.OVERPASS] : ['https://overpass-api.de/api/interpreter', 'https://maps.mail.ru/osm/tools/overpass/api/interpreter'];
const CELL = 0.025;
const PER_REQUEST = 20;
const NOT_ON_FOOT = new Set([2, 5, 13, 19, 21]); // cycling, swimming, skiing and paddling, by the numbers of the FIT format
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

// ---------- Files ----------

function* filesIn(dir) {
  for (const f of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, f.name);
    if (f.isDirectory()) yield* filesIn(full); else if (f.isFile()) yield full;
  }
}
// The FIT files in a zip file
function* unzip(buf) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) return;
  let at = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && at + 46 <= buf.length && buf.readUInt32LE(at) === 0x02014b50; n--) {
    const [method, size] = [buf.readUInt16LE(at + 10), buf.readUInt32LE(at + 20)];
    const [a, b, c] = [buf.readUInt16LE(at + 28), buf.readUInt16LE(at + 30), buf.readUInt16LE(at + 32)];
    const name = buf.toString('utf8', at + 46, at + 46 + a);
    const local = buf.readUInt32LE(at + 42);
    at += 46 + a + b + c;
    if (!/\.fit$/i.test(name)) continue;
    const from = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(from, from + size);
    yield method === 0 ? data : zlib.inflateRawSync(data);
  }
}
const arrayBuffer = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

// The sport of the first session of a FIT file (17 = hiking), or null
function sportOf(buffer) {
  const v = new DataView(buffer);
  let pos = v.getUint8(0);
  const end = Math.min(buffer.byteLength, pos + v.getUint32(4, true));
  const defs = new Map();
  while (pos < end) {
    const h = v.getUint8(pos++);
    const local = h & 0x80 ? (h >> 5) & 3 : h & 15;
    if (!(h & 0x80) && h & 0x40) {
      const global = v.getUint16(pos + 2, v.getUint8(pos + 1) === 0);
      const n = v.getUint8(pos + 4);
      pos += 5;
      let size = 0; let sport = -1;
      for (let i = 0; i < n; i++, pos += 3) { if (v.getUint8(pos) === 5) sport = size; size += v.getUint8(pos + 1); }
      if (h & 0x20) { const d = v.getUint8(pos++); for (let i = 0; i < d; i++, pos += 3) size += v.getUint8(pos + 1); }
      defs.set(local, { global, size, sport });
      continue;
    }
    const d = defs.get(local);
    if (!d) return null;
    if (d.global === 18 && d.sport >= 0) return v.getUint8(pos + d.sport);
    pos += d.size;
  }
  return null;
}

// A hike as short straight pieces of at least STEP_M: { pts: [{ lat, lon }], hours: [moving hours or null], slope }
const STEP_M = 15;
function piecesOf(analysis) {
  const { points, slopes } = analysis;
  const kinds = recordedKinds(points, (a, b) => calculateDistance(a.lat, a.lon, b.lat, b.lon));
  const pts = [points[0]]; const hours = []; const slope = []; const km = [];
  let h = 0; let ok = true; let up = 0; let long = 0;
  for (let i = 1; i < points.length; i++) {
    const p = points[i];
    const own = p.distance - points[i - 1].distance;
    if (kinds[i] === MOVING) h += (p.time - points[i - 1].time) / 3600000; else ok = false;
    up += own * (slopes[i - 1] ?? 0); long += own;
    const last = pts[pts.length - 1];
    const d = calculateDistance(last.lat, last.lon, p.lat, p.lon);
    if (d * 1000 < STEP_M && ok) continue;
    pts.push(p); km.push(d); hours.push(ok && h > 0 ? h : null); slope.push(long > 0 ? up / long : 0);
    h = 0; ok = true; up = 0; long = 0;
  }
  return { pts, hours, slope, km };
}

const seen = new Set();
const count = { files: 0, types: {}, fit: 0, unreadable: 0, twice: 0, sports: {}, unfit: 0 }; // sports: 17 is hiking, 11 walking
const hikes = [];
function take(buf) {
  const buffer = arrayBuffer(buf);
  if (!isFitFile(buffer)) return;
  count.fit++;
  try {
    const sport = sportOf(buffer);
    count.sports[sport] = (count.sports[sport] ?? 0) + 1;
    if (NOT_ON_FOOT.has(sport)) return;
    const a = analyzeFit(buffer);
    const first = a?.points.find((p) => p.time)?.time;
    const r = a?.stats.recorded;
    if (!first || !r) { count.unfit++; return; }
    const id = Math.round(first / 60000);
    if (seen.has(id) || seen.has(id + 1) || seen.has(id - 1)) { count.twice++; return; }
    seen.add(id);
    const kmh = r.movingKm / r.movingHours;
    // As for the present speed: hikes with a believable recording
    if (!(r.movingKm >= 2) || !(kmh >= 2 && kmh <= 7) || a.points.length < 100 || a.stats.elevationRange === 0) { count.unfit++; return; }
    hikes.push({ year: first.getUTCFullYear(), total: { km: a.stats.totalDistance, up: a.stats.watchTotals?.ascent ?? a.stats.totalAscent, movingH: r.movingHours, breakH: r.breakHours }, ...piecesOf(a) });
  } catch { count.unreadable++; }
}
for (const f of filesIn(folder)) {
  count.files++;
  const type = path.extname(f).toLowerCase();
  count.types[type] = (count.types[type] ?? 0) + 1;
  try {
    if (/\.fit$/i.test(f)) take(fs.readFileSync(f));
    else if (/\.fit\.gz$/i.test(f)) take(zlib.gunzipSync(fs.readFileSync(f)));
    else if (/\.zip$/i.test(f)) for (const b of unzip(fs.readFileSync(f))) take(b);
  } catch { count.unreadable++; }
  if (count.files % 500 === 0) console.error(`${count.files} files read, ${hikes.length} hikes`);
}
console.log('Files:', JSON.stringify(count), 'hikes in use:', hikes.length, 'km:', Math.round(hikes.reduce((s, x) => s + x.km.reduce((a, b) => a + b, 0), 0)));
if (!hikes.length) process.exit(0);

// ---------- Map ----------

const NEAR = 40 / 111195;
function cellsOf(pts) {
  const out = new Set();
  for (const p of pts) {
    const dx = NEAR / Math.cos((p.lat * Math.PI) / 180);
    for (const y of [-NEAR, NEAR]) for (const x of [-dx, dx]) out.add(`${Math.floor((p.lat + y) / CELL)}_${Math.floor((p.lon + x) / CELL)}`);
  }
  return out;
}
const cellFile = (c) => path.join(CACHE, `${c}.json.gz`);
async function ask(query) {
  for (let tries = 0; tries < 8; tries++) {
    try {
      const r = await fetch(SERVERS[tries % SERVERS.length], { method: 'POST', body: new URLSearchParams({ data: query }), headers: { 'User-Agent': 'path-type-study/1.0' }, signal: AbortSignal.timeout(180000) });
      if (!r.ok) throw new Error(`status ${r.status}`);
      const j = await r.json();
      if (!Array.isArray(j.elements) || /error/i.test(j.remark ?? '')) throw new Error(j.remark ?? 'no elements');
      return j.elements;
    } catch (e) { console.error(`map: ${e.message}, trying again`); await sleep(Math.min(60000, 5000 * 2 ** tries)); }
  }
  return null;
}
const wanted = new Set();
for (const x of hikes) { x.cells = cellsOf(x.pts); x.cells.forEach((c) => wanted.add(c)); }
const missing = [...wanted].filter((c) => !fs.existsSync(cellFile(c))).sort();
console.error(`${wanted.size} map cells, ${missing.length} to load`);
for (let i = 0; i < missing.length; i += PER_REQUEST) {
  const some = missing.slice(i, i + PER_REQUEST);
  const boxes = some.map((c) => { const [y, x] = c.split('_').map(Number); return [y * CELL, x * CELL, (y + 1) * CELL, (x + 1) * CELL]; });
  const els = await ask(`[out:json][timeout:170];(${boxes.map((b) => `way["highway"](${b.map((v) => v.toFixed(4)).join(',')});`).join('')});out tags geom qt;`);
  if (!els) { console.error('The map could not be loaded completely; those parts are left out'); continue; }
  const parts = some.map(() => []);
  for (const el of els) {
    if (el.type !== 'way' || !el.geometry || kindOfWay(el.tags) === UNKNOWN) continue;
    const line = el.geometry.filter(Boolean).map((p) => [p.lat, p.lon]);
    const lat = line.map((p) => p[0]); const lon = line.map((p) => p[1]);
    const { highway, surface, tracktype } = el.tags;
    const box = [Math.min(...lat), Math.min(...lon), Math.max(...lat), Math.max(...lon)];
    boxes.forEach((b, k) => { if (box[0] <= b[2] && box[2] >= b[0] && box[1] <= b[3] && box[3] >= b[1]) parts[k].push({ id: el.id, tags: { highway, surface, tracktype }, line }); });
  }
  some.forEach((c, k) => fs.writeFileSync(cellFile(c), zlib.gzipSync(JSON.stringify(parts[k]))));
  if ((i / PER_REQUEST) % 10 === 0) console.error(`map: ${i + some.length} of ${missing.length}`);
  await sleep(process.env.OVERPASS ? 0 : 1500);
}
const open = new Map(); // the cells read last
function readCell(c) {
  if (open.has(c)) return open.get(c);
  const ways = fs.existsSync(cellFile(c)) ? JSON.parse(zlib.gunzipSync(fs.readFileSync(cellFile(c)))) : [];
  open.set(c, ways);
  if (open.size > 150) open.delete(open.keys().next().value);
  return ways;
}

// ---------- Rows: moving km and hours of each hike, by kind of way and slope ----------

const BANDS = [-Infinity, -20, -12, -7.5, -3, 3, 7.5, 12, 20, Infinity];
const bandOf = (g) => BANDS.findIndex((b, i) => g < BANDS[i + 1]);
const RATES = Array.from({ length: 17 }, (_, i) => i * 0.005); // how much slower per % beyond 7.5 %, tried below
const rows = []; // { hike, kind, band, km, h, g (mean slope, unsigned) }
const cover = [0, 0, 0, 0, 0]; // km by kind, unknown, not clear
hikes.forEach((x, hike) => {
  const ways = new Map();
  for (const c of x.cells) for (const w of readCell(c)) ways.set(w.id, w);
  const { kinds, clear } = matchKinds(x.pts, indexWays([...ways.values()], x.pts[0].lat));
  const sums = new Map();
  x.km.forEach((km, i) => {
    const h = x.hours[i];
    if (h === null || km <= 0) return;
    const kmh = km / h;
    if (kmh < 0.3 || kmh > 9) return; // a jump of the position
    const kind = kinds[i];
    if (kind === UNKNOWN) { cover[3] += km; } else if (!clear[i]) cover[4] += km; else cover[kind] += km;
    const use = kind === UNKNOWN || !clear[i] ? 3 : kind;
    const g = x.slope[i];
    const key = `${use}|${bandOf(g)}`;
    const s = sums.get(key) ?? { hike, kind: use, band: bandOf(g), km: 0, h: 0, slow: 0, g: 0, by: RATES.map(() => 0) };
    s.km += km; s.h += h; s.g += km * Math.abs(g); s.slow += km * Math.exp(0.04 * Math.max(0, Math.abs(g) - 7.5));
    RATES.forEach((r, j) => { s.by[j] += km * Math.exp(r * Math.max(0, Math.abs(g) - 7.5)); });
    sums.set(key, s);
  });
  rows.push(...sums.values());
});
console.log('km clearly on', KINDS.map((k, i) => `${k} ${Math.round(cover[i])}`).join(', '), `| no mapped way ${Math.round(cover[3])}, not clear ${Math.round(cover[4])}`);

// ---------- Results ----------

const f2 = (v) => (Number.isFinite(v) ? v.toFixed(2) : '-');
console.log('\nkm/h by slope band (all hikes together; km in brackets)');
console.log(['kind', ...BANDS.slice(0, -1).map((b, i) => `${b}..${BANDS[i + 1]}`)].join('\t'));
[...KINDS, 'other'].forEach((k, q) => console.log([k, ...BANDS.slice(0, -1).map((_, b) => {
  const r = rows.filter((x) => x.kind === q && x.band === b);
  const km = r.reduce((s, x) => s + x.km, 0);
  return `${f2(km / r.reduce((s, x) => s + x.h, 0))} (${Math.round(km)})`;
})].join('\t')));

function solve(A, y) { // Gauss
  const n = y.length;
  const M = A.map((r, i) => [...r, y[i]]);
  for (let i = 0; i < n; i++) {
    let p = i;
    for (let r = i + 1; r < n; r++) if (Math.abs(M[r][i]) > Math.abs(M[p][i])) p = r;
    [M[i], M[p]] = [M[p], M[i]];
    if (Math.abs(M[i][i]) < 1e-9) { M[i][i] = 1; M[i][n] = 0; for (let c = i + 1; c < n; c++) M[i][c] = 0; }
    for (let r = 0; r < n; r++) if (r !== i) { const f = M[r][i] / M[i][i]; for (let c = i; c <= n; c++) M[r][c] -= f * M[i][c]; }
  }
  return M.map((r, i) => r[n] / r[i]);
}
// Speed on footpath and paved against dirt road, within each hike and at the same slope: exp of the coefficients
// of ln(speed) = level of the hike + kind + slope band. weight(hike): for the bootstrap
function within(use, weight = () => 1) {
  const p = 2 + BANDS.length - 2;
  const flat = bandOf(0);
  const vec = (r) => { const v = new Array(p).fill(0); if (r.kind === 0) v[0] = 1; if (r.kind === 2) v[1] = 1; if (r.band !== flat) v[2 + (r.band > flat ? r.band - 1 : r.band)] = 1; return v; };
  const by = new Map();
  for (const r of use) { if (!by.has(r.hike)) by.set(r.hike, []); by.get(r.hike).push(r); }
  const A = Array.from({ length: p }, () => new Array(p).fill(0)); const y = new Array(p).fill(0);
  for (const [hike, list] of by) {
    const w0 = weight(hike);
    if (!w0) continue;
    const W = list.reduce((s, r) => s + r.km, 0);
    const vs = list.map(vec); const ys = list.map((r) => Math.log(r.km / r.h));
    const mv = vs[0].map((_, j) => list.reduce((s, r, i) => s + r.km * vs[i][j], 0) / W);
    const my = list.reduce((s, r, i) => s + r.km * ys[i], 0) / W;
    list.forEach((r, i) => {
      const w = w0 * r.km;
      for (let j = 0; j < p; j++) { const dj = vs[i][j] - mv[j]; y[j] += w * dj * (ys[i] - my); for (let k = 0; k < p; k++) A[j][k] += w * dj * (vs[i][k] - mv[k]); }
    });
  }
  return solve(A, y).map(Math.exp);
}
const known = rows.filter((r) => r.kind < 3 && r.km >= 0.05);
let seed = 7;
const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
function report(name, use) {
  const best = within(use);
  const boots = Array.from({ length: 200 }, () => {
    const n = new Map();
    for (let i = 0; i < hikes.length; i++) { const k = Math.floor(random() * hikes.length); n.set(k, (n.get(k) ?? 0) + 1); }
    return within(use, (h) => n.get(h) ?? 0);
  });
  const range = (j) => { const v = boots.map((b) => b[j]).sort((a, b) => a - b); return `${f2(v[5])}-${f2(v[194])}`; };
  console.log(`${name}: footpath ${best[0].toFixed(3)} (${range(0)}), paved ${best[1].toFixed(3)} (${range(1)}) of the dirt road speed`);
  return best;
}
console.log('\nWithin the same hike and at the same slope (95 % range over hikes)');
const all = report('All slopes', known);
report('Flat, under 3 %', known.filter((r) => r.band === bandOf(0)));
report('3 to 7.5 %', known.filter((r) => [3, 5].includes(r.band)));
report('7.5 to 12 %', known.filter((r) => [2, 6].includes(r.band)));
report('Over 12 %', known.filter((r) => [0, 1, 7, 8].includes(r.band)));
const years = [...new Set(hikes.map((h) => h.year))].sort();
for (const [a, b] of [[0, 2021], [2022, 2023], [2024, 9999]]) if (years.some((y) => y >= a && y <= b)) report(`Years ${Math.max(a, years[0])}-${Math.min(b, years[years.length - 1])}`, known.filter((r) => hikes[r.hike].year >= a && hikes[r.hike].year <= b));
console.log('Slope bands against flat:', BANDS.slice(0, -1).map((b, i) => (i === bandOf(0) ? null : `${b}..${BANDS[i + 1]}: ${all[2 + (i > bandOf(0) ? i - 1 : i)].toFixed(2)}`)).filter(Boolean).join(', '));

// Factors against his own average mix (so that the flat speed keeps its meaning), and how well they plan the moving time.
// Slope as the app has it: exp(-0.04 x (slope - 7.5)). Unknown ways count with factor 1.
const known3 = rows.filter((r) => r.kind < 3);
const share = [0, 1, 2].map((k) => known3.filter((r) => r.kind === k).reduce((s, r) => s + r.slow, 0));
const raw = [all[0], 1, all[1]];
const norm = share.reduce((s, v, k) => s + v / raw[k], 0) / share.reduce((s, v) => s + v, 0);
const factor = raw.map((v) => v * norm);
console.log('\nFactors against the average mix:', KINDS.map((k, i) => `${k} ${factor[i].toFixed(3)}`).join(', '));
const median = (v) => { const s = [...v].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };
function check(name, f) {
  const per = hikes.map((_, i) => { const own = rows.filter((r) => r.hike === i); return { h: own.reduce((s, r) => s + r.h, 0), at1: own.reduce((s, r) => s + r.slow / (f[r.kind] ?? 1), 0), path: own.filter((r) => r.kind === 0).reduce((s, r) => s + r.km, 0) / own.reduce((s, r) => s + r.km, 0) }; }).filter((x) => x.h > 0);
  const speed = median(per.map((x) => x.at1 / x.h));
  const err = per.map((x) => ({ ...x, e: x.at1 / speed / x.h - 1 }));
  const mostly = (from, to) => { const v = err.filter((x) => x.path >= from && x.path < to).map((x) => x.e); return v.length ? `${(median(v) * 100).toFixed(1)} % (${v.length})` : '-'; };
  console.log(`${name}: flat speed ${speed.toFixed(2)} km/h, median error of moving time ${(median(err.map((x) => Math.abs(x.e))) * 100).toFixed(1)} %, bias by share of footpath: under 25 % ${mostly(0, 0.25)}, 25-50 % ${mostly(0.25, 0.5)}, over 50 % ${mostly(0.5, 1.01)}`);
}
check('Without kinds of way', [1, 1, 1]);
check('With kinds of way', factor);

// ---------- What the present values of the app would be from these files ----------

const abs = (list) => `${(median(list.map(Math.abs)) * 100).toFixed(1)} %`;
const sums = hikes.map((x, i) => { const own = rows.filter((r) => r.hike === i); return { h: own.reduce((s, r) => s + r.h, 0), by: RATES.map((_, j) => own.reduce((s, r) => s + r.by[j], 0)), ...x.total }; }).filter((x) => x.h > 0);
// The slope value that explains the speeds within the hikes best: least squares of ln(speed) at the mean slope of each row
const fits = RATES.map((rate) => {
  let e = 0;
  for (let hike = 0; hike < hikes.length; hike++) {
    const list = rows.filter((r) => r.hike === hike && r.km >= 0.05);
    if (!list.length) continue;
    const v = list.map((r) => Math.log(r.h / r.by[RATES.indexOf(rate)]));
    const w = list.reduce((s, r) => s + r.km, 0);
    const m = v.reduce((s, y, i) => s + y * list[i].km, 0) / w;
    e += v.reduce((s, y, i) => s + list[i].km * (y - m) ** 2, 0);
  }
  return e;
});
const j = fits.indexOf(Math.min(...fits));
const now = RATES.indexOf(0.04);
const speedAt = (k) => median(sums.map((x) => x.by[k] / x.h));
console.log('\nPresent values of the app: 4.8 km/h, slope 0.04, breaks 2.1 min/km + 9 min/100 m');
console.log(`Flat speed from these files with slope 0.04: ${speedAt(now).toFixed(2)} km/h; best slope value ${RATES[j]}, with flat speed ${speedAt(j).toFixed(2)} km/h`);
const planned = (x, v, k, a, b) => x.movingH * (x.by[k] / x.h) / v + (breakScale(x.movingH) * (x.km * a + (x.up / 100) * b)) / 60;
const errors = (v, k, a, b) => sums.map((x) => planned(x, v, k, a, b) / (x.movingH + x.breakH) - 1);
const show = (name, v, k, a, b) => { const e = errors(v, k, a, b); console.log(`${name}: median error of the total time ${abs(e)}, on average ${(median(e) * 100).toFixed(1)} % too ${median(e) < 0 ? 'short' : 'long'}`); };
let top = null;
for (let a = 0; a <= 8; a += 0.1) for (let b = 0; b <= 25; b += 0.5) {
  const e = errors(speedAt(j), j, a, b).reduce((s, x) => s + Math.abs(x), 0);
  if (!top || e < top.e - 1e-9) top = { e, a, b };
}
show('Present values', 4.8, now, 2.1, 9);
show(`Best values (${speedAt(j).toFixed(1)} km/h, slope ${RATES[j]}, breaks ${top.a.toFixed(1)} min/km + ${top.b.toFixed(1)} min/100 m)`, speedAt(j), j, top.a, top.b);
console.log(`Hikes over 4 moving hours: ${sums.filter((x) => x.movingH >= 4).length}; median break per moving hour ${Math.round(median(sums.map((x) => (60 * x.breakH) / x.movingH)))} min`);
