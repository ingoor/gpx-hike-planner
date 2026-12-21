// Share a plan (#58): as a GPX file that carries the plan's settings, or as a link.
// The file is a normal GPX (any map app shows the track); this app also reads the settings from it.
// The link carries the track and settings in the part after "#", which browsers never send to a server.

// A fixed name, not an address to open: it keeps the app's first address so that older plan files still open
export const PLAN_NS = 'https://ingoor.github.io/gpx-trail-analyzer/plan/1';
export const LINK_PREFIX = '#plan=';
export const LINK_MAX_CHARS = 30000; // longer links are thinned (fewer track points)

// This browser's own random id (#77). A shared plan carries the id of the browser that shared it,
// so the person who shared it opens it as their own plan, not read-only.
export function browserId() {
  try {
    let id = localStorage.getItem('browserId');
    if (!id) {
      id = (crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);
      localStorage.setItem('browserId', id);
    }
    return id;
  } catch {
    return null;
  }
}

const esc = (v) => String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// points: [{ lat, lon, elevation, segment }] in the file's own direction
// plan: { settings, dayEnds, water? } (water: { fetchedAt, points } as loaded from OpenStreetMap)
export function buildPlanFile({ name, points, plan }) {
  const out = [];
  out.push('<?xml version="1.0" encoding="UTF-8"?>');
  out.push(`<gpx version="1.1" creator="GPX Hike Planner" xmlns="http://www.topografix.com/GPX/1/1" xmlns:hp="${PLAN_NS}">`);
  out.push(`  <metadata><name>${esc(name)}</name><desc>Hike plan from GPX Hike Planner. Open this file there to see the whole plan.</desc>`);
  out.push(`    <extensions><hp:plan>${esc(JSON.stringify(plan))}</hp:plan></extensions></metadata>`);
  out.push(`  <trk><name>${esc(name)}</name>`);
  let seg = null;
  points.forEach((p) => {
    if (p.segment !== seg) {
      if (seg !== null) out.push('    </trkseg>');
      out.push('    <trkseg>');
      seg = p.segment;
    }
    out.push(`      <trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}"><ele>${p.elevation.toFixed(1)}</ele></trkpt>`);
  });
  if (seg !== null) out.push('    </trkseg>');
  out.push('  </trk>');
  out.push('</gpx>');
  return out.join('\n');
}

// The plan inside a GPX text, or null when it is an ordinary GPX
export function readPlanFile(gpxText) {
  if (!gpxText.includes(PLAN_NS)) return null;
  try {
    const doc = new DOMParser().parseFromString(gpxText, 'text/xml');
    const el = doc.getElementsByTagNameNS(PLAN_NS, 'plan')[0];
    const plan = el ? JSON.parse(el.textContent) : null;
    return plan && typeof plan.settings === 'object' ? plan : null;
  } catch {
    return null;
  }
}

// ---------- Links ----------

const toBase64Url = (bytes) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};
const fromBase64Url = (text) => {
  const s = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
};
const pipe = async (bytes, stream) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

// Keeps points at least minM metres apart (and every segment's first and last point)
function thin(points, minM) {
  if (minM <= 0) return points;
  const out = [];
  let last = null;
  points.forEach((p, i) => {
    const next = points[i + 1];
    const edge = !last || p.segment !== last.segment || !next || next.segment !== p.segment;
    const dLat = last ? (p.lat - last.lat) * 111320 : 0;
    const dLon = last ? (p.lon - last.lon) * 111320 * Math.cos((p.lat * Math.PI) / 180) : 0;
    if (edge || Math.hypot(dLat, dLon) >= minM) { out.push(p); last = p; }
  });
  return out;
}

async function encode(name, points, plan) {
  // Positions to 1e-5° (about 1 m), elevation to 0.1 m, each as the change from the point before
  const flat = [];
  const segs = [];
  let pa = 0; let po = 0; let pe = 0; let seg = null;
  points.forEach((p) => {
    if (p.segment !== seg) { segs.push(0); seg = p.segment; }
    segs[segs.length - 1] += 1;
    const a = Math.round(p.lat * 1e5); const o = Math.round(p.lon * 1e5); const e = Math.round(p.elevation * 10);
    flat.push(a - pa, o - po, e - pe);
    pa = a; po = o; pe = e;
  });
  const json = JSON.stringify({ v: 1, n: name, s: plan.settings, e: plan.dayEnds ?? [], g: segs, p: flat });
  return toBase64Url(await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw')));
}

// "https://…/#plan=…" for the plan; the track is thinned if the link would be too long.
// Returns { url, thinnedM } (thinnedM: 0, or the spacing in metres the track was thinned to)
export async function buildPlanLink({ base, name, points, plan }) {
  for (const minM of [0, 5, 10, 20, 40, 80, 160]) {
    const data = await encode(name, thin(points, minM), plan);
    if (data.length + LINK_PREFIX.length + base.length <= LINK_MAX_CHARS || minM === 160) {
      return { url: `${base}${LINK_PREFIX}${data}`, thinnedM: minM };
    }
  }
  return null;
}

// A location hash -> { name, gpxText } (a plan file), or null
export async function readPlanLink(hash) {
  if (!hash?.startsWith(LINK_PREFIX)) return null;
  try {
    const bytes = await pipe(fromBase64Url(hash.slice(LINK_PREFIX.length)), new DecompressionStream('deflate-raw'));
    const d = JSON.parse(new TextDecoder().decode(bytes));
    if (d.v !== 1 || !Array.isArray(d.p) || !Array.isArray(d.g)) return null;
    const points = [];
    let a = 0; let o = 0; let e = 0; let k = 0;
    d.g.forEach((count, segment) => {
      for (let i = 0; i < count; i++, k += 3) {
        a += d.p[k]; o += d.p[k + 1]; e += d.p[k + 2];
        points.push({ lat: a / 1e5, lon: o / 1e5, elevation: e / 10, segment });
      }
    });
    if (points.length < 2) return null;
    const name = String(d.n || 'Shared plan');
    return { name, gpxText: buildPlanFile({ name, points, plan: { settings: d.s ?? {}, dayEnds: d.e ?? [] } }) };
  } catch {
    return null;
  }
}

// A file name without characters that file systems refuse
export const safeFileName = (name) => String(name || 'plan').replace(/[\\/:*?"<>|]+/g, '').trim() || 'plan';
