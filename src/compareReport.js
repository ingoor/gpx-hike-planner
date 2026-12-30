// The pages of the comparison PDF, drawn as pictures: first all routes together, then a page for each one. Always light,
// also in dark mode. Never holds the body weight: a PDF is passed on (Ingo's rule for everything that is shared).
import { axisTicks, cautions, compareRows, indexFrom, judgeAll } from './compare.js';
import { buildTrailLines, clock24, computeFinish, formatDateTime, hm, slopeColor, waterL, SLOPE_LEGEND } from './trail.js';
import { drawMap, fitView, scaleBar } from './mapImage.js';
import { RESUPPLY_COLOR } from './resupply.js';
import { waterColor } from './water.js';

// A4 upright at 200 dots per inch: sharp on paper, and small enough to send
export const PAGE = { w: 1654, h: 2339 };
const M = 95; // margin
const CW = PAGE.w - 2 * M;
const BOTTOM = PAGE.h - 100; // the footer is below
const MAP_ALL = 600;
const MAP_ONE = 640;
const COLOR = { a: '#2563eb', b: '#ea580c', c: '#0f9d77' }; // as in compareParts.jsx
const INK = '#0f172a';
const TEXT = '#334155';
const SOFT = '#64748b';
const LINE = '#cbd5e1';
const GREEN = '#047857';
const SECTION = { climb: '#dc2626', descent: '#2563eb' };
const LEVEL = { Easy: ['#d1fae5', '#065f46'], Moderate: ['#fef3c7', '#92400e'], Hard: ['#fee2e2', '#991b1b'] };
const MAX_SECTIONS = 12;
export const COMMENT_MAX = 300;

const font = (size, bold) => `${bold ? 700 : 400} ${size}px system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", Arial, sans-serif`;
const isRtl = (text) => /^[^A-Za-z\u00C0-\u024F\u0370-\u052F]*[\u0590-\u08FF]/.test(text);

// ---------- What the first page says ----------
// The figures of the first page, out of all those of the Compare screen, in this order
export const FIRST_PAGE_ROWS = [
  'Distance', 'Ascent', 'Difficulty', 'Along roads', 'Quiet', 'Through towns', 'Extra length for “Wild route”', 'Walked twice', 'Steeper than 15 %', 'Hiking days', 'Total time', 'Temperature', 'Hottest moment, in the sun', 'Chance of rain',
  'Water needed', 'Water points', 'Longest stretch without a water point', 'Resupply points',
];
export function firstPageRows(sums, shared) {
  const rows = compareRows(sums, shared).filter((g) => g.title !== 'As recorded in the file').flatMap((g) => g.rows);
  const oneDay = Object.values(sums).every((s) => s.days === 1);
  return FIRST_PAGE_ROWS.map((label) => rows.find((r) => r.label === label)).filter((r) => r && !(oneDay && r.label === 'Hiking days'));
}

// The answer in words: { title, text }. keys: the points chosen on the Compare screen
export function verdictOf(sums, names, keys = []) {
  const result = judgeAll(sums, keys);
  const three = Object.keys(sums).length > 2;
  const { winner, total } = result;
  if (total === 0) return { winner, title: 'No clear difference', text: 'The routes are about the same on every point that was compared.' };
  if (!winner) return { winner, title: 'It is a tie', text: 'No route stands out alone. See the reasons for each route on its own page.' };
  return {
    winner,
    title: `${names[winner]} is the ${keys.length ? (three ? 'best' : 'better') : three ? 'easiest' : 'easier'} route`,
    text: `${three ? 'Best, or as good as the best,' : 'Better'} on ${total === 1 ? 'the one point' : `${result[winner].length} of the ${total} points`} where the routes clearly differ${keys.length ? ', counting only what matters most here' : ''}: ${result[winner].slice(0, 3).map((r) => r.replace(/ \(against [ABC]\)$/, '')).join('; ')}${result[winner].length > 3 ? '; and more' : ''}.`,
  };
}

// ---------- Drawing ----------
function newPage() {
  const canvas = document.createElement('canvas');
  canvas.width = PAGE.w;
  canvas.height = PAGE.h;
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, PAGE.w, PAGE.h);
  ctx.textBaseline = 'alphabetic';
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  return { canvas, ctx };
}

function cut(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  const chars = Array.from(text);
  let [lo, hi] = [0, chars.length];
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (ctx.measureText(`${chars.slice(0, mid).join('')}…`).width <= max) lo = mid; else hi = mid - 1; }
  return `${chars.slice(0, lo).join('').trimEnd()}…`;
}
// y: the base line. max: the width it may take, else it ends in …
function write(ctx, text, x, y, { size = 25, bold = false, color = TEXT, align = 'left', max = Infinity } = {}) {
  ctx.font = font(size, bold);
  ctx.fillStyle = color;
  ctx.textAlign = align;
  const shown = max === Infinity ? String(text) : cut(ctx, String(text), max);
  ctx.fillText(shown, x, y);
  return ctx.measureText(shown).width;
}

// Lines of at most `width` px; line breaks of the text are kept
export function wrapText(measure, text, width) {
  return String(text).split(/\r?\n/).flatMap((part) => {
    const lines = [];
    let line = '';
    part.split(/\s+/).filter(Boolean).forEach((word) => {
      const longer = line ? `${line} ${word}` : word;
      if (measure(longer) <= width) { line = longer; return; }
      if (line) lines.push(line);
      line = '';
      // A word that is longer than a line, such as a web address
      Array.from(word).forEach((ch) => { if (line && measure(line + ch) > width) { lines.push(line); line = ''; } line += ch; });
    });
    return [...lines, line];
  });
}
// Text over several lines; the last of maxLines ends in … when there is more. Returns the y below it
function paragraph(ctx, text, x, y, width, { size = 25, bold = false, color = TEXT, lineHeight = size * 1.36, maxLines = Infinity, rtl = false } = {}) {
  ctx.font = font(size, bold);
  const all = wrapText((t) => ctx.measureText(t).width, text, width);
  const lines = all.slice(0, maxLines);
  if (all.length > lines.length) lines[lines.length - 1] = cut(ctx, `${lines[lines.length - 1]} ${all[lines.length]}…`, width);
  ctx.direction = rtl ? 'rtl' : 'ltr';
  lines.forEach((line, i) => write(ctx, line, rtl ? x + width : x, y + size + i * lineHeight, { size, bold, color, align: rtl ? 'right' : 'left' }));
  ctx.direction = 'ltr';
  return y + lines.length * lineHeight;
}

function box(ctx, x, y, w, h, { fill, stroke, radius = 12 }) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, radius);
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = 2; ctx.stroke(); }
}
function disc(ctx, x, y, r, fill, text = '', edge = '#fff') {
  ctx.beginPath();
  ctx.arc(x, y, r, 0, 2 * Math.PI);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = edge;
  ctx.lineWidth = Math.max(2, r / 6);
  ctx.stroke();
  if (text) write(ctx, text, x, y + r * 0.38, { size: r * (text.length > 2 ? 0.85 : 1.1), bold: true, color: '#fff', align: 'center' });
}
function diamond(ctx, x, y, r, fill) {
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.lineTo(x + r, y); ctx.lineTo(x, y + r); ctx.lineTo(x - r, y); ctx.closePath();
  ctx.fillStyle = fill; ctx.fill();
  ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke();
}
const routeBadge = (ctx, side, x, y, r = 17) => disc(ctx, x, y, r, COLOR[side], side.toUpperCase());
function tick(ctx, x, y, color = GREEN) {
  ctx.beginPath();
  ctx.moveTo(x, y - 8); ctx.lineTo(x + 6, y - 1); ctx.lineTo(x + 18, y - 16);
  ctx.strokeStyle = color; ctx.lineWidth = 4; ctx.stroke();
}
function heading(ctx, text, y) {
  write(ctx, text, M, y + 28, { size: 29, bold: true, color: GREEN });
  return y + 44;
}
function line(ctx, coords, color, width) {
  if (coords.length < 2) return;
  ctx.beginPath();
  coords.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke();
}
// One list of points for each recorded segment, so gaps stay open
function segmentsOf(points) {
  const out = [];
  points.forEach((p, i) => { if (i === 0 || p.segment !== points[i - 1].segment) out.push([]); out[out.length - 1].push(p); });
  return out;
}

function footer(ctx, n, credit) {
  write(ctx, 'Made with Hike Planner. Times, water and weather are estimates: check conditions and water sources locally before you go.', M, PAGE.h - 66, { size: 19, color: SOFT, max: CW - 120 });
  write(ctx, credit, M, PAGE.h - 38, { size: 19, color: SOFT, max: CW - 120 });
  write(ctx, `Page ${n}`, PAGE.w - M, PAGE.h - 38, { size: 19, color: SOFT, align: 'right' });
}

// ---------- Maps ----------
// The frame, the scale and who made the map, around what `draw` puts on it
function mapPicture(ctx, map, y, draw) {
  const { view, canvas } = map;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(M, y, view.width, view.height, 12);
  ctx.clip();
  ctx.translate(M, y);
  ctx.drawImage(canvas, 0, 0);
  draw((p) => view.at(p.lat, p.lon));
  const bar = scaleBar(view.metresPerPx, 260);
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(16, view.height - 60, bar.px + 24, 46);
  write(ctx, bar.label, 28, view.height - 34, { size: 20, color: INK });
  line(ctx, [[28, view.height - 32], [28, view.height - 23], [28 + bar.px, view.height - 23], [28 + bar.px, view.height - 32]], INK, 3);
  ctx.font = font(17);
  const w = ctx.measureText(map.credit).width;
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(view.width - w - 24, view.height - 30, w + 24, 30);
  write(ctx, map.credit, view.width - 12, view.height - 9, { size: 17, color: TEXT, align: 'right' });
  ctx.restore();
  box(ctx, M, y, view.width, view.height, { stroke: LINE });
  return y + view.height;
}

// A place on each route where it is furthest from the others, for its letter. trails: { a: points, b, c? }
export function letterPlaces(trails) {
  const thin = (points, n) => { const step = Math.max(1, Math.floor(points.length / n)); return points.filter((_, i) => i % step === 0); };
  const few = Object.fromEntries(Object.entries(trails).map(([side, points]) => [side, thin(points, 300)]));
  return Object.fromEntries(Object.keys(trails).map((side) => {
    const others = Object.keys(trails).filter((o) => o !== side).flatMap((o) => few[o]);
    const cos = Math.cos((trails[side][0].lat * Math.PI) / 180);
    let best = { d: -1, p: trails[side][0] };
    few[side].forEach((p) => {
      let d = Infinity;
      others.forEach((q) => { d = Math.min(d, (p.lat - q.lat) ** 2 + ((p.lon - q.lon) * cos) ** 2); });
      if (d > best.d) best = { d, p };
    });
    return [side, best.p];
  }));
}

function mapOfAll(ctx, map, y, routes) {
  const sides = Object.keys(routes);
  const weights = sides.length > 2 ? [14, 9, 4] : [11, 4.5];
  return mapPicture(ctx, map, y, (at) => {
    const lines = sides.map((side) => segmentsOf(routes[side].analysis.points).map((seg) => seg.map(at)));
    lines.flat().forEach((l) => line(ctx, l, 'rgba(255,255,255,0.85)', weights[0] + 6));
    // Each next route is thinner, so a path they share shows every colour
    lines.forEach((segs, i) => segs.forEach((l) => line(ctx, l, COLOR[sides[i]], weights[i])));
    const places = letterPlaces(Object.fromEntries(sides.map((side) => [side, routes[side].analysis.points])));
    const taken = [];
    sides.forEach((side) => {
      const [x, y0] = at(places[side]);
      let x1 = x;
      while (taken.some(([u, v]) => Math.hypot(u - x1, v - y0) < 48)) x1 += 48;
      taken.push([x1, y0]);
      routeBadge(ctx, side, x1, y0, 24);
    });
    // Starts, once where the routes begin together
    const starts = [];
    sides.forEach((side) => {
      const [x, y0] = at(routes[side].analysis.points[0]);
      if (starts.some(([u, v]) => Math.hypot(u - x, v - y0) < 40)) return;
      starts.push([x, y0]);
      flag(ctx, x, y0, 'Start');
    });
  });
}
function flag(ctx, x, y, text) {
  disc(ctx, x, y, 11, INK);
  ctx.font = font(21, true);
  const w = ctx.measureText(text).width + 20;
  box(ctx, x + 16, y - 17, w, 34, { fill: 'rgba(255,255,255,0.92)', stroke: INK, radius: 8 });
  write(ctx, text, x + 26, y + 8, { size: 21, bold: true, color: INK });
}

function mapOfOne(ctx, map, y, r, sections) {
  const { points, slopes } = r.analysis;
  return mapPicture(ctx, map, y, (at) => {
    segmentsOf(points).forEach((seg) => line(ctx, seg.map(at), '#fff', 14));
    buildTrailLines(points, slopes).forEach(({ color, positions }) => line(ctx, positions.map(([lat, lon]) => map.view.at(lat, lon)), color, 8));
    r.resupply.points.forEach((p) => diamond(ctx, ...at(p), 12, RESUPPLY_COLOR[p.group] ?? SOFT));
    r.waterPoints.points.forEach((p) => disc(ctx, ...at(p), 9, waterColor(p)));
    // The bigger ones first; a badge that would cover another one is left out, its line in the table is there
    const taken = [];
    const free = ([x, y0]) => taken.every(([u, v]) => Math.hypot(u - x, v - y0) >= 40);
    const badge = (p, text, color) => { const c = at(p); if (!p || !free(c)) return; taken.push(c); disc(ctx, ...c, 20, color, text); };
    const [first, last] = [points[0], points[points.length - 1]];
    const [s, f] = [at(first), at(last)];
    taken.push(s, f);
    if (r.dayPlan.legs.length > 1) r.dayPlan.legs.slice(1).forEach((d) => badge(points[d.fromIndex], String(d.day), '#475569'));
    [...sections].sort((a, b) => Math.abs(b.heightM) - Math.abs(a.heightM)).forEach((x) => badge(points[x.fromIndex], x.id, SECTION[x.kind]));
    if (Math.hypot(s[0] - f[0], s[1] - f[1]) < 60) flag(ctx, ...s, 'Start and finish');
    else { flag(ctx, ...f, 'Finish'); flag(ctx, ...s, 'Start'); }
  });
}

// ---------- Elevation graph ----------
const MAX_POINTS = 1500;
// lines: [{ points, slopes (then coloured by slope), color }]; under(sx, area), over(sx, sy): more to draw behind and on it
function profile(ctx, y, height, lines, { under, over } = {}) {
  const area = { l: M + 74, r: PAGE.w - M - 8, t: y + 14, b: y + height - 56 };
  let [lo, hi, maxX] = [Infinity, -Infinity, 0];
  lines.forEach(({ points }) => points.forEach((p) => { lo = Math.min(lo, p.elevation); hi = Math.max(hi, p.elevation); maxX = Math.max(maxX, p.distance); }));
  const room = Math.max(10, (hi - lo) * 0.08);
  lo -= room; hi += room;
  const sx = (km) => area.l + (km / (maxX || 1)) * (area.r - area.l);
  const sy = (m) => area.t + (1 - (m - lo) / (hi - lo)) * (area.b - area.t);
  under?.(sx, area);
  axisTicks(lo, hi, 5).forEach((v) => {
    line(ctx, [[area.l, sy(v)], [area.r, sy(v)]], '#e2e8f0', 2);
    write(ctx, `${v}`, area.l - 12, sy(v) + 7, { size: 20, color: SOFT, align: 'right' });
  });
  axisTicks(0, maxX, 10).forEach((v) => write(ctx, `${v}`, sx(v), area.b + 28, { size: 20, color: SOFT, align: 'center' }));
  write(ctx, 'Elevation in m, distance in km', area.r, y + height - 4, { size: 20, color: SOFT, align: 'right' });
  lines.forEach(({ points, slopes, color }) => {
    const step = Math.max(1, Math.floor(points.length / MAX_POINTS));
    segmentsOf(points.map((p, i) => ({ ...p, i }))).forEach((seg) => {
      const few = seg.filter((_, k) => k % step === 0 || k === seg.length - 1);
      if (!slopes) { line(ctx, few.map((p) => [sx(p.distance), sy(p.elevation)]), color, 5); return; }
      few.slice(1).forEach((p, k) => line(ctx, [[sx(few[k].distance), sy(few[k].elevation)], [sx(p.distance), sy(p.elevation)]], slopeColor(slopes[few[k].i] ?? 0), 6));
    });
  });
  over?.(sx, sy, area);
  return y + height;
}

// ---------- Tables ----------
// cols: [{ title, w (share of the width), align }]; rows: [[text or { text, color, bold }]]. next(y): goes on at the top of a new page
function table(ctx0, y0, cols, rows, { x = M, width = CW, size = 22, rowH = 36, next } = {}) {
  let [ctx, y] = [ctx0, y0];
  const all = cols.reduce((t, c) => t + c.w, 0);
  const lefts = cols.map((_, i) => x + (cols.slice(0, i).reduce((t, c) => t + c.w, 0) / all) * width);
  const put = (i, cell, base, style = {}) => {
    const w = (cols[i].w / all) * width - 14;
    const { text, ...own } = typeof cell === 'object' && cell ? cell : { text: cell };
    write(ctx, text ?? '–', cols[i].align === 'right' ? lefts[i] + w : lefts[i], base, { size, ...style, ...own, align: cols[i].align ?? 'left', max: w });
  };
  const head = () => {
    cols.forEach((c, i) => put(i, c.title, y + rowH - 11, { bold: true, color: SOFT, size: size - 2 }));
    y += rowH;
    line(ctx, [[x, y], [x + width, y]], '#94a3b8', 2);
  };
  head();
  rows.forEach((row, k) => {
    if (next && y + rowH > BOTTOM) { ({ ctx, y } = next()); head(); }
    if (k % 2) { ctx.fillStyle = '#f8fafc'; ctx.fillRect(x, y + 1, width, rowH - 1); }
    row.forEach((cell, i) => put(i, cell, y + rowH - 11));
    y += rowH;
  });
  return { ctx, y };
}

// ---------- Page 1: all routes ----------
function pageOfAll({ routes, sums, shared, names, keys, settingsDiffer, made, map, credit, weatherNote }, { title, comment }) {
  const { canvas, ctx } = newPage();
  const sides = Object.keys(routes);
  write(ctx, 'Hike Planner · Route comparison', M, 92, { size: 24, bold: true, color: GREEN });
  write(ctx, `Made ${formatDateTime(made)}`, PAGE.w - M, 92, { size: 21, color: SOFT, align: 'right' });
  write(ctx, title, M, 150, { size: 46, bold: true, color: INK, max: CW });
  line(ctx, [[M, 172], [PAGE.w - M, 172]], '#059669', 4);
  let y = 190;

  const words = comment.trim();
  if (words) {
    ctx.font = font(27);
    const bottom = y + 28 + Math.min(4, wrapText((t) => ctx.measureText(t).width, words, CW - 60).length) * 37;
    box(ctx, M, y, CW, bottom - y, { fill: '#ecfdf5', radius: 10 });
    ctx.fillStyle = '#059669';
    ctx.fillRect(M, y, 8, bottom - y);
    paragraph(ctx, words, M + 34, y + 12, CW - 60, { size: 27, lineHeight: 37, color: INK, maxLines: 4, rtl: isRtl(words) });
    y = bottom + 14;
  }

  const verdict = verdictOf(sums, names, keys);
  if (verdict.winner) routeBadge(ctx, verdict.winner, M + 20, y + 25, 20);
  write(ctx, verdict.title, M + (verdict.winner ? 54 : 0), y + 36, { size: 33, bold: true, color: INK, max: CW - 60 });
  y = paragraph(ctx, verdict.text, M, y + 48, CW, { size: 23, maxLines: 2 }) + 14;
  y = mapOfAll(ctx, map, y, routes) + 18;

  // The table first, from the bottom up: the graph takes the room that is left
  const rows = firstPageRows(sums, shared);
  const starts = sides.map((side) => routes[side].dayPlan.legs[0]?.start ?? null);
  const together = starts.every((d) => d && d.getTime() === starts[0]?.getTime());
  const rowH = 37;
  const notes = [
    together ? `Start of every route: ${formatDateTime(starts[0])}.` : '',
    settingsDiffer ? 'The plans have different settings, such as start, pack or speed, so part of the differences comes from that.' : '',
    weatherNote,
  ].filter(Boolean).join(' ');
  ctx.font = font(20);
  const noteLines = Math.min(2, wrapText((t) => ctx.measureText(t).width, notes, CW).length);
  const extra = together ? 0 : 1; // a row with the start of each route
  const tableTop = BOTTOM - 14 - noteLines * 27 - (rows.length + extra) * rowH - 52;

  // The legend of the graph is the head of the table below it
  y = heading(ctx, 'Elevation', y);
  profile(ctx, y, tableTop - y - 12, sides.map((side) => ({ points: routes[side].analysis.points, color: COLOR[side] })));

  const labelW = CW * (sides.length > 2 ? 0.34 : 0.4);
  const colW = (CW - labelW) / sides.length;
  const left = (i) => M + labelW + i * colW;
  y = tableTop;
  sides.forEach((side, i) => {
    routeBadge(ctx, side, left(i) + 17, y + 24);
    write(ctx, names[side], left(i) + 44, y + 33, { size: 25, bold: true, color: INK, max: colW - 56 });
  });
  y += 50;
  line(ctx, [[M, y], [PAGE.w - M, y]], '#94a3b8', 2);
  const row = (label, cell) => {
    write(ctx, label, M, y + 27, { size: 23, max: labelW - 16 });
    sides.forEach((side, i) => cell(side, left(i)));
    y += rowH;
    line(ctx, [[M, y], [PAGE.w - M, y]], '#e2e8f0', 1.5);
  };
  if (extra) row('Start', (side, x) => { const d = starts[sides.indexOf(side)]; write(ctx, d ? formatDateTime(d) : '–', x, y + 27, { size: 23, max: colW - 16 }); });
  rows.forEach((r) => row(r.label, (side, x) => {
    const best = r.better.includes(side);
    if (best) box(ctx, x - 10, y + 4, colW - 8, rowH - 7, { fill: '#d1fae5', radius: 8 });
    let w;
    if (r.badge && LEVEL[r[side]]) {
      ctx.font = font(21, true);
      w = ctx.measureText(r[side]).width + 28;
      if (!best) box(ctx, x - 4, y + 5, w, rowH - 9, { fill: LEVEL[r[side]][0], radius: 14 });
      write(ctx, r[side], best ? x : x + 10, y + 27, { size: best ? 23 : 21, bold: true, color: best ? INK : LEVEL[r[side]][1] });
      if (best) w = ctx.measureText(r[side]).width;
    } else w = write(ctx, r[side], x, y + 27, { size: 23, bold: best, color: best ? INK : TEXT, max: colW - 50 });
    if (best) tick(ctx, x + w + 12, y + 27);
  }));
  paragraph(ctx, notes, M, y + 6, CW, { size: 20, color: SOFT, lineHeight: 27, maxLines: 2 });
  footer(ctx, 1, credit);
  return canvas;
}

// ---------- A page for each route ----------
// Only weather of the plan as it is now, like routeSummary in compare.js
const weatherOf = (r, d) => (r.dayWeather.status === 'ok' ? r.dayWeather.days.find((w) => w.day === d.day && !w.error && w.start.getTime() === d.start.getTime() && w.hours === d.hours) : null);
const deg = (v) => (Number.isFinite(v) ? v.toFixed(0) : '–');
const placeText = (p, kind) => `${kind}${p.name ? ` (${p.name})` : ''}`;

function pagesOfOne(data, side, map, firstNo) {
  const { routes, sums, names, keys, credit } = data;
  const r = routes[side];
  const s = sums[side];
  const { legs } = r.dayPlan;
  const several = legs.length > 1;
  const pages = [];
  const begin = (more) => {
    const { canvas, ctx } = newPage();
    pages.push(canvas);
    footer(ctx, firstNo + pages.length - 1, credit);
    routeBadge(ctx, side, M + 24, 84, 24);
    write(ctx, names[side], M + 62, 98, { size: 40, bold: true, color: INK, max: CW - 340 });
    write(ctx, `Route ${side.toUpperCase()} of ${Object.keys(routes).length}${more ? ', continued' : ''}`, PAGE.w - M, 96, { size: 23, color: SOFT, align: 'right' });
    line(ctx, [[M, 122], [PAGE.w - M, 122]], COLOR[side], 4);
    return { ctx, y: 140 };
  };
  let { ctx, y } = begin(false);
  // Goes to a new page when less than `need` px are left
  const ensure = (need) => { if (y + need > BOTTOM) ({ ctx, y } = begin(true)); };
  const next = () => begin(true);

  const stats = [
    ['Distance', `${s.km.toFixed(1)} km`], ['Ascent / descent', `${Math.round(s.ascent)} / ${Math.round(s.descent)} m`], ['Total time', hm(s.minutes)], ['Difficulty', s.difficulty],
    ['Start', legs[0] ? formatDateTime(legs[0].start) : '–'], ['Finish', s.finish && legs.length ? formatDateTime(s.finish) : '–'], ['Highest point', `${Math.round(s.maxElevation)} m`], ['Water per person', s.water ? waterL(s.water.perPerson) : '–'],
  ];
  const cell = (CW - 3 * 14) / 4;
  stats.forEach(([label, value], i) => {
    const [x, top] = [M + (i % 4) * (cell + 14), y + Math.floor(i / 4) * 84];
    box(ctx, x, top, cell, 72, { fill: '#f8fafc', stroke: '#e2e8f0', radius: 10 });
    write(ctx, label, x + 14, top + 26, { size: 18, color: SOFT });
    write(ctx, value, x + 14, top + 57, { size: 25, bold: true, color: INK, max: cell - 28 });
  });
  y += 176;

  // For and against
  const good = judgeAll(sums, keys)[side];
  const warn = cautions(s);
  if (good.length) y = paragraph(ctx, `Good: ${good.join('. ')}.`, M, y, CW, { size: 23, color: GREEN, maxLines: 3 }) + 4;
  if (warn.length) y = paragraph(ctx, `Note: ${warn.join(' ')}`, M, y, CW, { size: 23, color: '#92400e', maxLines: 3 }) + 4;
  y += 8;

  const everySection = [...r.keySections.climbs, ...r.keySections.descents];
  const kept = new Set([...everySection].sort((a, b) => Math.abs(b.heightM) - Math.abs(a.heightM)).slice(0, MAX_SECTIONS));
  const sections = everySection.filter((x) => kept.has(x)).sort((a, b) => a.fromKm - b.fromKm);
  y = mapOfOne(ctx, map, y, r, sections) + 8;
  let x = M;
  const legend = (mark, text) => { mark(x + 10); x += 28 + write(ctx, text, x + 28, y + 23, { size: 19, color: SOFT }) + 26; };
  SLOPE_LEGEND.forEach(([color, label]) => legend((cx) => { ctx.fillStyle = color; ctx.fillRect(cx - 10, y + 10, 22, 12); }, label.replace(/^.*\((.*)\)$/, '$1').replace('%', ' %')));
  legend((cx) => disc(ctx, cx, y + 16, 9, '#0284c7'), 'Water');
  legend((cx) => diamond(ctx, cx, y + 16, 11, SOFT), 'Resupply');
  if (sections.length) legend((cx) => disc(ctx, cx, y + 16, 13, SECTION.climb, 'C'), 'Climb');
  if (sections.some((q) => q.kind === 'descent')) legend((cx) => disc(ctx, cx, y + 16, 13, SECTION.descent, 'D'), 'Descent');
  if (several) legend((cx) => disc(ctx, cx, y + 16, 13, '#475569', '2'), 'Start of a day');
  y += 36;

  const { points, slopes } = r.analysis;
  y = profile(ctx, y, 300, [{ points, slopes }], {
    under: (sx, area) => {
      if (several) {
        legs.forEach((d, i) => {
          const [l, w] = [sx(d.fromKm), sx(d.toKm) - sx(d.fromKm)];
          if (i % 2) { ctx.fillStyle = '#eef2f7'; ctx.fillRect(l, area.t, w, area.b - area.t); }
          write(ctx, w > 90 ? `Day ${d.day}` : `${d.day}`, l + 6, area.b - 8, { size: 19, color: SOFT });
        });
      }
    },
    over: (sx, sy, area) => {
      const marks = [];
      [...sections].sort((a, b) => Math.abs(b.heightM) - Math.abs(a.heightM)).forEach((q) => {
        const cx = sx((q.fromKm + q.toKm) / 2);
        if (marks.some((m) => Math.abs(m - cx) < 34)) return;
        marks.push(cx);
        disc(ctx, cx, area.t + 14, 15, SECTION[q.kind], q.id);
      });
      const onLine = (p) => [sx(p.atKm), sy(points[indexFrom(points.map((q) => q.distance), p.atKm)].elevation)];
      r.resupply.points.forEach((p) => diamond(ctx, ...onLine(p), 9, RESUPPLY_COLOR[p.group] ?? SOFT));
      r.waterPoints.points.forEach((p) => disc(ctx, ...onLine(p), 7, waterColor(p)));
    },
  }) + 14;

  if (legs.length) {
    ensure(44 + 36 * 2);
    y = heading(ctx, several ? 'The days' : 'The day', y);
    ({ ctx, y } = table(ctx, y, [
      { title: 'Day', w: 13 }, { title: 'Distance', w: 9 }, { title: 'Up / down', w: 13 }, { title: 'Time', w: 11 }, { title: 'Start to finish', w: 13 }, { title: 'Sunset', w: 7 }, { title: 'Temperature', w: 11 }, { title: 'Rain', w: 13 }, { title: 'Water', w: 6 },
    ], legs.map((d, i) => {
      const wx = weatherOf(r, d)?.summary;
      const sun = r.daylight[i]?.sunset;
      return [
        `${several ? `${d.day}: ` : ''}${d.start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`, `${d.distance.toFixed(1)} km`, `${Math.round(d.ascent)} / ${Math.round(d.descent)} m`,
        hm(Math.round(d.hours * 60)), `${clock24(d.start)} to ${clock24(computeFinish(d.start, d.hours))}`, sun ? clock24(sun) : '–',
        wx ? `${deg(wx.minTemp)} to ${deg(wx.maxTemp)} °C` : '–', wx ? [Number.isFinite(wx.rainChance) && `${Math.round(wx.rainChance)} %`, Number.isFinite(wx.precip) && `${wx.precip.toFixed(1)} mm`].filter(Boolean).join(', ') || '–' : '–',
        r.dayWater[i] ? waterL(r.dayWater[i].perPerson) : '–',
      ];
    }), { next }));
    y += 16;
  }

  if (sections.length) {
    ensure(44 + 36 * 3);
    y = heading(ctx, 'Main climbs (C) and descents (D)', y);
    ({ ctx, y } = table(ctx, y, [{ title: '', w: 6 }, { title: several ? 'Day' : '', w: several ? 6 : 1 }, { title: 'From km to km', w: 18 }, { title: 'Length', w: 12 }, { title: 'Height', w: 12 }, { title: 'Average', w: 12 }, { title: 'Steepest', w: 12 }],
      sections.map((q) => [
        { text: q.id, bold: true, color: SECTION[q.kind] }, several ? String(q.day) : '', `${q.fromKm.toFixed(1)} to ${q.toKm.toFixed(1)}`, `${q.lengthKm.toFixed(1)} km`,
        `${q.kind === 'climb' ? '+' : '−'}${Math.round(Math.abs(q.heightM))} m`, `${Math.abs(q.avgSlope).toFixed(0)} %`, `${Math.abs(q.maxSlope).toFixed(0)} %`,
      ]), { next }));
    y += 16;
  }

  // Water and resupply beside each other, as many as fit on this page
  const listsOf = [['Water points', r.waterPoints, (p) => placeText(p, p.type), (p) => (p.drinkable === false ? 'not drinkable' : p.confidence ?? '')], ['Resupply points', r.resupply, (p) => placeText(p, p.kind), (p) => p.confidence ?? '']];
  const longest = Math.max(...listsOf.map(([, l]) => l.points.length));
  ensure(44 + 36 * (Math.min(longest, 6) + 2));
  const rowsFit = Math.floor((BOTTOM - y - 44 - 36) / 34) - 1;
  const half = (CW - 40) / 2;
  listsOf.forEach(([title, list, name, sure], i) => {
    const lx = M + i * (half + 40);
    write(ctx, title, lx, y + 28, { size: 29, bold: true, color: GREEN });
    if (list.status !== 'ok' || !list.points.length) { write(ctx, list.status === 'ok' ? 'None found near the route.' : 'Not loaded.', lx, y + 72, { size: 22, color: SOFT }); return; }
    const near = [...list.points].sort((p, q) => p.atKm - q.atKm);
    const end = table(ctx, y + 44, [{ title: 'km', w: 9 }, { title: 'What', w: 50 }, { title: 'Off route', w: 16 }, { title: 'Sure?', w: 21 }],
      near.slice(0, rowsFit).map((p) => [p.atKm.toFixed(1), name(p), `${Math.round(p.offTrailM)} m`, sure(p)]), { x: lx, width: half, size: 21, rowH: 34 });
    if (near.length > rowsFit) write(ctx, `and ${near.length - rowsFit} more`, lx, end.y + 26, { size: 21, color: SOFT });
  });
  return pages;
}

// ---------- All pages ----------
// data: { routes: { a, b, c? }, sums, shared, names, keys, settingsDiffer, made }. layer: { url, maxZoom, credit }
// Loads the maps, and returns { missing, total (map tiles), first({ title, comment }) -> canvas, rest() -> [canvas] }
export async function prepareReport(input, layer, signal) {
  const sides = Object.keys(input.routes);
  const pointsOf = (side) => input.routes[side].analysis.points;
  const mapFor = async (points, height) => {
    const view = fitView(points, CW, height, { maxZoom: layer.maxZoom });
    return { view, credit: layer.credit, ...(await drawMap(view, layer.url, signal)) };
  };
  const [all, ...each] = await Promise.all([mapFor(sides.flatMap(pointsOf), MAP_ALL), ...sides.map((side) => mapFor(pointsOf(side), MAP_ONE))]);
  signal?.throwIfAborted();
  const weather = sides.flatMap((side) => (input.routes[side].dayWeather.status === 'ok' ? input.routes[side].dayWeather.days.filter((d) => d.weather) : []));
  const loadedAt = Math.min(...weather.map((d) => d.weather.at ?? 0));
  const weatherNote = !weather.length ? 'The weather was not loaded.'
    : `Weather${loadedAt > 0 ? ` as of ${formatDateTime(new Date(loadedAt))}` : ''}${weather.some((d) => d.weather.source === 'history') ? ', partly what is typical for the season and not a forecast' : ''}: look again shortly before you go.`;
  const data = { ...input, map: all, weatherNote, credit: 'Map data: © OpenStreetMap contributors, openstreetmap.org/copyright. Weather: Open-Meteo.com.' };
  return {
    missing: [all, ...each].reduce((t, m) => t + m.missing, 0),
    total: [all, ...each].reduce((t, m) => t + m.total, 0),
    first: (words) => pageOfAll(data, words),
    rest: () => { const pages = []; sides.forEach((side, i) => pages.push(...pagesOfOne(data, side, each[i], pages.length + 2))); return pages; },
  };
}
