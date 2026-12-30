// A measuring tape on the map. Phone: two fingers held still, or a short tap with two; two fingers that move zoom as usual.
// PC: the ruler button (`on`), then two clicks, or a drag from one point to the other.
// The tape stays until the map is touched or clicked again.
import { useEffect, useEffectEvent, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { heightAt, loadHeights, onlineHeights } from './elevation.js';
import { lengthText, measure, placeLabels } from './measure.js';

const HOLD_MS = 300;
const STILL_PX = 10; // two fingers that move less than this are not zooming
const FINGER_PX = 24; // how near to the trail an end counts as on it
const MOUSE_PX = 12;
const DRAG_PX = 6;
const NO_POINTS = [];
const QUIET = ['mousedown', 'touchstart', 'click', 'dblclick', 'mousemove', 'mouseover'];
const END = { w: 62, h: 24 };
const LINE_H = 17;

const keyOf = (p) => `${p.lat.toFixed(5)},${p.lon.toFixed(5)}`;

// Heights of places off the trail, from the same source as planned routes: a number, null while loading, undefined when not known
function useGround(places) {
  const [slow, setSlow] = useState({}); // key -> height from the slower service, or undefined when there is none
  const [, setLoaded] = useState(0);
  const known = places.map((p) => heightAt(p.lat, p.lon) ?? (keyOf(p) in slow ? slow[keyOf(p)] : null));
  const missing = places.filter((_, i) => known[i] === null);
  const wanted = missing.map(keyOf).join(' ');
  const load = useEffectEvent(async (signal) => {
    const ok = await loadHeights(missing.map((p) => [p.lat, p.lon, p.lat, p.lon]), signal).catch(() => false);
    if (ok && missing.every((p) => heightAt(p.lat, p.lon) !== null)) { setLoaded((n) => n + 1); return; }
    const heights = await onlineHeights(missing, signal).catch(() => []);
    if (!signal.aborted) setSlow((old) => ({ ...old, ...Object.fromEntries(missing.map((p, i) => [keyOf(p), Number.isFinite(heights[i]) ? heights[i] : undefined])) }));
  });
  useEffect(() => {
    if (!wanted) return undefined;
    const stop = new AbortController();
    const timer = setTimeout(() => load(stop.signal), 150); // not for every place a finger passes
    return () => { clearTimeout(timer); stop.abort(); };
  }, [wanted]);
  return known;
}

// points: of the trail or route on the map; heights: whether their elevations are known. range: see measure().
// off: another tool has the map. onDone: the ruler has finished. onMeasure gets [{ km, elevation }] of the ends on the trail, or null
export function Measure({ points = NO_POINTS, heights, range, on, off, onDone, onMeasure }) {
  const map = useMap();
  const [tape, setTape] = useState(null); // { a, b (null: not set yet), touch }
  const [, redraw] = useState(0);
  const [zooming, setZooming] = useState(false);
  useMapEvents({
    move: () => { if (tape) redraw((n) => n + 1); },
    resize: () => redraw((n) => n + 1),
    zoomstart: () => setZooming(true),
    zoomend: () => setZooming(false),
  });
  const [shownFor, setShownFor] = useState(points);
  if (shownFor !== points) { setShownFor(points); setTape(null); } // another route

  // Where on the map, in its pixels. The app can be drawn turned by a quarter (iPhone landscape), which Leaflet does not know
  const pixelOf = (e) => {
    const box = map.getContainer();
    const r = box.getBoundingClientRect();
    const turned = box.closest('.force-landscape') && window.matchMedia('(orientation: portrait)').matches;
    return turned ? L.point(e.clientY - r.top, r.right - e.clientX) : L.point(e.clientX - r.left, e.clientY - r.top);
  };
  const placeOf = (px, near) => {
    const at = map.containerPointToLatLng(px);
    return { lat: at.lat, lon: at.lng, m: map.distance(at, map.containerPointToLatLng(px.add([near, 0]))) };
  };
  const put = useEffectEvent((a, b, touch) => {
    const near = touch ? FINGER_PX : MOUSE_PX;
    setTape({ a: placeOf(pixelOf(a), near), b: b && placeOf(pixelOf(b), near), touch });
  });
  const putSecond = useEffectEvent((e) => setTape((t) => t && { ...t, b: placeOf(pixelOf(e), MOUSE_PX) }));
  const shown = useEffectEvent(() => Boolean(tape));
  const free = useEffectEvent(() => !off);
  const ruler = useEffectEvent(() => on);
  const done = useEffectEvent(() => onDone());

  // Two fingers, and letting go of the tape
  useEffect(() => {
    const box = map.getContainer();
    const onMap = (target) => box.contains(target) && !target.closest?.('.leaflet-control, .leaflet-popup');
    let two = null; // { from: [touch, touch], timer (null: measuring) }
    let skipClick = false; // the click of the touch that only took the tape away, or that ended it
    const spot = (t) => ({ id: t.identifier, clientX: t.clientX, clientY: t.clientY });
    const letGo = () => { clearTimeout(two?.timer); two = null; };
    const both = (e) => two.from.map((f) => [...e.touches].find((t) => t.identifier === f.id));
    const start = (e) => {
      skipClick = false;
      const touches = [...e.touches];
      if (!touches.every((t) => onMap(t.target))) { letGo(); return; }
      if (shown() && !(two && two.timer === null) && !ruler()) { setTape(null); skipClick = true; }
      if (touches.length !== 2 || !free()) { letGo(); return; }
      const from = touches.map(spot);
      two = { from, timer: setTimeout(() => { if (two) { two.timer = null; put(...from, true); } }, HOLD_MS) };
    };
    // Before the map sees it, which would zoom at the smallest movement
    const move = (e) => {
      if (!two) return;
      const now = both(e);
      if (now.length !== 2 || now.includes(undefined)) return;
      if (two.timer !== null && now.some((t, i) => Math.hypot(t.clientX - two.from[i].clientX, t.clientY - two.from[i].clientY) > STILL_PX)) { letGo(); return; }
      e.stopImmediatePropagation();
      if (e.cancelable) e.preventDefault();
      if (two.timer === null) put(...now.map(spot), true);
    };
    const end = (e) => {
      if (!two) return;
      if (two.timer !== null && e.type === 'touchend') put(...two.from, true); // a short tap with two fingers
      skipClick = true;
      if (ruler()) done();
      letGo();
    };
    const press = (e) => {
      if (e.pointerType === 'touch') return;
      skipClick = false;
      if (shown() && !ruler() && onMap(e.target)) { setTape(null); skipClick = true; }
    };
    const click = (e) => { if (skipClick && onMap(e.target)) { skipClick = false; e.stopPropagation(); } };
    const early = { capture: true, passive: false };
    window.addEventListener('touchstart', start, early);
    window.addEventListener('touchmove', move, early);
    window.addEventListener('touchend', end, early);
    window.addEventListener('touchcancel', end, early);
    window.addEventListener('pointerdown', press, true);
    window.addEventListener('click', click, true);
    return () => {
      letGo();
      window.removeEventListener('touchstart', start, early);
      window.removeEventListener('touchmove', move, early);
      window.removeEventListener('touchend', end, early);
      window.removeEventListener('touchcancel', end, early);
      window.removeEventListener('pointerdown', press, true);
      window.removeEventListener('click', click, true);
    };
  }, [map]);

  // The ruler: two clicks, or one drag
  useEffect(() => {
    if (!on) return undefined;
    const box = map.getContainer();
    const onMap = (e) => !e.target.closest('.leaflet-control, .leaflet-popup');
    let from = null; // where the first point was pressed
    let second = false;
    let ended = false;
    setTape(null);
    map.fire('mouseout'); // the point of the trail under the mouse, with its label
    const hush = (e) => { if (onMap(e) && !(e.touches?.length > 1)) e.stopPropagation(); };
    const down = (e) => {
      if (!onMap(e) || e.button || !e.isPrimary || ended) return;
      if (from) { second = true; putSecond(e); return; }
      from = { x: e.clientX, y: e.clientY };
      put(e, null, false);
    };
    const move = (e) => { if (from && !ended && e.isPrimary && (second || Math.hypot(e.clientX - from.x, e.clientY - from.y) > DRAG_PX)) { putSecond(e); } };
    const up = (e) => {
      if (!from || ended || !e.isPrimary || e.button) return;
      if (!second && Math.hypot(e.clientX - from.x, e.clientY - from.y) <= DRAG_PX) return; // now the second click
      ended = true;
      done();
    };
    box.classList.add('measuring');
    QUIET.forEach((x) => box.addEventListener(x, hush, true));
    box.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    return () => {
      box.classList.remove('measuring');
      // The click that belongs to letting go comes right after, and must not set a point
      setTimeout(() => QUIET.forEach((x) => box.removeEventListener(x, hush, true)), 300);
      box.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (!ended) setTape((t) => (t?.touch ? t : null)); // stopped halfway
    };
  }, [map, on]);

  const active = on || Boolean(tape);
  useEffect(() => {
    if (!active) return undefined;
    // Before the map screen leaves its full size for it
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); setTape(null); done(); } };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [active]);

  const found = useMemo(() => tape && measure(points, tape.a, tape.b ?? tape.a, range), [points, tape, range]);
  const ends = found ? (tape.b ? found.ends : found.ends.slice(0, 1)) : NO_POINTS;
  const onTrail = (p) => heights && p.km !== undefined;
  const offTrail = ends.filter((p) => !onTrail(p));
  const ground = useGround(offTrail);
  const report = useEffectEvent(() => { const list = ends.filter(onTrail).map(({ km, elevation }) => ({ km, elevation })); onMeasure?.(list.length ? list : null); });
  useEffect(() => { report(); }, [found, heights]);
  useEffect(() => () => onMeasure?.(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  if (!found || zooming) return null;
  const level = ends.map((p) => (onTrail(p) ? p.elevation : ground[offTrail.indexOf(p)]));
  const heightText = (h) => (h === null ? '…' : h === undefined ? 'no height' : `${Math.round(h)} m`);
  const px = ends.map((p) => map.latLngToContainerPoint([p.lat, p.lon]));
  const { x: w, y: h } = map.getSize();
  const [a, b] = px;
  const steep = heights ? found.trail?.steep : null;
  // Away from the trail the ground between is not known, so there is a slope, but no difficulty
  const direct = !found.trail && level.every(Number.isFinite) && found.straightKm > 0.001 ? Math.abs(level[0] - level[1]) / found.straightKm / 10 : null;
  const rows = b ? [
    found.trail && ['trail', lengthText(found.trail.km), 'along the trail'],
    found.trail && heights && ['climb', `↑ ${Math.round(found.trail.up)} m · ↓ ${Math.round(found.trail.down)} m`, 'on the way'],
    steep && ['steep', <><span className="mr-1 inline-block h-2.5 w-2.5 rounded-full" style={{ background: steep.color }} />{steep.level}</>, `${Math.round(steep.average)} % slope, up to ${Math.round(steep.steepest)} %`],
    ['line', lengthText(found.straightKm), 'straight line'],
    level.every(Number.isFinite) && ['height', `${Math.abs(Math.round(level[0]) - Math.round(level[1]))} m`, 'height difference'],
    direct !== null && ['slope', `${Math.round(direct)} %`, 'slope in a straight line'],
  ].filter(Boolean) : [];
  const mid = { w: 236, h: rows.length * LINE_H + 10 };
  const at = placeLabels(a, b ?? a, { w, h }, END, mid, tape.touch);
  const box = 'absolute flex -translate-x-1/2 -translate-y-1/2 rounded-lg border border-slate-900 bg-white text-xs text-slate-900 shadow';
  return createPortal(
    <div className="measure-tape pointer-events-none absolute inset-0 z-[900] overflow-hidden" role="status">
      <svg width={w} height={h} className="absolute inset-0" aria-hidden="true">
        {b && [['#0f172a', 9], ['#facc15', 6]].map(([color, width]) => <line key={color} x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={color} strokeWidth={width} strokeLinecap="round" />)}
        {b && <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#0f172a" strokeWidth="6" strokeDasharray="1.5 8.5" />}
        {px.map((p, i) => <circle key={i} cx={p.x} cy={p.y} r="7" fill="#facc15" stroke="#0f172a" strokeWidth="2.5" />)}
      </svg>
      {level.map((x, i) => (
        <div key={i} className={`${box} items-center justify-center font-bold`} style={{ left: at.ends[i].x, top: at.ends[i].y, minWidth: END.w, height: END.h }}>{heightText(x)}</div>
      ))}
      {b && (
        <div className={`${box} flex-col justify-center px-2`} style={{ left: at.mid.x, top: at.mid.y, width: mid.w, height: mid.h }}>
          {rows.map(([key, value, label]) => <div key={key} className="whitespace-nowrap" style={{ lineHeight: `${LINE_H}px` }}><strong>{value}</strong> {label}</div>)}
        </div>
      )}
    </div>,
    map.getContainer(),
  );
}
