// The Route step (#107, #110): plan a new hike, or preview and edit the one that was loaded. Choose a start on the
// map, waypoints the route must touch, a loop, a route from A to B or out and back, and limits; compare up to three
// routes, change one by dragging its line (#108) or turn it round, and save it for later or go on with it to the details.
import { useEffect, useEffectEvent, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { fitAgain, fitMap, forgetFit } from './mapFit.js';
import { createPortal } from 'react-dom';
import { Circle, CircleMarker, LayersControl, MapContainer, Marker, Pane, Polyline, Popup, ScaleControl, Tooltip as MapTooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { BaseLayers } from './BaseLayers.jsx';
import { BTN_PRIMARY, BTN_SECONDARY, CARD, HINT, INPUT, LABEL } from './ui.jsx';
import { Hiker } from './Hiker.jsx';
import { MapLegend } from './MapLegend.jsx';
import { sunTimes } from './daylight.js';
import { buildRouteGpx } from './gpxExport.js';
import { safeFileName } from './planShare.js';
import { FULL_CELLS, cellsFor, partsOf, spreadOf } from './routeData.js';
import { checkConnection, offlineText } from './connection.js';
import { OfflineMap } from './OfflineSign.jsx';
import { Measure } from './Measure.jsx';
import { hikeHours } from './elevation.js';
import { isLoopTrail } from './routePlan.js';
import { landmarkKey, landmarkNear } from './landmark.js';
import { trackPoint, turnRoute } from './trackEdit.js';
import { metres } from './router.js';
import { keepOnly, keepRoutes, noOf, searchKey } from './foundRoutes.js';
import { BinIcon, KeepIcon, RemovedNote, RoutePills, SaveIcon, saveText } from './RoutePills.jsx';
import { DETOUR, DETOURS, WILD } from './wild.js';
import { cancelPlan, findPlaces, loadPlannerForm, newHikeForm, planRoutes, savePlannerForm } from './planner.js';

const ROUTE_COLORS = ['#dc2626', '#2563eb', '#9333ea'];
const FIRST_VIEW = { center: [31.8, 35.0], zoom: 8 };

const TYPES = [['loop', 'Loop'], ['direct', 'A to B'], ['back', 'Out and back']];
const START_WITHIN = [[0, 'Exactly at the pin'], ...[1, 2, 3, 5, 10].map((km) => [km, `Best start within ${km} km of the pin`])];
const ROADS = [
  ['min', 'Keep it to the minimum'], [0, 'Only cross roads'], [250, 'Up to 250 m'], [500, 'Up to 500 m'], [1000, 'Up to 1 km'], [2000, 'Up to 2 km'], [5000, 'Up to 5 km'],
  [null, 'Roads do not matter'],
];
const ORDERS = [['set', 'In the order of their numbers'], ['best', 'In any order, for the best round']];
const KINDS = [['track', 'Dirt tracks'], ['path', 'Footpaths (single track)'], ['marked', 'Marked trails']];
const DIFFICULTY_CHOICES = [['any', 'No limit'], ['easy', 'T1: easy paths, no steps'], ['noDifficult', 'T2: mountain hiking'], ['demanding', 'T3: demanding mountain hiking']];

const MAX_COMPARED = 3;
const MANY_PARTS = 60; // more map requests than this: ask before loading. An A to B route of 500 km needs about 45
const FAR_KM = 50; // a place this far from the start is more likely a new start than a waypoint
const WAYPOINT_COLOR = '#c2410c';

// until: '' (no time limit), 'sunset' or 'HH:MM'. km, up, until: limits that can be left empty
const DEFAULTS = { type: 'loop', km: '', up: '', until: '', roads: 500, kinds: [], footpaths: false, difficulty: 'any', startWithin: 0, waypoints: [], order: 'set', wild: 0, detour: DETOUR };

// Why the route cannot be put somewhere, see closedAt in router.js
const CLOSED = {
  private: 'That way is mapped as private, so the route cannot go there.',
  gate: 'A gate there is mapped as closed or locked, so the route cannot go there.',
  military: 'That is inside a mapped military area, so the route cannot go there.',
  motorway: 'That is a motorway: walking on it or across it is not possible.',
  noWalking: 'Walking is not allowed there, according to the map.',
};
const ERRORS = {
  noPaths: 'No paths found near the start. Choose a start nearer to a trail or road.',
  noRoute: 'No walkable route found between these two points. A private area, a locked gate or a road without a crossing may be in the way.',
  noOther: 'No other routes found with these settings. Add or move a waypoint, or change the limits.',
  noLoop: 'No loop found with these limits. Try a longer loop, more road, another start, or "Best start within 3 km of the pin".',
  deadEnd: 'The start is on a dead end, far from any loop. Choose another start, or "Best start within 3 km of the pin".',
  noLoopMilitary: 'No loop found. Much of this area is a mapped military area, and those are never used. Choose another start, or a shorter loop.',
  noEdit: 'No path leads through that point. The route was not changed.',
  noAround: 'No way around this town was found. The route was not changed.',
  noOtherWay: 'The map has no other way between these two places, so this cannot be taken out. Undo goes back a step.',
  closed: ({ why }) => `${CLOSED[why] ?? CLOSED.private} The route was not changed.`,
  drawEnds: 'Start and end your line on the route or on a path of the map. The route was not changed.',
  drawOnDrawn: 'A line cannot start or end in the middle of another drawn line. Go on from its end, or remove it first. The route was not changed.',
  military: 'A chosen point is inside a mapped military area, and those are never used. Choose a point outside it.',
  load: ({ done, parts }) => `The free map servers are busy and did not answer, also after several tries. ${done > 0 ? `${done} of ${parts} map parts are loaded and kept: try again in a few minutes to go on from there.` : 'Try again in a few minutes.'}`,
  offline: ({ done, parts, prepared }) => `${offlineText()} ${prepared ? 'This place is outside the area saved with the plan.' : 'The paths here are not saved on this device; a saved map is only a picture of them. When you are connected, press “Make available offline” for this plan in Start.'}${done > 0 ? ` ${done} of ${parts} map parts are loaded and kept.` : ''}`,
  blip: 'The internet connection was lost for a moment. Try again.',
  waypoint: ({ n }) => `Waypoint ${n} cannot be reached from the start. A private area, a locked gate or a military area may be in the way. Move or remove it.`,
  crash: 'The search stopped, probably because this device ran out of memory. Try a shorter route, or use a computer.',
};

// A search that ended without a connection: still so, or was it only for a moment?
const looked = async (e) => (e.code === 'offline' && await checkConnection() ? { ...e, code: 'blip' } : e);
const errorText = (e) => { const text = ERRORS[e.code] ?? ERRORS.load; return typeof text === 'function' ? text(e) : text; };

// What was planned last stays while the app is open, so the Route step leads back to the same routes: the new hike,
// and the hike loaded last. { [id]: { form, result, chosen, ticks, place, names, history } }
let drafts = {};
// The plan was closed or deleted: the planner starts afresh
export function forgetDraft(id) {
  const { [id]: _, ...rest } = drafts;
  drafts = rest;
}

const freshForm = () => ({ ...DEFAULTS, start: null, finish: null, view: FIRST_VIEW });
// The form for the trail of a file: its start and finish, and the kinds of path chosen last
function formOf(route) {
  const { roads, kinds, footpaths, difficulty, wild, detour } = { ...DEFAULTS, ...loadPlannerForm() };
  const at = (p) => [p.lat, p.lon];
  const { points } = route;
  const loop = isLoopTrail(points);
  return { ...freshForm(), roads, kinds, footpaths, difficulty, wild, detour, type: loop ? 'loop' : 'direct', start: at(points[0]), finish: loop ? null : at(points[points.length - 1]) };
}
// What the screen shows first. session: { id, loaded: null (a new hike) or { route, name, planner (saved with the plan) } }
function firstDraft({ id, loaded }) {
  if (drafts[id]) return drafts[id];
  const empty = { result: null, chosen: 0, ticks: [], place: '', names: {}, history: { past: [], future: [] } };
  if (!loaded) {
    // An empty map; Undo brings the points of last time back, in case the app was closed while planning
    const { form, points } = newHikeForm();
    return { ...empty, form: { ...freshForm(), ...form }, history: { past: points ? [{ points }] : [], future: [] } };
  }
  if (loaded.planner) return { ...empty, ...loaded.planner, names: {}, form: { ...freshForm(), ...loaded.planner.form } };
  const form = formOf(loaded.route);
  return { ...empty, form, result: { loaded: true, routes: [loaded.route], moved: [], byTime: false, startAt: null, type: form.type, req: null, before: null } };
}
const boundsOf = (routes) => L.latLngBounds(routes.flatMap((r) => r.points.map((p) => [p.lat, p.lon])));
// The line of a route on the map; a loaded trail can have gaps between its segments
const lineOf = (points) => points.reduce((parts, p, i) => {
  if (i === 0 || p.segment !== points[i - 1].segment) parts.push([]);
  parts[parts.length - 1].push([p.lat, p.lon]);
  return parts;
}, []);

const clock = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const hm = (hours) => { const min = Math.round(hours * 60); return `${Math.floor(min / 60)} h ${min % 60} min`; };
const kmText = (km) => `${km < 100 ? km.toFixed(1) : Math.round(km).toLocaleString('en')} km`;
const metresText = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

const pinIcons = new Map();
function pinIcon(letter, color) {
  const key = letter + color;
  if (!pinIcons.has(key)) {
    pinIcons.set(key, L.divIcon({
      className: '',
      iconSize: [32, 42],
      iconAnchor: [16, 41],
      html: `<svg viewBox="0 0 32 42" width="32" height="42"><path d="M16 1C7.7 1 1 7.7 1 16c0 11 15 25 15 25s15-14 15-25C31 7.7 24.3 1 16 1z" fill="${color}" stroke="#fff" stroke-width="2"/><text x="16" y="21.5" text-anchor="middle" font-family="sans-serif" font-size="15" font-weight="700" fill="#fff">${letter}</text></svg>`,
    }));
  }
  return pinIcons.get(key);
}

// Arrows along the chosen route: which way it is walked. They point where the line leads on the map
const ARROWS = 8;
const arrowsOf = (points) => {
  const m = points[points.length - 1].distance * 1000;
  return Array.from({ length: ARROWS }, (_, i) => {
    const at = ((i + 0.5) / ARROWS) * m;
    const reach = Math.min(40, m / 40);
    const [a, b] = [pointAlong(points, at - reach), pointAlong(points, at + reach)];
    const angle = Math.round((Math.atan2((b[1] - a[1]) * Math.cos((a[0] * Math.PI) / 180), b[0] - a[0]) * 180) / Math.PI);
    return { at: pointAlong(points, at), angle };
  });
};
const arrowIcon = (angle, color) => L.divIcon({
  className: 'route-arrow', iconSize: [20, 20], iconAnchor: [10, 10],
  html: `<svg viewBox="0 0 20 20" width="20" height="20" style="transform:rotate(${angle}deg)"><path d="M10 2.5l6 13-6-3-6 3z" fill="#fff" stroke="${color}" stroke-width="2" stroke-linejoin="round"/></svg>`,
});

// What the person did by hand: roads they led the route over, and lines they drew where the map has no path
export const MARK_COLOR = { road: '#facc15', drawn: '#ffffff' };
const partsLength = (parts) => (parts ?? []).reduce((m, [a, b]) => m + b - a, 0);
const roadNote = (route) => { const m = partsLength(route.marks?.road); return m >= 1 ? `${metresText(Math.max(10, m))} on road, added by you` : ''; };
const drawnNote = (route) => { const m = partsLength(route.marks?.drawn); return m >= 1 ? `${metresText(Math.max(10, m))} drawn by you, not on a mapped path` : ''; };

const handleIcon = L.divIcon({
  className: '', iconSize: [36, 36], iconAnchor: [18, 18],
  html: '<div style="width:36px;height:36px;display:flex;align-items:center;justify-content:center"><div style="width:18px;height:18px;border-radius:50%;background:#fff;border:4px solid #0f172a;box-shadow:0 1px 4px rgba(0,0,0,.5)"></div></div>',
});

// How many metres on the ground a number of pixels on the map are
const metresOf = (map, px) => {
  const c = map.getCenter();
  const p = map.latLngToContainerPoint(c);
  return map.distance(c, map.containerPointToLatLng([p.x + px, p.y]));
};
const EXACT_PX = 12; // how exactly a point is put on the map
const ENDS_PX = 28; // how near to the route or to a path a drawn line has to start and end
const exactOf = (map) => Math.min(40, Math.max(8, metresOf(map, EXACT_PX)));

// Drawing a line on the map with the mouse or a finger. A second finger zooms and moves the map instead.
function DrawLine({ onDraw }) {
  const map = useMap();
  const [line, setLine] = useState([]);
  const done = useRef(onDraw);
  useEffect(() => { done.current = onDraw; });
  useEffect(() => {
    const box = map.getContainer();
    let drawn = null; // { id (of the finger), points, px }
    const onMap = (e) => !e.target.closest('.leaflet-control, .leaflet-popup');
    const at = (e) => { const p = map.mouseEventToContainerPoint(e); return { p, ll: map.containerPointToLatLng(p) }; };
    // Nothing else on the map takes the finger or the mouse
    const hush = (e) => { if (onMap(e) && !(e.touches?.length > 1)) e.stopPropagation(); };
    const drop = () => { drawn = null; setLine([]); };
    const down = (e) => {
      if (!onMap(e)) return;
      if (e.pointerType !== 'touch' || e.isPrimary) e.stopPropagation();
      if (drawn || !e.isPrimary) { drop(); return; }
      if (e.button) return;
      const { p, ll } = at(e);
      drawn = { id: e.pointerId, points: [[ll.lat, ll.lng]], px: 0, last: p };
    };
    const move = (e) => {
      if (drawn?.id !== e.pointerId) return;
      const { p, ll } = at(e);
      const by = p.distanceTo(drawn.last);
      if (by < 4) return;
      drawn.px += by; drawn.last = p;
      drawn.points.push([ll.lat, ll.lng]);
      setLine([...drawn.points]);
    };
    const up = (e) => {
      if (drawn?.id !== e.pointerId) return;
      const { points, px } = drawn;
      drop();
      if (px > 15) done.current({ draw: points, ends: Math.min(150, Math.max(10, metresOf(map, ENDS_PX))) });
    };
    const quiet = ['mousedown', 'touchstart', 'click', 'dblclick'];
    const { touchAction } = box.style;
    box.style.touchAction = 'none';
    box.classList.add('drawing-line');
    map.dragging.disable();
    quiet.forEach((x) => box.addEventListener(x, hush, true));
    box.addEventListener('pointerdown', down, true);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', drop);
    return () => {
      box.style.touchAction = touchAction;
      box.classList.remove('drawing-line');
      map.dragging.enable();
      // The click that belongs to letting go comes right after, and must not set a point
      setTimeout(() => quiet.forEach((x) => box.removeEventListener(x, hush, true)), 400);
      box.removeEventListener('pointerdown', down, true);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', drop);
    };
  }, [map]);
  return line.length > 1 && <Polyline positions={line} pathOptions={{ color: '#0f172a', weight: 4, dashArray: '6 7' }} interactive={false} />;
}

// The part of a route between two distances in metres, for the map
function partOf(points, [from, to]) {
  const mid = points.filter((p) => p.distance * 1000 > from && p.distance * 1000 < to).map((p) => [p.lat, p.lon]);
  const end = (m) => { const p = trackPoint(points, m); return [p.lat, p.lon]; };
  return [end(from), ...mid, end(to)];
}
// The parts of a route changed by hand, over its line. kinds: on the map of Results only the drawn ones, as the line has
// the colours of the slope there
const BOTH_KINDS = ['road', 'drawn'];
export function HandMarks({ route, kinds = BOTH_KINDS }) {
  const { points, marks } = route;
  const parts = useMemo(() => kinds.flatMap((kind) => (marks?.[kind] ?? []).map((x) => ({ kind, line: partOf(points, x) }))), [points, marks, kinds]);
  return parts.map(({ kind, line }, i) => (
    <Polyline key={`${kind}${i}`} positions={line} interactive={false}
      pathOptions={{ color: MARK_COLOR[kind], weight: kind === 'road' ? 3 : 4, opacity: 1, ...(kind === 'drawn' && { dashArray: '5 8', lineCap: 'butt' }) }} />
  ));
}

// Metres along the route of the point on its line nearest to a map position
function metresAlong(points, latlng) {
  const c = Math.cos((latlng.lat * Math.PI) / 180);
  let best = { d: Infinity, m: 0 };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]; const b = points[i];
    const dx = (b.lon - a.lon) * c; const dy = b.lat - a.lat;
    const px = (latlng.lng - a.lon) * c; const py = latlng.lat - a.lat;
    const l2 = dx * dx + dy * dy;
    const f = l2 > 0 ? Math.max(0, Math.min(1, (px * dx + py * dy) / l2)) : 0;
    const d = Math.hypot(px - f * dx, py - f * dy);
    if (d < best.d) best = { d, m: (a.distance + f * (b.distance - a.distance)) * 1000 };
  }
  return best.m;
}
function pointAlong(points, m) {
  const p = points.find((x) => x.distance * 1000 >= m) ?? points[points.length - 1];
  return [p.lat, p.lon];
}

// The chosen route: drag its line with the mouse, or tap it and drag the point that appears (#108).
// Points set before stay on the line as white dots; drag one to move it, tap it to remove it.
// under: the colours of the slope are drawn over the line, so it is only their edge
function EditableRoute({ route, positions, color, under, editing, busy, edits, onEdit }) {
  const map = useMap();
  const [held, setHeld] = useState(null); // { m, at }: the point tapped on the line, not dragged yet
  const shown = held?.route === route ? held : null;
  const arrows = useMemo(() => arrowsOf(route.points).map((x) => ({ at: x.at, icon: arrowIcon(x.angle, color) })), [route.points, color]);
  const grab = (e) => {
    if (busy || e.originalEvent.button) return;
    L.DomEvent.preventDefault(e.originalEvent);
    const m = metresAlong(route.points, e.latlng);
    const from = e.containerPoint;
    const dot = L.marker(e.latlng, { icon: handleIcon, interactive: false }).addTo(map);
    let moved = false;
    map.dragging.disable();
    const move = (ev) => { if (ev.containerPoint.distanceTo(from) > 6) moved = true; dot.setLatLng(ev.latlng); };
    const up = (ev) => {
      map.off('mousemove', move);
      document.removeEventListener('mouseup', up);
      map.dragging.enable();
      dot.remove();
      if (!moved) return;
      // Letting go over the map also counts as a click there, which would move the start
      const box = map.getContainer();
      const skip = (c) => c.stopImmediatePropagation();
      box.addEventListener('click', skip, true);
      setTimeout(() => box.removeEventListener('click', skip, true), 0);
      onEdit({ at: m, to: map.mouseEventToLatLng(ev), exact: exactOf(map) });
    };
    map.on('mousemove', move);
    document.addEventListener('mouseup', up);
  };
  const tap = (e) => { if (!busy) { const m = metresAlong(route.points, e.latlng); setHeld({ route, m, at: pointAlong(route.points, m) }); } };
  return (
    <>
      <Polyline positions={positions} className="planned-line" pathOptions={{ color, weight: under ? 9 : 6, opacity: under ? 0.6 : 0.9 }} interactive={false} />
      <Pane name="handMarks" style={{ zIndex: 425 }}><HandMarks route={route} /></Pane>
      {editing && (
      <>
      {/* A wide invisible line is easier to take hold of */}
      <Polyline positions={positions} className="route-line planned-line" pathOptions={{ color, weight: 26, opacity: 0 }} bubblingMouseEvents={false}
        eventHandlers={{ mousedown: grab, click: tap }} />
      {arrows.map(({ at, icon }, i) => <Marker key={`a${i}`} position={at} icon={icon} interactive={false} keyboard={false} zIndexOffset={-1000} />)}
      {shown && (
        <Marker position={shown.at} icon={handleIcon} draggable={!busy} title="Drag to change the route"
          eventHandlers={{ dragend: (e) => { const to = e.target.getLatLng(); setHeld(null); onEdit({ at: shown.m, to, exact: exactOf(map) }); } }} />
      )}
      {route.vias.map((v, i) => !v.fixed && (
        <Marker key={`${edits}-${i}`} position={pointAlong(route.points, v.m)} icon={handleIcon} draggable={!busy} title="Drag to move, tap to remove"
          eventHandlers={{ dragend: (e) => onEdit({ index: i, to: e.target.getLatLng(), exact: exactOf(map) }) }}>
          <Popup closeButton={false}>
            <button type="button" className="px-2 py-1 font-medium text-red-700" disabled={busy} onClick={() => onEdit({ index: i, to: null })}>{v.drawn ? 'Remove this drawn line' : 'Remove this point'}</button>
          </Popup>
        </Marker>
      ))}
      </>
      )}
    </>
  );
}

function MapEvents({ onPick, onView, onBase, onTouch }) {
  const map = useMapEvents({
    click: (e) => onPick([e.latlng.lat, e.latlng.lng]),
    popupopen: onTouch,
    dragstart: onTouch,
    moveend: () => { const c = map.getCenter(); onView({ center: [c.lat, c.lng], zoom: map.getZoom() }); },
    baselayerchange: (e) => { if (map.getContainer().isConnected) onBase(e.name); },
  });
  return null;
}

// Moves the map: to a place, or to show all routes. The map also follows size changes of its box: what it was
// made to show (the route, a day, a climb) stays in view, until the person moves the map.
function MoveMap({ target }) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    if (target.bounds) { fitMap(map, target.bounds, { padding: [34, 34], animate: false }); return; }
    forgetFit(map);
    map.setView(target.center, Math.max(map.getZoom(), target.zoom ?? 14));
  }, [map, target]);
  useEffect(() => {
    const box = map.getContainer();
    const moved = () => forgetFit(map);
    const zoomed = (e) => { if (e.target.closest?.('.leaflet-control-zoom')) moved(); };
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
      if (box.clientHeight > 60) fitAgain(map);
    });
    observer.observe(box);
    map.on('dragstart boxzoomstart', moved);
    // Before the map itself acts on them
    const events = ['wheel', 'dblclick', 'touchmove', 'keydown'];
    const early = { passive: true, capture: true };
    events.forEach((x) => box.addEventListener(x, moved, early));
    box.addEventListener('click', zoomed, early);
    return () => { observer.disconnect(); map.off('dragstart boxzoomstart', moved); box.removeEventListener('click', zoomed, early); events.forEach((x) => box.removeEventListener(x, moved, early)); };
  }, [map]);
  return null;
}

function Choice({ name, options, value, onChange }) {
  return (
    <div data-help="find-type" className="flex rounded-xl border border-slate-300 overflow-hidden" role="radiogroup" aria-label={name}>
      {options.map(([id, label]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}
          className={`flex-1 px-3 py-2 text-sm font-medium ${value === id ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'}`}>
          {label}
        </button>
      ))}
    </div>
  );
}

// The stops of the sliders: fine for day hikes, coarser for long ones. Behind the last one: no limit
const upTo = (from, to, by) => Array.from({ length: Math.floor((to - from) / by) + 1 }, (_, i) => from + i * by);
const KM_STEPS = [...upTo(3, 30, 1), ...upTo(35, 100, 5), ...upTo(110, 300, 10)];
const UP_STEPS = upTo(50, 2000, 50);

// A limit to slide, or to type into the field beside its name. value: as typed, '' = no limit
function LimitSlider({ id, label, unit, steps, value, onChange }) {
  const none = steps.length;
  const n = Number(value);
  const at = n > 0 ? steps.reduce((best, x, i) => (Math.abs(x - n) < Math.abs(steps[best] - n) ? i : best), 0) : none;
  const [min, max] = [steps[0], steps[none - 1]];
  return (
    <div className="col-span-2">
      <div className="flex items-center justify-between gap-2">
        <label className="text-sm font-medium text-slate-700" htmlFor={id}>{label}</label>
        <span className="flex items-center gap-1 text-slate-900">
          <input id={id} type="number" inputMode="numeric" min={min} max={max} step="any" placeholder="No limit" value={value} title="Tap to type a number"
            className="no-spin w-24 rounded-lg border border-transparent bg-transparent px-2 py-0.5 text-right text-lg font-semibold placeholder:text-slate-900 placeholder:opacity-100 hover:border-slate-300 focus:border-slate-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            onChange={(e) => onChange(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
            onBlur={() => { if (value !== '') onChange(n > 0 ? String(Math.min(max, Math.max(min, n))) : ''); }} />
          {n > 0 && <span className="text-sm">{unit}</span>}
        </span>
      </div>
      <input type="range" className="w-full h-8 accent-emerald-600 cursor-pointer" min={0} max={none} step={1} value={at} aria-label={`${label}, slider`}
        aria-valuetext={n > 0 ? `${n.toLocaleString('en')} ${unit}` : 'No limit'}
        onChange={(e) => onChange(Number(e.target.value) === none ? '' : String(steps[e.target.value]))} />
      <div className="-mt-1 flex justify-between text-xs text-slate-500" aria-hidden="true"><span>{min} {unit}</span><span>No limit</span></div>
    </div>
  );
}

// "Wild route": how far the search keeps away from towns, roads, industry and power lines, see wild.js
function WildSlider({ value, onChange, roads, inOrder }) {
  const { label, text } = WILD[value] ?? WILD[0];
  const limit = ROADS.find(([v]) => v === roads)?.[1];
  const roadNote = roads === null ? '“Walking along roads” below is set to “Roads do not matter”: quiet roads still count as wild.'
    : inOrder ? `Your setting for roads (“${limit}”) is only checked between waypoints in a fixed order.`
      : roads === 'min' ? 'Your setting “Keep it to the minimum” for roads still counts.'
        : roads === 0 ? 'Your setting “Only cross roads” still counts.' : `Your limit of ${metresText(roads).replace(' ', '\u00a0')} on roads still counts.`;
  return (
    <div data-help="find-wild">
      <div className="flex items-center justify-between gap-2">
        <label className="text-sm font-medium text-slate-700" htmlFor="planWild">Wild route</label>
        <span className="text-right font-semibold text-slate-900">{label}</span>
      </div>
      <input id="planWild" type="range" className="w-full h-8 accent-emerald-600 cursor-pointer" min={0} max={WILD.length - 1} step={1} value={value} aria-valuetext={label} onChange={(e) => onChange(Number(e.target.value))} />
      <div className="-mt-1 flex justify-between text-xs text-slate-500" aria-hidden="true"><span>Off</span><span>Wildest</span></div>
      <p className={HINT}>{text}{value > 0 && ` ${roadNote}`}</p>
    </div>
  );
}

// "Accepted detour": how much longer "Wild route" may make a route. fills: the search is for a loop that uses up a length or time
function DetourSlider({ value, onChange, limited, fills }) {
  const index = Math.max(0, DETOURS.findIndex(([v]) => v === value));
  const [, label] = DETOURS[index];
  const hint = fills ? 'No effect now: with a maximum length or time, a loop uses up what you set, whatever is on the way.'
    : value === 'any' ? `Towns are avoided however long the way around is${limited ? ', up to your maximum length' : ''}.`
      : `A route may become up to ${value === 100 ? 'twice as long' : `${value} % longer`} than without “Wild route”${limited ? ', and never longer than your maximum length' : ''}.`;
  return (
    <div data-help="find-detour">
      <div className="flex items-center justify-between gap-2">
        <label className="text-sm font-medium text-slate-700" htmlFor="planDetour">Accepted detour</label>
        <span className="text-right font-semibold text-slate-900">{label}</span>
      </div>
      <input id="planDetour" type="range" className="w-full h-8 accent-emerald-600 cursor-pointer" min={0} max={DETOURS.length - 1} step={1} value={index} aria-valuetext={label} onChange={(e) => onChange(DETOURS[Number(e.target.value)][0])} />
      <div className="-mt-1 flex justify-between text-xs text-slate-500" aria-hidden="true"><span>+10 %</span><span>Any length</span></div>
      <p className={HINT}>{hint}</p>
    </div>
  );
}

function Select({ id, label, options, value, onChange }) {
  return (
    <div>
      <label className={LABEL} htmlFor={id}>{label}</label>
      <select id={id} className={INPUT} value={String(value)} onChange={(e) => onChange(options.find(([v]) => String(v) === e.target.value)[0])}>
        {options.map(([v, text]) => <option key={String(v)} value={String(v)}>{text}</option>)}
      </select>
    </div>
  );
}

// mixed: other routes shown do come close to the wanted length
function MapButton({ help, label, onClick, disabled = false, pressed, children }) {
  return (
    <button type="button" data-help={help} title={label} aria-label={label} aria-pressed={pressed} onClick={onClick} disabled={disabled}
      className={`w-[34px] h-[34px] flex items-center justify-center rounded border-2 border-black/20 bg-clip-padding ${pressed ? 'bg-emerald-600 text-white' : 'bg-white hover:bg-gray-100 text-slate-700 disabled:text-slate-300'}`}>
      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
    </button>
  );
}

// ticked: null, or whether the route is one of those to compare; onTick is missing when enough are ticked.
// onTurn is missing where it makes no difference. saved: '', 'busy', 'yes' or 'no'
// index: the number of the route, for its colour. onRemove, onKeep (remove the others): missing for a single route, 'busy' while a route changes
function RouteCard({ route, wild, base, title, index, chosen, onChoose, type, mixed, byTime, start, back, ticked, onTick, onTurn, onSave, saved, onRemove, onKeep, onAround }) {
  const untouched = route.vias.every((v) => v.fixed); // not changed by hand
  const over = [
    route.overRoadM > 0 && `${metresText(route.overRoadM)} more on roads than your limit`, route.overUpM >= 1 && `${Math.round(route.overUpM)} m more ascent than your limit`,
    route.tooHardM > 0 && `${metresText(Math.max(10, route.tooHardM))} harder than your maximum or hardly visible`,
    route.overKm && 'longer than your limit', route.overTime && 'takes longer than your time',
  ].filter(Boolean);
  const color = ROUTE_COLORS[index];
  const action = 'inline-flex items-center gap-1.5 rounded-lg px-1.5 sm:px-2 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-600/10 disabled:opacity-50 disabled:cursor-not-allowed';
  return (
    <div className={`rounded-xl border ${chosen ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 bg-white hover:border-emerald-400'}`}>
    <button type="button" data-help="route-card" aria-pressed={chosen} onClick={onChoose} className="w-full text-left rounded-xl p-3 pb-1">
      <span className="flex items-center gap-2 font-semibold text-slate-900">
        <span className="inline-block w-6 h-1.5 shrink-0 rounded-full" style={{ background: color }} aria-hidden="true" />
        <span className="min-w-0 break-words">{title}: {route.km.toFixed(1)} km</span>
        <span className="ml-auto shrink-0">{hm(route.hours)}</span>
      </span>
      <span className="mt-1 block text-sm text-slate-600">
        {route.up === null ? 'Climb unknown' : `↑ ${Math.round(route.up)} m · ↓ ${Math.round(route.down)} m`}
        {!route.loaded && ` · on roads ${metresText(route.roadM)}`}
        {byTime && start && ` · ${back} at ${clock(new Date(start.getTime() + route.hours * 3600000))}`}
      </span>
      {route.from && (
        <span className="mt-1 block text-sm text-slate-600">
          Starts {metresText(route.from.m)} from your pin{route.from.parkingM !== null && `, car park ${route.from.parkingM < 50 ? 'right there' : `${metresText(route.from.parkingM)} away`}`}
        </span>
      )}
      {Number.isFinite(route.quiet) && (
        <span className="mt-1 block text-sm text-slate-600">
          <strong className="font-semibold text-emerald-800">Quiet {Math.round(route.quiet * 100)} %</strong> · {route.townM < 10 ? 'not through towns' : `${metresText(route.townM)} through towns${ownTown(route)}`}
        </span>
      )}
      {untouched && wildNote(route, wild, base) && <span className="mt-1 block text-sm text-slate-600">{wildNote(route, wild, base)}</span>}
      {type !== 'back' && untouched && route.repeatM > 50 && (
        <span className="mt-1 block text-sm text-slate-600">{metresText(route.repeatM)} are walked both ways{route.backAt?.length ? `, because the map has no reasonable other way on from waypoint ${route.backAt.join(' and ')}` : route.stemM > 50 ? ', because the start or a waypoint is on a dead end' : ''}</span>
      )}
      {mixed && route.short && untouched && <span className="mt-1 block text-sm text-slate-600">Shorter, but keeps your limits</span>}
      {[roadNote(route), drawnNote(route)].filter(Boolean).map((text) => <span key={text} className="mt-1 block text-sm font-medium text-slate-700">{text}</span>)}
      {over.length > 0 && <span className="mt-1 block text-sm text-amber-800">{over.join('; ')}</span>}
      {type === 'direct' && route.turned && <span className="mt-1 block text-sm text-slate-600">Walked from B to A</span>}
    </button>
    {chosen && <TownList towns={route.towns} onAround={onAround} />}
    <div className="flex flex-wrap items-center gap-x-1 px-1 pb-1">
      {onTurn && (
        <button type="button" data-help="route-turn" className={action} disabled={onTurn === 'busy'} onClick={onTurn === 'busy' ? undefined : onTurn} aria-label={`Reverse ${title}`} title="Walk this route the other way round">
          <svg viewBox="0 0 16 16" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M13 7a5 5 0 0 0-9-2L2.5 6.5M2.5 3v3.5H6M3 9a5 5 0 0 0 9 2l1.5-1.5M13.5 13V9.5H10" /></svg>
          Reverse
        </button>
      )}
      <button type="button" data-help="route-save" className={action} disabled={saved === 'busy' || saved === 'yes'} onClick={onSave} aria-label={`Save ${title} for later`} title="Puts this route in Saved under Plans, where it stays until you delete it">
        <SaveIcon filled={saved === 'yes'} />
        {saveText(saved === 'no' ? '' : saved)}
      </button>
      {onRemove && (
        <button type="button" data-help="route-remove" className={`${action} !text-red-700 hover:!bg-red-600/10`} disabled={onRemove === 'busy'} onClick={onRemove === 'busy' ? undefined : onRemove} aria-label={`Remove ${title}`} title="Remove this route. You can undo it">
          <BinIcon />
        </button>
      )}
      {ticked !== null && (
        <label data-help="route-tick" className={`${action} ml-auto ${onTick ? 'cursor-pointer' : 'opacity-50'}`}>
          <input type="checkbox" className="accent-emerald-600" checked={ticked} disabled={!onTick} onChange={onTick} aria-label={`Compare ${title}`} />
          Compare
        </label>
      )}
      {chosen && onKeep && (
        <div className="mt-0.5 w-full px-1 pb-1"><button type="button" data-help="route-keep" className="inline-flex w-full items-center justify-center gap-1.5 rounded-lg border border-emerald-600 bg-white px-3 py-1.5 text-sm font-medium text-emerald-700 hover:bg-emerald-600/10 disabled:opacity-50"
          disabled={onKeep === 'busy'} onClick={onKeep === 'busy' ? undefined : onKeep} title="Keeps this route and removes the others. You can undo it">
          <KeepIcon />Continue with this one
        </button></div>
      )}
      {saved === 'no' && <p className="w-full px-2 pb-1 text-sm text-red-700" role="alert">This browser could not save the route.</p>}
    </div>
    </div>
  );
}

// The town around a point set by the person cannot be avoided
const ownTown = ({ townM, ownTownM }) => (ownTownM < 100 ? '' : ownTownM > townM - 50 ? ', all around your own points' : `, ${metresText(ownTownM)} of it around your own points`);
// What "Wild route" did for a route. base: { km, quiet, townM } of the one found without it, null when a length was to be used up
function wildNote(route, wild, base) {
  if (!wild) return '';
  if (!Number.isFinite(route.quiet)) return 'Towns and roads on this map are not known, so “Wild route” had no effect';
  const out = [];
  if (base) {
    const more = route.km - base.km;
    const less = base.townM - route.townM;
    if (Math.abs(more) < 0.05 && Math.abs(less) < 50) out.push('The same as without “Wild route”');
    else out.push(`${Math.abs(more) < 0.05 ? 'As long as' : `${metresText(Math.abs(more) * 1000)} ${more > 0 ? 'longer' : 'shorter'} than`} without “Wild route”${less >= 50 ? `, ${metresText(less)} less through towns` : ''} (quiet ${Math.round(base.quiet * 100)} % there)`);
  }
  return out.join('. ');
}

// The towns on the chosen route, each with the price of its way around. onAround: missing while the route changes
const TOWNS_SHOWN = 5;
function TownList({ towns, onAround }) {
  if (!towns?.length) return null;
  const row = (x) => (
    <li key={x.lo} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-1.5">
      <span className="min-w-40 flex-1">
        {metresText(x.m)} through {x.name ?? 'a town'} at km {(x.lo / 1000).toFixed(1)}.{' '}
        {x.own ? 'Your own point is there.' : x.extraM === null ? 'No way around found.' : <>Way around: <strong className="font-semibold">{x.extraM <= -50 ? `${metresText(-x.extraM)} shorter` : x.extraM < 50 ? 'about as long' : `+${metresText(x.extraM)}`}</strong></>}
      </span>
      {!x.own && x.extraM !== null && (
        <button type="button" className="shrink-0 rounded-lg border border-emerald-600 bg-white px-3 py-1.5 font-medium text-emerald-700 hover:bg-emerald-600/10 disabled:opacity-50" disabled={!onAround} onClick={() => onAround(x)} aria-label={`Go around ${x.name ?? 'the town'} at km ${(x.lo / 1000).toFixed(1)}`}>Go around</button>
      )}
    </li>
  );
  const list = 'divide-y divide-slate-200';
  return (
    <div data-help="route-towns" className="mx-3 mb-2 border-y border-slate-200 text-sm text-slate-700">
      <ul className={list} aria-label="Towns on this route">{towns.slice(0, TOWNS_SHOWN).map(row)}</ul>
      {towns.length > TOWNS_SHOWN && (
        <details className="border-t border-slate-200 py-1.5">
          <summary className="cursor-pointer font-medium text-slate-700">{towns.length - TOWNS_SHOWN} more on this route</summary>
          <ul className={list}>{towns.slice(TOWNS_SHOWN).map(row)}</ul>
        </details>
      )}
    </div>
  );
}

function RouteDetails({ route }) {
  const share = (m) => `${Math.round((m / (route.km * 1000)) * 100)} %`;
  const loudParts = [['through towns', route.townM], ['near main roads', route.mainM], ['near industry or quarries', route.industryM], ['near power lines', route.powerM]]
    .filter(([, m]) => m >= 10).map(([text, m]) => `${metresText(m)} ${text}`);
  const kinds = [['crossing', 'Larger roads crossed'], ['gate', 'Gates without access information'], ['ford', 'Fords'], ['tunnel', 'Tunnels and underpasses'], ['hard', 'Difficult or hardly visible trail']];
  return (
    <div className="mt-3 text-sm text-slate-700">
      <p>
        Footpaths {share(route.pathM)} · marked trails {share(route.markedM)} · surface not mapped {share(route.unknownM)}
        {route.repeatM > 100 && ` · walked twice ${metresText(route.repeatM)}`}
      </p>
      {Number.isFinite(route.quiet) && (
        <p className="mt-1">
          <strong>Quiet:</strong> {Math.round(route.quiet * 100)} %{loudParts.length > 0 && `; not quiet: ${loudParts.join(', ')}`}
        </p>
      )}
      <p className="mt-1">
        <strong>Difficulty:</strong> {route.hardest ? `up to T${route.hardest}` : 'no graded trail'}
        {route.ungradedM > 0 && `; ${metresText(route.ungradedM)} of footpaths have no grade on the map, so they can be harder than expected`}
      </p>
      {route.trails.length > 0 && <p className="mt-1"><strong>Marked trails:</strong> {route.trails.map((t) => `${t.name} (${t.km.toFixed(1)} km)`).join(', ')}</p>}
      {kinds.map(([kind, title]) => {
        const list = route.notes.filter((n) => n.kind === kind);
        return list.length > 0 && (
          <p key={kind} className="mt-1">
            <strong>{title}:</strong> {list.slice(0, 8).map((n) => `km ${n.km.toFixed(1)}${kind === 'crossing' ? ` ${n.text}` : ''}`).join(', ')}{list.length > 8 && ` and ${list.length - 8} more`}
          </p>
        );
      })}
    </div>
  );
}

// pace: { movingSpeed, packWeight, bodyWeight, packSlowdown, breakPerKm, breakPer100m, packBreakRate, waySpeeds } from Hike Plan Parameters
// ways: the kinds of way along the current route, for a loaded trail, which does not know them itself (see surface.js)
// session: see firstDraft. current: the route Details and Results are about, currentName: its name.
// One screen: slot: the element of the panel its settings and routes go to, or null while another panel or none is open.
// switches: more lines for the legend while the route is edited.
// editing: whether taps change the route; onEditing turns that on and off. overlays, layers, legend: what the results show on
// the map. ready: the results are those of the chosen route. onOpen is called at once for every route shown, onRename for its name.
// covered: Compare lies over the map. onShowRoutes opens the panel with the routes. onRoutes is told all routes there are, onPlanner what to save with the open one when others were removed
// trail: { points, heights } of the results, trailRange: the part [fromKm, toKm] the elevation profile shows; onMeasure: see Measure.jsx
// recorded: the loaded file is a recorded hike. heightsFound: its heights were looked up. note: shown on top (a shared, read-only plan)
export default function PlanHike({ session, prepared, current, currentName, recorded, heightsFound, note, pace, ways, startDateTime, onStartDateTime, stopBeforeSunset, times, baseLayer, onBaseLayer, online, onShown, onOpen, onSave, onCompare, onRename, slot, editing: wantsEdit, onEditing, overlays, layers, legend: resultsLegend, switches, ready: live, full, onFull, onWhole, offlineButton, trail, trailRange, onMeasure, covered, onRoutes, onPlanner, onShowRoutes, ref }) {
  const { loaded } = session;
  const [first] = useState(() => firstDraft(session));
  const [form, setForm] = useState(first.form);
  const change = (part) => setForm((f) => ({ ...f, ...part }));
  useEffect(() => { if (!loaded) savePlannerForm(form); }, [form, loaded]);
  const { type, start, finish, waypoints } = form;
  const [firstView] = useState(form.view);

  // What the next tap on the map does: set the 'start' or 'finish', add a 'waypoint', or lead the loaded trail through
  // that place ('via')
  const nextPoint = (f, onTrail = false) => (onTrail ? 'via' : !f.start ? 'start' : f.type !== 'loop' && !f.finish ? 'finish' : 'waypoint');
  const [picking, setPicking] = useState(() => nextPoint(form, Boolean(first.result?.loaded)));
  const wanted = type === 'loop' && picking === 'finish' ? 'waypoint' : picking;
  // Every change to the points of the plan ({ points }) and to a route by hand ({ i, route }: route i as it was) can be undone and redone
  const [history, setHistory] = useState(first.history);
  const remember = (entry) => {
    setHistory(({ past }) => ({ past: [...past.slice(-99), entry], future: [] }));
    setUnseen(false); // what was changed is shown
  };
  const forgetRoutes = () => setHistory(({ past, future }) => ({ past: past.filter((x) => !x.route && !x.removed), future: future.filter((x) => !x.route && !x.removed) }));
  const points = { start, finish, waypoints };
  const changePoints = (part) => {
    remember({ points });
    setFarPlace(null);
    change(part);
    setPicking(nextPoint({ ...form, ...part }));
  };
  const setPoint = (which, at) => {
    if (which === 'via' && (editing || progress)) return;
    if (which === 'via') edit({ at: metresAlong(route.points, { lat: at[0], lng: at[1] }), to: { lat: at[0], lng: at[1] } });
    else changePoints(which === 'waypoint' ? { waypoints: [...waypoints, at] } : { [which]: at });
  };
  // A loaded trail is shown whole; a new hike continues where the map was
  const [target, setTarget] = useState(() => (first.result ? { bounds: boundsOf(first.result.routes) } : null));

  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState(null); // null | 'busy' | 'error' | [{ name, detail, lat, lon }]
  const [placeName, setPlaceName] = useState(first.place);
  const search = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    setPlaces('busy');
    try { setPlaces(await findPlaces(query.trim())); } catch { setPlaces(await checkConnection() ? 'error' : null); }
  };
  const [farPlace, setFarPlace] = useState(null); // a place found far from the start: { name, at, km, point (what it would be) }
  const pickPlace = (p) => {
    const at = [p.lat, p.lon];
    const from = point === 'via' ? [route.points[0].lat, route.points[0].lon] : start;
    const away = from && point !== 'start' ? metres(...from, ...at) / 1000 : 0;
    if (away > (type === 'loop' || point === 'via' ? FAR_KM : 6 * FAR_KM)) {
      setFarPlace({ name: p.name, at, km: away, point });
      setTarget({ center: at });
      setPlaces(null);
      setQuery('');
      return;
    }
    if (point === 'start') setPlaceName(p.name);
    setPoint(point, at);
    setTarget({ center: at });
    setPlaces(null);
    setQuery('');
  };
  // Undo brings the points left behind back
  const startAtPlace = () => {
    const near = (at) => at && metres(...at, ...farPlace.at) / 1000 <= FAR_KM;
    changePoints({ start: farPlace.at, finish: near(finish) ? finish : null, waypoints: waypoints.filter(near) });
    setPlaceName(farPlace.name);
  };
  const [locating, setLocating] = useState('');
  const useMyLocation = () => {
    if (!navigator.geolocation) { setLocating('This browser does not share your location.'); return; }
    setLocating('Finding your location…');
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { const at = [coords.latitude, coords.longitude]; setLocating(''); setPlaceName(''); setPoint('start', at); setTarget({ center: at }); },
      () => setLocating('Your location could not be read. Allow location for this page, or tap the map.'),
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  // ---------- Time available ----------
  const day = startDateTime.slice(0, 10);
  const time = startDateTime.slice(11, 16);
  const startDate = useMemo(() => new Date(startDateTime), [startDateTime]);
  const back = (() => {
    if (!form.until) return null;
    if (form.until !== 'sunset') return new Date(`${day}T${form.until}`);
    if (!start) return null;
    const { sunset } = sunTimes(startDate, ...start);
    return sunset && new Date(sunset.getTime() - stopBeforeSunset * 60000);
  })();
  const byTime = form.until !== '';
  const hours = back ? (back.getTime() - startDate.getTime()) / 3600000 : null;

  const number = (text) => (Number(text) > 0 ? Number(text) : null);
  const km = number(form.km);
  const up = number(form.up);
  // Longest walk that fits in the time on flat ground: how large an area to look at
  const flatKm = hours > 0 ? hours / (1 / pace.movingSpeed + pace.breakPerKm / 60) : null;
  const maxKm = km && flatKm ? Math.min(km, flatKm) : km ?? flatKm;
  const limit = { ...(km && { km }), ...(byTime && { hours }), ...(up && { up }) };
  const onlyTracks = form.kinds.join() === 'track';
  // From two waypoints on they have an order. Followed in it, the length and time only are maximums, and the area to load is that of the points
  const inOrder = waypoints.length > 1 && form.order === 'set';
  const req = {
    type, start, finish: type === 'loop' ? null : finish, waypoints, limit, startWithin: form.startWithin, maxKm: inOrder ? null : maxKm, inOrder,
    roads: form.roads, kinds: form.kinds, footpaths: form.footpaths && !onlyTracks, difficulty: form.difficulty, wild: form.wild, detour: form.detour, pace,
  };
  const limitsOk = !byTime || hours >= 0.25;
  const planable = type === 'loop' ? Boolean(maxKm) || waypoints.length > 0 : Boolean(finish); // something says where to go or how far
  const areaKm = maxKm && !inOrder ? Math.ceil(maxKm) : null;
  const large = useMemo(() => {
    if (!start || !planable) return false;
    return areaKm > 1000 || cellsFor({ type, start, finish, waypoints, maxKm: areaKm, startWithin: form.startWithin }).size > FULL_CELLS;
  }, [type, start, finish, waypoints, planable, areaKm, form.startWithin]);

  // Points too far apart for the limits, or for the map servers: ask before loading. key: the plan this is about
  const spread = useMemo(() => {
    if (!start || !planable) return null;
    const plan = { type, start, finish, waypoints, startWithin: form.startWithin, inOrder };
    const { leastKm, odd } = spreadOf(plan);
    return { leastKm, odd: odd && odd.km > 0.2 * leastKm ? odd : null, parts: partsOf({ ...plan, maxKm: areaKm }), key: JSON.stringify([plan, areaKm]) };
  }, [type, start, finish, waypoints, planable, areaKm, form.startWithin, inOrder]);
  const [agreed, setAgreed] = useState(''); // the key of the plan the person wants searched anyway
  const tooLong = Boolean(spread && maxKm) && spread.leastKm > 2 * maxKm;
  const apart = spread && (tooLong || spread.parts > MANY_PARTS) && spread.key !== agreed ? spread : null;
  const ready = Boolean(start && planable && limitsOk && online && !apart);

  // ---------- Search ----------
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(first.result); // { routes, moved, byTime, startAt, type, req, before (the result shown before these others), loaded (the trail of a file, no req) }
  const [chosen, setChosen] = useState(first.chosen);
  // The eye button: without the route the ways of the map below it can be seen. It is not kept: a plan always opens with
  // its route, and a new search or any change of the route or its points shows it again
  const [unseen, setUnseen] = useState(false);
  const routeHidden = unseen && Boolean(result?.routes.length);
  const editable = wantsEdit && !routeHidden; // nobody should change a route without seeing it
  const [names, setNames] = useState(first.names); // typed by the person, { [route number]: name }; others are made from the route
  const [ticks, setTicks] = useState(first.ticks); // of three or more routes: those to compare
  // A saved plan opens with its routes as they are, whatever settings differ from its search by then: { req, key (of the
  // settings it opened with) }. Only what the person changes after that makes its routes outdated
  const [opened] = useState(() => (first.opened !== undefined ? first.opened : first.result?.req ? { req: first.result.req, key: searchKey(req) } : null));
  useEffect(() => { drafts = { new: drafts.new, [session.id]: { form, result, chosen, ticks, place: placeName, names, history, opened } }; }, [session.id, form, result, chosen, ticks, placeName, names, history, opened]);
  useEffect(() => () => cancelPlan(), []); // leaving the screen ends the search
  const onTrail = Boolean(result?.loaded) && result.type === type;
  const point = wanted === 'via' && !onTrail ? nextPoint(form) : wanted;
  // The panel beside the map: what to look for, or the routes found. A trail that is loaded opens on its route
  const [panel, setPanel] = useState(first.result ? 'routes' : 'find');
  const [others, setOthers] = useState(false); // the search is for other routes than those shown
  // more: look for routes unlike all those shown so far with these settings. again: the settings were changed; the routes
  // from before stay until there are new ones, and can be gone back to. Returns the new result, or null
  const run = async ({ wish = req, more: unlike = false, again = false } = {}) => {
    const shown = [];
    const more = unlike || again;
    for (let r = unlike ? result : null; r && (r === result || (r.req && searchKey(r.req) === searchKey(result.req))); r = r.before) shown.push(...r.routes.map((x) => x.track), ...(r.gone ?? []));
    // The trail of the file stays, to go back to
    let trail = result;
    while (trail && !trail.loaded) trail = trail.before;
    setError(null);
    setUnseen(false);
    setOthers(more);
    if (!more) { forgetRoutes(); setResult(trail); setChosen(0); setNames({}); setTicks([]); setPanel('find'); }
    setProgress({ stage: 'start' });
    try {
      const { routes, moved, shortest, detours, base } = await planRoutes(wish, setProgress, { seen: shown.filter(Boolean) });
      const next = { routes, moved, shortest, detours, base, byTime, startAt: startDateTime, type, req: wish, before: more ? result : trail };
      setResult(next);
      forgetRoutes();
      setNames({});
      setTicks([]);
      setChosen(0);
      setPanel('routes');
      setTarget({ bounds: boundsOf(routes) });
      setProgress(null);
      return next;
    } catch (e) {
      if (e.code === 'cancelled') return null;
      setError(await looked(e));
    }
    setProgress(null);
    return null;
  };
  // Changes the chosen route by hand: { at, to } a point dragged off the line, { index, to } a point set before
  const [editing, setEditing] = useState(null); // null, or { to (where the point goes), progress }
  const [edits, setEdits] = useState(0); // counts every try, so a point whose move failed goes back to its place
  const [editFailure, setEditFailure] = useState(null);
  const [drawing, setDrawing] = useState(false); // the next line on the map is drawn by hand
  const [added, setAdded] = useState(null); // { route, road, drawn }: what the last change by hand added, to tell the person
  // Gone when the connection is back
  const editError = editFailure && !(editFailure.code === 'offline' && online) ? `${errorText({ ...editFailure, prepared })}${['offline', 'blip'].includes(editFailure.code) ? ' The route was not changed.' : ''}` : '';
  const putRoute = (r, i = chosen) => { setResult((old) => ({ ...old, routes: old.routes.map((x, k) => (k === i ? r : x)) })); setChosen(i); };
  const turn = (i) => {
    const old = result.routes[i];
    remember({ i, route: old });
    putRoute({ ...turnRoute(old, result.req?.pace ?? pace, result.req?.limit), from: result.type === 'direct' ? null : old.from }, i);
  };
  const edit = async ({ at = null, index = null, to = null, exact, draw = null, ends, around = null }) => {
    const old = result.routes[chosen];
    const place = to && [to.lat, to.lng];
    const { track, vias, points: along, marks, drawn } = old;
    setEditing({ to: place, draw, progress: null });
    setEditFailure(null);
    setAdded(null);
    try {
      const hold = draw || around ? null : pointAlong(along, index === null ? at : vias[index].m);
      const what = { vias, at, index, to: place, exact, draw, ends, around };
      const { route: changed } = await planRoutes(result.req ?? req, (p) => setEditing({ to: place, draw, progress: p }), {
        edit: old.loaded ? { ...what, points: along, marks } : { ...what, track, drawn, points: along.map((p) => [p.lat, p.lon]), hold },
      });
      remember({ i: chosen, route: old });
      const next = { ...changed, from: old.from, turned: old.turned, baseKm: old.baseKm };
      putRoute(next);
      // What this change added by hand
      const more = (kind) => partsLength(next.marks?.[kind]) - partsLength(marks?.[kind]) > 1;
      if (to || draw) setAdded({ route: next, road: more('road'), drawn: more('drawn') });
      if (draw) setDrawing(false);
    } catch (e) {
      if (e.code !== 'cancelled') { setEditFailure(await looked(e)); setPanel('routes'); }
    }
    setEdits((n) => n + 1);
    setEditing(null);
  };
  const { past, future } = history;
  // All that "Clear all" takes away, so that Undo can bring it back. The map stays where it is
  const everything = { form, result, chosen, ticks, names, place: placeName };
  const putEverything = (x) => {
    setForm({ ...x.form, view: form.view });
    setPanel(x.result ? 'routes' : 'find');
    setResult(x.result); setChosen(x.chosen); setTicks(x.ticks); setNames(x.names); setPlaceName(x.place); setError(null); setEditFailure(null);
    setPicking(nextPoint(x.form, Boolean(x.result?.loaded)));
  };
  const step = (from, to) => {
    const entry = history[from][history[from].length - 1];
    if (!entry || editing || progress) return;
    const now = entry.all ? { ...entry, all: everything } : entry.route ? { i: entry.i, route: result.routes[entry.i] } : { points };
    setHistory({ [from]: history[from].slice(0, -1), [to]: [...history[to], now] });
    setEditFailure(null);
    setEdits((n) => n + 1);
    // Limits changed since then stay
    if (entry.removed) { const x = entry.all; setResult(x.result); setChosen(x.chosen); setTicks(x.ticks); setNames(x.names); return; }
    if (entry.all) { putEverything(entry.all); return; }
    if (entry.route) { putRoute(entry.route, entry.i); return; }
    change(entry.points);
    setPicking(nextPoint({ ...form, ...entry.points }));
    if (entry.points.start !== start) setPlaceName('');
  };
  // Removing routes found: at once and without a question, because Undo brings them back
  const [removal, setRemoval] = useState(null); // { entry (in the history), text }: the note on the screen
  const removeWith = (change, text) => {
    if (editing || progress) return;
    const entry = { all: everything, removed: true };
    const left = change({ result, chosen, ticks, names });
    remember(entry);
    setDrawing(false);
    setResult(left.result); setChosen(left.chosen); setTicks(left.ticks); setNames(left.names);
    setRemoval({ entry, text });
  };
  const several = (result?.routes.length ?? 0) > 1;
  const titleOf = (i) => (result.loaded ? loaded.name : `Route ${noOf(result, i) + 1}`);
  const remove = (i) => { if (several && i >= 0) removeWith((x) => keepRoutes(x, x.result.routes.map((_, k) => k).filter((k) => k !== i)), `${titleOf(i)} removed`); };
  const keep = (i) => { if (several && i >= 0) removeWith((x) => keepOnly(x, i), `Continuing with ${titleOf(i)}. The others are removed`); };
  const undo = () => step('past', 'future');
  const redo = () => step('future', 'past');
  const textOf = (progress) => progress && ({
    start: 'Starting…',
    load: `Loading paths${progress.parts > 1 ? `, part ${progress.part} of ${progress.parts}` : ''}… ${progress.mb ? `${progress.mb.toFixed(1)} MB` : 'waiting for the map server'}`,
    wait: `The map servers are busy. Trying again in ${progress.seconds} s…${progress.parts > 1 ? ` (part ${progress.part} of ${progress.parts})` : ''}`,
    parking: 'Looking for car parks…',
    heights: 'Loading heights…',
    network: 'Building the path network…',
    search: `Searching routes… ${progress.found || 0} found`,
  }[progress.stage] ?? '');
  const progressText = textOf(progress);

  // The time of a loaded trail follows the Hike Plan Parameters; those of planned routes are worked out by the search
  const paceKey = JSON.stringify(pace);
  // The same for routes found, when the pace is another one than in their search
  const trailHours = useMemo(() => (result?.loaded || (result && !result.req?.limit?.hours && JSON.stringify(result.req?.pace) !== paceKey) ? result.routes.map((r) => hikeHours(r.points, r.km, r.up ?? 0, JSON.parse(paceKey), r.slopes, r.ways ?? (r === current ? ways : null))) : null), [result, paceKey, current, ways]);
  const route = result?.routes[chosen];
  const canDraw = Boolean(route) && result.type === type;
  const drawNow = drawing && canDraw && editable;
  const [ruler, setRuler] = useState(false); // measuring with the mouse; two fingers always can
  const [hasMouse] = useState(() => window.matchMedia?.('(any-pointer: fine)').matches === true);
  const measured = (live && trail) || (route && { points: route.points, heights: route.up !== null }) || null;
  const news = added && added.route === route && !editing ? [added.road && roadNote(route), added.drawn && drawnNote(route)].filter(Boolean) : [];
  const shownPanel = route ? panel : 'find';
  const openPanel = setPanel;
  const reqKey = searchKey(req);
  const outdated = Boolean(result?.req) && searchKey(result.req) !== reqKey && !(opened?.req === result.req && opened.key === reqKey);
  const sameType = result?.type === type;
  const roadsEverywhere = result?.type === 'loop' && Boolean(result.req) && !result.req.inOrder && !outdated && !(result.req.startWithin > 0) && result.routes.every((r) => r.overRoadM > 0);
  // Even the shortest loop through the waypoints is over the length or the time: say how long it is
  const tooFar = result?.shortest && ((result.req.limit.km && result.shortest.km > result.req.limit.km && `${result.shortest.km.toFixed(1)} km`)
    || (result.req.limit.hours && result.shortest.hours > result.req.limit.hours && hm(result.shortest.hours)));
  const moveStart = () => { change({ startWithin: 3 }); run({ wish: { ...req, startWithin: 3 } }); };
  const unchanged = Boolean(route) && route === current; // what Details and Results are about already
  // A route found is named after the landmark nearest to its start: the place searched for, or else asked for now
  const landmarkOf = (r, known) => {
    const [p] = r.points;
    return placeName && start && metres(p.lat, p.lon, ...start) < 500 ? placeName : known;
  };
  const [landmarks, setLandmarks] = useState({}); // { [landmarkKey]: name }
  useEffect(() => {
    if (!result || result.loaded || !online) return undefined;
    let shown = true;
    result.routes.forEach(({ points: [p] }) => landmarkNear(p).then((found) => {
      if (shown && found) setLandmarks((old) => (old[landmarkKey(p)] === found ? old : { ...old, [landmarkKey(p)]: found }));
    }));
    return () => { shown = false; };
  }, [result, online]);
  const nameOf = (r, known) => (r === current ? currentName : appName(r, known));
  const appName = (r, known = landmarks[landmarkKey(r.points[0])]) => {
    if (result.loaded) return `${loaded.name.replace(/ \(changed\)$/, '')} (changed)`;
    const at = landmarkOf(r, known);
    const text = `${{ loop: 'Loop', direct: 'Route', back: 'Out and back' }[result.type]} ${r.km.toFixed(1)} km${r.turned && result.type === 'loop' ? ' (reversed)' : ''}`;
    return at ? `${at}, ${text[0].toLowerCase()}${text.slice(1)}` : text;
  };
  const autoName = route ? nameOf(route) : '';
  // One of the routes, as Details takes it over
  const packed = (i, auto = nameOf(result.routes[i])) => {
    const r = result.routes[i];
    const title = names[i]?.trim() || auto;
    // Saved with the plan, so it can be edited the same way when it is opened again
    const planner = { form, result: { ...result, before: null, gone: undefined }, chosen: i, place: placeName };
    const file = new File([buildRouteGpx(title, r.points)], `${safeFileName(title)}.gpx`, { type: 'application/gpx+xml' });
    return { file, startAt: result.byTime ? result.startAt : null, route: r, no: noOf(result, i) + 1, name: title, planner };
  };

  // ---------- Save for later ----------
  const [saves, setSaves] = useState([]); // [{ route, name, state: 'busy' | 'yes' | 'no' }], one for each route
  const savedState = (r, i) => { const x = saves.find((y) => y.route === r); return x && (x.state !== 'yes' || !names[i]?.trim() || x.name === names[i].trim()) ? x.state : ''; };
  const save = async (i) => {
    const r = result.routes[i];
    const mark = (state, name = '') => setSaves((old) => [...old.filter((x) => x.route !== r), { route: r, name, state }]);
    mark('busy');
    // Its name may still be on the way
    const known = result.loaded || r === current || !online ? undefined : await landmarkNear(r.points[0]);
    const pack = packed(i, nameOf(r, known));
    mark(await onSave(pack) ? 'yes' : 'no', pack.name);
  };

  // Three or more routes: two or three of them are ticked to be compared. Two are both compared
  const canTick = (result?.routes.length ?? 0) > 2;
  const picks = canTick ? ticks : (result?.routes ?? []).map((_, i) => i);

  // On to Compare. Points or limits changed since the search are not in the route yet, so the person is asked first
  const [asking, setAsking] = useState(null); // null or 'compare'
  const leave = () => {
    // Only the open hike: compared as it is
    // Compare at the top takes the first three when fewer than two are ticked
    onCompare(unchanged && result.routes.length === 1 ? null : result.routes.map((r, i) => packed(i)), picks.length > 1 ? picks : result.routes.map((_, i) => i).slice(0, MAX_COMPARED));
  };
  const goOn = (to) => { if (outdated) setAsking(to); else leave(); };
  // "Calculate first": on to Compare with the new routes, or say why not
  const [fresh, setFresh] = useState(null); // { result, had (how many routes there were), compare: still to be done }
  const calculateFirst = async () => {
    const had = result.routes.length;
    const next = await run({ again: true });
    if (!next) return;
    setFresh({ result: next, had, compare: next.routes.length > 1 });
    if (next.routes.length < 2) onShowRoutes();
  };
  const compareFresh = useEffectEvent(() => { setFresh(null); leave(); });
  useEffect(() => { if (fresh?.compare && fresh.result === result && !progress) compareFresh(); }, [fresh, result, progress]);
  const single = fresh && !fresh.compare && fresh.result === result ? fresh : null;
  const goBack = () => { forgetRoutes(); setResult(result.before); setChosen(0); setNames({}); setTicks([]); setError(null); if (result.before.loaded) setPicking('via'); };
  const canGoOn = Boolean(route) && !editing && !progress;
  const picked = picks.length > 1 ? picks.length : 0;
  useEffect(() => { onShown(route ?? null, canGoOn, picked); }, [route, canGoOn, picked, onShown]);
  // For Compare, which knows the routes themselves
  const withRoute = (go) => (r) => { const i = result?.routes.indexOf(r) ?? -1; if (i >= 0) go(i); };
  useImperativeHandle(ref, () => ({ goOn, choose: withRoute(setChosen), remove: withRoute(remove), keep: withRoute(keep) }));

  // ---------- Live: every route shown gets its results at once ----------
  const [taken] = useState(() => new WeakSet()); // the routes handed over here; those the app has named get their landmark later
  const goLive = useEffectEvent(() => { taken.add(route); onOpen(packed(chosen)); });
  useEffect(() => { if (route && canGoOn && route !== current) goLive(); }, [route, canGoOn, current]);
  // Others were removed or came back while this one stayed open: its plan is saved with the routes there are now
  const allRoutes = result?.routes;
  const tellRoutes = useEffectEvent(() => { onRoutes(allRoutes ?? null); if (route && route === current) onPlanner(packed(chosen).planner); });
  useEffect(() => { tellRoutes(); }, [allRoutes]);
  const lateName = route && route === current && taken.has(route) && !result.loaded && !names[chosen]?.trim() ? appName(route) : null;
  const rename = useEffectEvent((name) => { if (name !== currentName) onRename(name); });
  useEffect(() => { if (lateName) rename(lateName); }, [lateName]);
  useEffect(() => {
    if (!asking) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setAsking(null); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [asking]);

  // ---------- Start from scratch ----------
  const empty = !result && !start && !finish && !waypoints.length && !progress;
  const clear = () => {
    cancelPlan();
    remember({ all: everything });
    setFarPlace(null);
    setProgress(null);
    putEverything({ form: freshForm(), result: null, chosen: 0, ticks: [], names: {}, place: '' });
  };

  const [legendOpen, setLegendOpen] = useState(false);
  const [hintOpen, setHintOpen] = useState(false); // the whole hint on the map, on a small screen
  const onKey = useRef(null);
  useEffect(() => {
    onKey.current = (e) => {
      // Under Compare only a removal can be undone: anything else would change the map unseen
      const key = e.key.toLowerCase();
      const again = key === 'y' || e.shiftKey;
      if (covered && !(again ? future : past).at(-1)?.removed) return;
      if (e.key === 'Escape') { if (drawing) setDrawing(false); else onFull(false); }
      if (!(e.ctrlKey || e.metaKey) || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName ?? '')) return;
      if (key !== 'z' && key !== 'y') return;
      e.preventDefault();
      if (routeHidden) return;
      if (again) redo(); else undo();
    };
  });
  useEffect(() => {
    const listen = (e) => onKey.current(e);
    window.addEventListener('keydown', listen);
    return () => window.removeEventListener('keydown', listen);
  }, []);

  const colorOf = (i) => ROUTE_COLORS[noOf(result, i)];
  const lines = useMemo(() => (result?.routes ?? []).map((r) => lineOf(r.points)), [result]);
  const pick = (at) => { if (!editable) return; if (point === 'start') setPlaceName(''); setPoint(point, at); };
  const drag = (part) => (e) => { const p = e.target.getLatLng(); changePoints(part([p.lat, p.lng])); };
  const finishName = type === 'back' ? 'turning point' : 'finish';

  const working = Boolean(editing || progress);
  const stopWork = () => { cancelPlan(); setProgress(null); };
  const progressBox = progress && (
    <div className="flex items-center gap-3">
      <Hiker className="h-10 w-10" />
      <span className="flex-1 text-sm text-slate-700" aria-live="polite">{progressText}</span>
      <button type="button" className={BTN_SECONDARY + ' !py-2'} onClick={stopWork}>Cancel</button>
    </div>
  );
  const nameOfPoint = (p) => ({ start: 'the start', finish: `the ${finishName}`, waypoint: `waypoint ${p.n}` })[p.what];
  const small = BTN_SECONDARY + ' !py-1.5 !px-3';
  const showPoint = (p) => setTarget({ center: p.at });
  const without = (n) => waypoints.filter((_, i) => i !== n - 1);
  const { odd } = apart ?? {};
  // Without the odd one out, or from the other points on
  const apartBox = apart && !progress && (
    <div className="mb-2 grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
      <p>
        {odd && <><strong>{nameOfPoint(odd).replace(/^./, (c) => c.toUpperCase())} is {kmText(odd.km)} from {nameOfPoint(odd.next)}.</strong>{' '}</>}
        {tooLong ? `This route would be at least ${kmText(apart.leastKm)} long, but your limits allow about ${kmText(maxKm)}.`
          : `The map of this route has ${Number.isFinite(apart.parts) ? apart.parts : 'thousands of'} parts. Loading them takes very long, and the free map servers may stop answering.`}
      </p>
      <div className="flex flex-wrap gap-2">
        {odd?.what === 'start' && odd.next.what === 'waypoint' && <button type="button" className={BTN_PRIMARY + ' !py-1.5 !px-3'} onClick={() => { setPlaceName(''); changePoints({ start: odd.next.at, waypoints: without(odd.next.n) }); showPoint(odd.next); }}>Start at waypoint {odd.next.n}</button>}
        {odd?.what === 'start' && <button type="button" className={small} onClick={() => { setPlaceName(''); changePoints({ start: null }); }}>Set a new start</button>}
        {odd?.what === 'waypoint' && <button type="button" className={BTN_PRIMARY + ' !py-1.5 !px-3'} onClick={() => changePoints({ waypoints: without(odd.n) })}>Remove waypoint {odd.n}</button>}
        {odd && <button type="button" className={small} onClick={() => showPoint(odd)}>Show {nameOfPoint(odd)}</button>}
        {(!tooLong || apart.parts <= MANY_PARTS) && Number.isFinite(apart.parts) && <button type="button" className={small} disabled={!online} onClick={() => { setAgreed(apart.key); run(); }}>Search anyway</button>}
      </div>
    </div>
  );
  const farBox = farPlace && (
    <div className="mb-2 grid gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900" role="alert">
      <p><strong>{farPlace.name} is {kmText(farPlace.km)} from {farPlace.point === 'via' ? 'your trail' : 'your start'}.</strong> Do you want to start there?</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className={BTN_PRIMARY + ' !py-1.5 !px-3'} onClick={startAtPlace}>Start there</button>
        {farPlace.point !== 'via' && <button type="button" className={small} onClick={() => { setPoint(farPlace.point, farPlace.at); }}>{farPlace.point === 'finish' ? `Use it as the ${finishName}` : 'Add it as a waypoint'}</button>}
        <button type="button" className={small} onClick={() => setFarPlace(null)}>Only look at the map</button>
      </div>
    </div>
  );
  const errorBox = error && !(error.code === 'offline' && online) && (
    <p className="text-sm text-red-700">
      {errorText({ ...error, prepared })}
      {error.code === 'load' && error.detail && <span className="block text-xs text-slate-500 mt-1 break-words">{error.detail}</span>}
    </p>
  );

  return (
    <>
      <div className={`planner-map absolute inset-0 isolate ${editable ? 'is-editing' : ''} ${routeHidden ? 'route-hidden' : ''}`}>
            <MapContainer center={firstView.center} zoom={firstView.zoom} attributionControl className="h-full w-full" scrollWheelZoom>
              <Pane name="dayBands" style={{ zIndex: 390 }} />
              <Pane name="slope" style={{ zIndex: 420 }} />
              <Pane name="waterPoints" style={{ zIndex: 450 }} />
              <LayersControl position="topright"><BaseLayers shown={baseLayer} />{overlays}</LayersControl>
              <OfflineMap />
              {/* After a change to another type of route, a tap on an old line sets a point like anywhere else on the map */}
              {!sameType && lines.map((positions, i) => (
                <Polyline key={`o${i}`} positions={positions} className="planned-line" pathOptions={{ color: colorOf(i), weight: 4, opacity: 0.4 }} interactive={false} />
              ))}
              {sameType && lines.map((positions, i) => i !== chosen && (
                <Polyline key={`r${noOf(result, i)}`} positions={positions} className="planned-line" pathOptions={{ color: colorOf(i), weight: 4, opacity: 0.55 }} bubblingMouseEvents={false} eventHandlers={{ click: () => setChosen(i) }} />
              ))}
              {route && sameType && <EditableRoute key={`c${noOf(result, chosen)}`} route={route} positions={lines[chosen]} color={live && lines.length === 1 ? '#0f172a' : colorOf(chosen)} under={live} editing={editable} busy={Boolean(editing || progress) || drawNow} edits={edits} onEdit={edit} />}
              {drawNow && !editing && !progress && <DrawLine onDraw={edit} />}
              {editing?.draw && <Polyline positions={editing.draw} pathOptions={{ color: '#0f172a', weight: 4, dashArray: '6 7' }} interactive={false} />}
              {(editable || !route) && <>
              {start && form.startWithin > 0 && <Circle center={start} radius={form.startWithin * 1000} interactive={false} pathOptions={{ color: '#059669', weight: 2, fillOpacity: 0.05, dashArray: '6 6' }} />}
              {start && form.startWithin > 0 && (
                <CircleMarker key={`${start}/${form.startWithin}`} center={[start[0] + form.startWithin / 111.2, start[1]]} radius={1} interactive={false} pathOptions={{ stroke: false, fill: false }}>
                  <MapTooltip direction="top" permanent className="start-area">Start can be anywhere in this area</MapTooltip>
                </CircleMarker>
              )}
              {start && <Marker position={start} icon={pinIcon(type === 'loop' ? 'S' : 'A', '#059669')} draggable title="Start" eventHandlers={{ dragend: (e) => { setPlaceName(''); drag((at) => ({ start: at }))(e); } }} />}
              {type !== 'loop' && finish && <Marker position={finish} icon={pinIcon('B', '#1e293b')} draggable title={type === 'back' ? 'Turning point' : 'Finish'} eventHandlers={{ dragend: drag((at) => ({ finish: at })) }} />}
              {waypoints.map((at, i) => (
                <Marker key={`w${i}-${at}`} position={at} icon={pinIcon(i + 1, WAYPOINT_COLOR)} draggable title={`Waypoint ${i + 1}`}
                  eventHandlers={{ dragend: drag((to) => ({ waypoints: waypoints.map((x, k) => (k === i ? to : x)) })) }}>
                  <Popup closeButton={false}>
                    <button type="button" className="px-2 py-1 font-medium text-red-700" onClick={(e) => { e.stopPropagation(); /* or the map takes it as a tap and adds a point */ changePoints({ waypoints: waypoints.filter((_, k) => k !== i) }); }}>Remove waypoint {i + 1}</button>
                  </Popup>
                </Marker>
              ))}
              </>}
              {editing?.to && <Marker position={editing.to} icon={handleIcon} interactive={false} opacity={0.7} />}
              {layers}
              <ScaleControl position="bottomleft" metric imperial={false} />
              <MapEvents onPick={pick} onTouch={() => setAdded(null) /* the note may be in the way */} onView={(view) => change({ view })} onBase={onBaseLayer} />
              <MoveMap target={target} />
              <Measure points={measured?.points} heights={Boolean(measured?.heights)} range={live ? trailRange : null} on={ruler} off={drawNow} onDone={() => setRuler(false)} onMeasure={onMeasure} />
            </MapContainer>
            {ruler && !working && !editError && (
              <div className="absolute inset-x-14 top-2.5 z-[1001] flex justify-center pointer-events-none">
                <p className="rounded-2xl border border-slate-900 bg-white px-3 py-1.5 text-xs text-slate-700 shadow" role="status">Click two points on the map to measure between them, or drag from one to the other.</p>
              </div>
            )}
            {/* Looking and changing are apart: a tap on the map changes the route only while it is being edited, and this bar says so */}
            {!ruler && !working && !editError && editable && (
              <div className="absolute inset-x-14 top-2.5 z-[1000] flex justify-center pointer-events-none">
                <div className="pointer-events-auto flex max-w-lg items-center gap-2 rounded-2xl border border-emerald-600 bg-white/95 py-1 pl-3 pr-1 text-xs text-slate-700 shadow">
                  <div className="min-w-0" onClick={() => setHintOpen(!hintOpen)}>
                    <p className="font-semibold text-emerald-800">{route ? 'Editing route' : 'Planning a route'}</p>
                    <p className={hintOpen ? '' : 'line-clamp-1'} aria-live="polite">
            {drawNow ? 'Draw a line where the map has no path. Start and end it on your route or on a path. With two fingers you can move and zoom the map.'
              : point === 'via' ? 'Tap the map or drag the line to change the route.'
              : point === 'start' ? (start ? 'Tap the map to move the start, or drag its pin.' : 'Tap the map to set the start.')
              : point === 'finish' ? `Tap the map to ${finish ? 'move' : 'set'} the ${finishName}${finish ? ', or drag its pin' : ''}.`
                : `Tap the map to add a waypoint: the route will pass it.${waypoints.length ? ' Drag a pin to move it, tap it to remove it.' : ''}`}
                    </p>
                  </div>
                  <button type="button" data-help="map-done" className="shrink-0 rounded-xl bg-emerald-600 px-2.5 py-1.5 font-semibold text-white hover:bg-emerald-700" onClick={() => onEditing(false)}>Done</button>
                </div>
              </div>
            )}
            <div className="map-tools absolute left-[10px] z-[1000] flex flex-col flex-wrap content-start gap-1.5">
              {/* A route that cannot be seen cannot be edited either */}
              <MapButton help="map-edit" label={routeHidden ? 'Show the route first, to edit it' : editable ? 'Stop editing' : route ? 'Edit route' : 'Plan a route'} pressed={editable} disabled={routeHidden || working} onClick={() => { setRuler(false); onEditing(!editable); }}><path d="M2 14l.8-3.4L11 2.4a1.4 1.4 0 0 1 2 0l.6.6a1.4 1.4 0 0 1 0 2L5.4 13.2zM9.5 4l2.5 2.5" strokeWidth="1.6" /></MapButton>
              <MapButton help="map-full" label={full ? 'Back to normal view (Esc)' : 'Maximise the map'} onClick={() => onFull(!full)}>
                <path d={full ? 'M6 1v5H1M10 1v5h5M6 15v-5H1M10 15v-5h5' : 'M1 6V1h5M15 6V1h-5M1 10v5h5M15 10v5h-5'} />
              </MapButton>
              {onWhole && <MapButton help="map-whole" label="Show the whole route" onClick={onWhole}><path d="M3.6 12.4C8 12.4 4.5 7.6 8 7.6S11 3.6 12.4 3.6" /><circle cx="2.6" cy="12.6" r="1.1" fill="currentColor" stroke="none" /><circle cx="13.4" cy="3.4" r="1.1" fill="currentColor" stroke="none" /><path d="M1 5V1h4M15 11v4h-4" strokeWidth="1.6" /></MapButton>}
              {lines.length > 0 && (
                <div className="relative">
                  <MapButton help="map-eye" label={routeHidden ? 'Show the route' : 'Hide the route, to see the map below it'} onClick={() => { setDrawing(false); setUnseen(!routeHidden); }}>
                    <path d="M1 8c1.7-3 4.1-4.5 7-4.5S13.3 5 15 8c-1.7 3-4.1 4.5-7 4.5S2.7 11 1 8z" strokeWidth="1.5" /><circle cx="8" cy="8" r="2" strokeWidth="1.5" />
                    {routeHidden && <><path d="M2.5 14.5l11-13" stroke="var(--color-white)" strokeWidth="4.5" /><path d="M2.5 14.5l11-13" stroke="#dc2626" strokeWidth="1.8" /></>}
                  </MapButton>
                  <span role="status" className="pointer-events-none absolute left-full top-1/2 ml-1.5 -translate-y-1/2 whitespace-nowrap">
                    {routeHidden && <span className="block rounded-full bg-slate-900/85 px-2.5 py-1 text-xs font-semibold text-white shadow">Route hidden</span>}
                  </span>
                </div>
              )}
              {hasMouse && <MapButton help="map-measure" label={ruler ? 'Stop measuring (Esc)' : 'Measure between two points'} pressed={ruler} onClick={() => { setDrawing(false); setRuler(!ruler); }}><path d="M1.5 11 11 1.5 14.5 5 5 14.5zM4 8.5l1.5 1.5M6.5 6l2 2M9 3.5l1.5 1.5" strokeWidth="1.5" /></MapButton>}
              {editable && <>
              <MapButton help="map-undo" label="Undo" disabled={!past.length || Boolean(editing || progress)} onClick={undo}><path d="M5 2L2 5l3 3M2 5h7.5a4 4 0 0 1 0 8H6" /></MapButton>
              <MapButton label="Redo" disabled={!future.length || Boolean(editing || progress)} onClick={redo}><path d="M11 2l3 3-3 3M14 5H6.5a4 4 0 0 0 0 8H10" /></MapButton>
              <MapButton help="map-draw" label={drawNow ? 'Stop drawing (Esc)' : 'Draw a line where the map has no path'} pressed={drawNow} disabled={!canDraw || Boolean(editing || progress)} onClick={() => { setEditFailure(null); setRuler(false); setDrawing(!drawNow); }}><path d="M4.4 11.6L11.6 4.4" strokeDasharray="1.6 3" /><circle cx="2.8" cy="13.2" r="1.5" strokeWidth="1.5" /><circle cx="13.2" cy="2.8" r="1.5" strokeWidth="1.5" /></MapButton>
              <MapButton help="map-clear" label="Clear all: the route, all points and all limits" disabled={empty} onClick={clear}><path d="M2.5 4.2h11M6 4V2.3h4V4M4 4.4l.7 9.3h6.6l.7-9.3M6.8 7v4M9.2 7v4" strokeWidth="1.6" /></MapButton>
              </>}
            </div>
            {working && (
              <div className="absolute inset-x-14 top-3 z-[1001] flex justify-center pointer-events-none">
                <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border-2 border-emerald-600 bg-white shadow-lg px-4 py-3" role="status">
                  <Hiker />
                  <div>
                    <p className="font-semibold text-slate-900">{editing ? 'Changing the route…' : 'Finding routes…'}</p>
                    <p className="text-sm text-slate-600">{textOf(editing ? editing.progress : progress) || 'Starting…'}</p>
                    <button type="button" className="mt-0.5 text-sm underline text-slate-700" onClick={stopWork}>Cancel</button>
                  </div>
                </div>
              </div>
            )}
            {news.length > 0 && !working && !editError && (
              <div className={`absolute inset-x-14 ${editable ? 'top-14' : 'top-3'} z-[1001] flex justify-center pointer-events-none`}>
                <div className="pointer-events-auto flex flex-wrap items-center gap-x-3 rounded-2xl border-2 border-amber-400 bg-white shadow-lg px-3 py-1.5 sm:px-4 sm:py-2 text-xs sm:text-sm text-slate-800" role="status">
                  <span>{news.map((x) => <span key={x} className="block font-medium">{x}</span>)}{added.drawn && <span className="block">Nobody has confirmed that you can walk there.</span>}</span>
                  <button type="button" className="shrink-0 underline font-medium" onClick={undo}>Undo</button>
                  <button type="button" className="shrink-0 underline text-slate-600" onClick={() => setAdded(null)}>Close</button>
                </div>
              </div>
            )}
            {editError && !working && (
              <div className="absolute inset-x-14 top-3 z-[1001] flex justify-center pointer-events-none">
                <div className="pointer-events-auto flex items-center gap-3 rounded-2xl border-2 border-red-600 bg-white shadow-lg px-4 py-3 text-sm text-red-700" role="alert">
                  {editError}
                  <button type="button" className="shrink-0 underline text-slate-700" onClick={() => setEditFailure(null)}>Close</button>
                </div>
              </div>
            )}
            
            {/* Without the panel: what is needed to go on */}
            {!slot && (
              <div className="on-map-actions pointer-events-none absolute inset-x-2 bottom-7 z-[1000] flex flex-col items-center gap-2">
                {(farBox || apartBox) && <div className="pointer-events-auto max-w-lg shadow-lg">{farBox || apartBox}</div>}
                {errorBox && !progress && <div className="pointer-events-auto max-w-lg rounded-xl border border-red-300 bg-white px-3 py-2 shadow">{errorBox}</div>}
                {editable && !progress && !apart && ready && (!result || result.loaded || outdated) && (!result?.loaded || waypoints.length > 0) && (
                  <button type="button" className={BTN_PRIMARY + ' pointer-events-auto shadow-lg'} onClick={() => run({ again: Boolean(result && !result.loaded) })}>{result && !result.loaded ? 'Search again' : 'Find routes'}</button>
                )}
                {several && (
                  <RoutePills chosen={chosen} busy={working} onChoose={setChosen} onSave={save} onRemove={remove} onKeep={keep}
                    items={result.routes.map((r, i) => ({ key: r, title: titleOf(i), color: colorOf(i), saved: savedState(r, i), text: `${r.km.toFixed(1)} km${full && r.up !== null ? ` · ↑ ${Math.round(r.up)} m` : ''}` }))} />
                )}
              </div>
            )}
            {wantsEdit ? (
            <MapLegend open={legendOpen} onToggle={setLegendOpen} baseLayer={baseLayer} switches={switches}
              routes={(result?.routes ?? []).map((r, i) => ({ color: colorOf(i), label: `${result.loaded ? 'Your trail' : titleOf(i)}: ${r.km.toFixed(1)} km` }))}
              placed={Boolean(route?.vias.some((v) => !v.fixed))} road={Boolean(route && roadNote(route))} drawn={Boolean(route && drawnNote(route))} />
            ) : resultsLegend}
      </div>
      {slot && createPortal(
        <div>
          {note}
          {farBox || apartBox}
          {!online && <p className="mb-2 text-sm text-amber-800">{offlineText()} Finding places and routes needs the internet.{route && (prepared ? ' The route can be changed up to 4 km from the trail.' : ' The route can only be changed where its paths are saved: “Make available offline” in Plans does that.')}</p>}
          <div className="mb-3 flex gap-1 scroll-mt-16" role="tablist" aria-label="Find a route, or see the routes">
            {[['find', 'Find'], ['routes', result?.loaded ? 'Your trail' : `Routes${result?.routes.length > 1 ? ` (${result.routes.length})` : ''}`]].map(([id, label]) => (
              <button key={id} type="button" role="tab" id={`tab-${id}`} aria-selected={shownPanel === id} aria-controls="planPanel" disabled={id === 'routes' && !route} onClick={(e) => openPanel(id, e.currentTarget.parentElement)}
                className={`flex-1 rounded-full px-3 py-2 text-sm font-medium disabled:opacity-40 disabled:cursor-not-allowed ${shownPanel === id ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 border border-slate-200 hover:bg-slate-100'}`}>{label}</button>
            ))}
          </div>
          <div id="planPanel" role="tabpanel" aria-labelledby={`tab-${shownPanel}`}>
          {shownPanel === 'find' && (
          <div className={CARD}>
          <form onSubmit={search} data-help="find-place" className="flex gap-2 mb-2">
            <input type="search" className={INPUT} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a place" aria-label="Find a place" />
            <button type="submit" className={BTN_SECONDARY + ' !py-2 shrink-0'} disabled={!online || places === 'busy'}>Search</button>
          </form>
          {places === 'busy' && <p className={HINT + ' mb-2'}>Searching…</p>}
          {places === 'error' && <p className="text-sm text-red-700 mb-2">The place search did not answer. Try again, or tap the map.</p>}
          {Array.isArray(places) && (places.length === 0 ? <p className="text-sm text-slate-600 mb-2">No place with this name found.</p> : (
            <ul className="mb-2 divide-y divide-slate-200 rounded-xl border border-slate-200 bg-white overflow-hidden">
              {places.map((p) => (
                <li key={p.id}>
                  <button type="button" className="w-full text-left px-3 py-2 hover:bg-emerald-50" onClick={() => pickPlace(p)}>
                    <span className="block font-medium text-slate-900">{p.name}</span>
                    <span className="block text-xs text-slate-500 truncate">{p.detail}</span>
                  </button>
                </li>
              ))}
            </ul>
          ))}
          
          <div className="grid gap-4">
            <Choice name="Route type" options={TYPES} value={type} onChange={(v) => { change({ type: v }); setPicking(point === 'via' ? 'via' : nextPoint({ ...form, type: v })); }} />
            <div data-help="find-points" className="flex flex-wrap items-center gap-2 text-sm">
              <span className="text-slate-600">Set on the map:</span>
              {[
                ...(onTrail ? [['via', 'Point on your trail']] : []),
                ['start', `${type === 'loop' ? 'Start' : 'Start (A)'}${start ? ' ✓' : ''}`],
                ['waypoint', `Waypoints${waypoints.length ? `: ${waypoints.length}` : ''}`],
                ...(type === 'loop' ? [] : [['finish', `${type === 'back' ? 'Turning point (B)' : 'Finish (B)'}${finish ? ' ✓' : ''}`]]),
              ].map(([id, label]) => (
                <button key={id} type="button" aria-pressed={point === id} onClick={() => setPicking(id)}
                  className={`rounded-full border px-3 py-1 ${point === id ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'}`}>{label}</button>
              ))}
              {waypoints.length > 0 && <button type="button" className="underline text-slate-700" onClick={() => changePoints({ waypoints: [] })}>Remove all waypoints</button>}
              <button type="button" className="underline text-slate-700" onClick={useMyLocation}>Start at my location</button>
              {/* The same as the bin on the map */}
              <button type="button" className="inline-flex items-center gap-1 underline text-red-700 disabled:opacity-40 disabled:cursor-not-allowed" disabled={empty} onClick={clear}>
                <svg viewBox="0 0 16 16" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 4.2h11M6 4V2.3h4V4M4 4.4l.7 9.3h6.6l.7-9.3M6.8 7v4M9.2 7v4" /></svg>
                Clear all
              </button>
              {locating && <span className="text-slate-600">{locating}</span>}
            </div>

            <Select id="planWithin" label="Start of the route" options={START_WITHIN} value={form.startWithin} onChange={(startWithin) => change({ startWithin })} />

            <div className="grid grid-cols-2 gap-3">
              <LimitSlider id="planKm" label="Maximum length" unit="km" steps={KM_STEPS} value={form.km} onChange={(v) => change({ km: v })} />
              <LimitSlider id="planUp" label="Maximum ascent" unit="m" steps={UP_STEPS} value={form.up} onChange={(v) => change({ up: v })} />
            </div>

            <WildSlider value={form.wild} onChange={(wild) => change({ wild })} roads={form.roads} inOrder={inOrder} />
            {form.wild > 0 && <DetourSlider value={form.detour} onChange={(detour) => change({ detour })} limited={Boolean(km)} fills={type === 'loop' && !inOrder && Boolean(maxKm)} />}
            <details className="rounded-xl border border-slate-200 px-3 py-2">
              <summary data-help="find-paths" className="cursor-pointer text-sm font-medium text-slate-700">Roads, paths and difficulty
                <span className="block text-xs font-normal text-slate-500">Roads: {ROADS.find(([v]) => v === form.roads)?.[1].toLowerCase()} · {form.kinds.length ? KINDS.filter(([k]) => form.kinds.includes(k)).map(([, x]) => x.toLowerCase()).join(', ') : 'any path'}{form.footpaths && !onlyTracks ? ', footpaths first' : ''} · {form.difficulty === 'any' ? 'any difficulty' : `up to ${DIFFICULTY_CHOICES.find(([v]) => v === form.difficulty)?.[1].split(':')[0]}`}</span>
              </summary>
              <div className="mt-3 grid gap-4">
            <Select id="planRoads" label="Walking along roads" options={ROADS} value={form.roads} onChange={(roads) => change({ roads })} />
            <div role="group" aria-labelledby="planKinds">
              <p id="planKinds" className={LABEL}>Paths (choose one or more)</p>
              <div className="flex flex-wrap gap-2">
                {KINDS.map(([id, label]) => (
                  <label key={id} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-sm cursor-pointer ${form.kinds.includes(id) ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'}`}>
                    <input type="checkbox" className="accent-emerald-600" checked={form.kinds.includes(id)}
                      onChange={(e) => change({ kinds: KINDS.map(([k]) => k).filter((k) => (k === id ? e.target.checked : form.kinds.includes(k))) })} />
                    {label}
                  </label>
                ))}
              </div>
              <p className={HINT}>{form.kinds.length ? 'Other paths are used only if needed.' : 'Nothing chosen: any unpaved path.'}</p>
              <label className={`mt-3 flex items-center gap-2 text-sm ${onlyTracks ? 'text-slate-400' : 'text-slate-800 cursor-pointer'}`}>
                <input type="checkbox" role="switch" className="accent-emerald-600" checked={form.footpaths && !onlyTracks} disabled={onlyTracks} onChange={(e) => change({ footpaths: e.target.checked })} />
                Prefer footpaths over dirt tracks
              </label>
              <p className={HINT}>{onlyTracks ? 'Not possible while only dirt tracks are chosen.' : 'Dirt tracks still connect the footpaths. Routes can become longer.'}</p>
            </div>
            <div>
              <Select id="planDifficulty" label="Maximum trail difficulty" options={DIFFICULTY_CHOICES} value={form.difficulty} onChange={(difficulty) => change({ difficulty })} />
              <p className={HINT}>
                {form.difficulty === 'any' ? 'Grades of the hiking scale, T1 (easy) to T6 (difficult alpine).' : 'Harder or hardly visible trails are used only if there is no other way.'}
                {' '}Many paths have no grade on the map: they count as easy, and each route shows how much of it has none.
                {' '}Dots on OpenTopoMap: evenly spaced = T1, T2 or no grade, groups of three = T3 or T4, groups of two = T5 or T6.
              </p>
            </div>

              </div>
            </details>
            <div className="grid grid-cols-2 gap-3">
              <div className="col-span-2">
                <label className={LABEL} htmlFor="planBack">{type === 'direct' ? 'Arrive by' : 'Back by'}</label>
                <select id="planBack" className={INPUT} value={form.until} onChange={(e) => change({ until: e.target.value })}>
                  <option value="">No time limit</option>
                  <option value="sunset">Before sunset</option>
                  {times.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              </div>
              {byTime && (
                <>
                  <div>
                    <label className={LABEL} htmlFor="planDay">Date</label>
                    <input id="planDay" type="date" className={INPUT} value={day} onChange={(e) => e.target.value && onStartDateTime(`${e.target.value}T${time}`)} />
                  </div>
                  <div>
                    <label className={LABEL} htmlFor="planStart">Start</label>
                    <select id="planStart" className={INPUT} value={time} onChange={(e) => onStartDateTime(`${day}T${e.target.value}`)}>
                      {!times.includes(time) && <option value={time}>{time}</option>}
                      {times.map((t) => <option key={t} value={t}>{t}</option>)}
                    </select>
                  </div>
                  <p className={HINT + ' col-span-2 !mt-0'}>
                    {form.until === 'sunset' && !start ? 'Set the start on the map to see the time of sunset.'
                      : !back ? 'The sun does not set on this day there. Choose a time instead.'
                        : hours < 0.25 ? `That leaves no time to walk: ${form.until === 'sunset' ? `hiking stops at ${clock(back)}, before sunset` : 'the end is before the start'}.`
                          : `${hm(hours)} available${form.until === 'sunset' ? `, until ${clock(back)} (${stopBeforeSunset} min before sunset)` : ''}. Routes are measured at your own pace, breaks and climbs included.`}
                  </p>
                </>
              )}
              <p className={HINT + ' col-span-2 !mt-0'}>
                {inOrder ? `The route takes the shortest way from each waypoint to the next, but does not go back the way it came if there is another way${form.wild ? '. “Wild route” may lead it around loud places' : ''}. The length, ascent and time are only checked.`
                  : type !== 'loop' ? `All three can be left empty.${type === 'back' ? ' They count for out and back together.' : ''}`
                  : maxKm ? 'The loop comes as close to the length or time as the paths and the ascent allow.'
                    : 'Without a length or time, the loop is planned around the waypoints, as short as they and the road limit allow.'}
              </p>
            </div>
            {waypoints.length > 1 && <Select id="planOrder" label="Pass the waypoints" options={ORDERS} value={form.order} onChange={(order) => change({ order })} />}

            {large && !progress && <p className="text-sm text-amber-800">This is a large area. Loading its map can take several minutes, and may be too much for a phone. The smallest streets are left out.</p>}
            {!online && <p className="text-sm text-amber-800">{offlineText()} Finding routes needs the internet.</p>}
            {start && !planable && type === 'loop' && <p className={`text-sm ${result?.loaded ? 'text-slate-600' : 'text-amber-800'}`}>{result?.loaded ? 'To find other loops from this start, add' : 'Add'} at least one waypoint on the map, or enter a length or time.</p>}
          </div>
          {/* Always in view, however long the settings are */}
          <div className="sticky -bottom-3 z-10 mt-4 -mx-4 -mb-4 sm:-mx-5 sm:-mb-5 grid gap-2 rounded-b-2xl border-t border-slate-200 bg-white px-4 py-3 sm:px-5">
            {!others && errorBox}
            {apart && !progress && (
              <p className="text-sm text-amber-800">The points are too far apart. See the note above.</p>
            )}
            {progress && !others ? progressBox : <button type="button" data-help="find-go" className={BTN_PRIMARY} disabled={!ready || Boolean(progress)} onClick={() => run()}>Find routes</button>}
          </div>
          </div>
          )}

          {shownPanel === 'routes' && (
            <div className={CARD}>
              <h3 className="font-semibold text-slate-900 mb-2">{result.loaded ? (route.vias.length || !unchanged ? 'Your trail, changed' : 'Your trail') : result.routes.length === 1 ? (result.nos ? 'Your route' : 'One route found') : `${result.routes.length} routes to compare`}</h3>
              {outdated && (
                <div className="mb-3 flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <span className="flex-1">You changed the settings. These routes are from before.</span>
                  <button type="button" className={BTN_PRIMARY + ' !py-1.5 !px-3 shrink-0'} disabled={!ready || Boolean(progress)} onClick={() => run({ again: true })}>Search again</button>
                </div>
              )}
              {outdated && others && (progressBox || errorBox) && <div className="mb-3">{progressBox || errorBox}</div>}
              {single && (
                <div role="status" className="mb-3 grid justify-items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <span>With the changed settings only one route was found, so there is nothing to compare. Your {single.had} routes from before are kept.</span>
                  <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3'} onClick={goBack}>Back to the routes before</button>
                </div>
              )}
              {result.type === 'loop' && result.routes.every((r) => r.short) && (
                <p className="mb-2 text-sm text-amber-800">No loop close to {[result.req.limit.km && `${result.req.limit.km} km`, result.byTime && 'the time you have'].filter(Boolean).join(' or ')} was found. These are the longest.</p>
              )}
              {result.type === 'loop' && result.req?.waypoints.length > 0 && (tooFar || !roadsEverywhere) && result.routes.every((r) => r.vias.every((v) => v.fixed) && (r.overRoadM > 0 || r.overUpM >= 1 || r.tooHardM > 0 || r.overKm || r.overTime)) && (
                <p className="mb-2 text-sm text-amber-800">{result.req.inOrder ? 'The way through your waypoints in this order does not keep all your limits.' : 'No loop through these waypoints keeps all your limits. These come nearest.'}{tooFar && !result.req.inOrder && ` The shortest loop found through ${result.req.waypoints.length === 1 ? 'your waypoint' : `all ${result.req.waypoints.length} waypoints`} is ${tooFar}. Remove or move a waypoint, or raise the limit.`}</p>
              )}
              {roadsEverywhere && (
                <div className="mb-3 grid justify-items-start gap-2 text-sm text-amber-800">
                  <span>Every loop from this start needs more road than you allow.</span>
                  <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3 shrink-0'} disabled={!ready || Boolean(progress)} onClick={moveStart}>Find a better start within 3 km</button>
                </div>
              )}
              {result.detours?.map((d) => (
                <p key={d.from} className="mb-2 text-sm text-amber-800">
                  The map has no direct way from {d.from ? `waypoint ${d.from}` : 'the start'} to {d.to === null ? (result.type === 'loop' ? 'the start' : result.type === 'back' ? 'the turning point' : 'the finish') : `waypoint ${d.to}`}: {metresText(d.m)} of walking for {metresText(d.line)} in a straight line.
                </p>
              ))}
              {result.moved.map((p) => p.m > (result.req.inOrder ? 50 : 100) && (p.what !== 'start' || !(result.req.startWithin > 0)) && (
                <p key={p.n} className="mb-2 text-sm text-amber-800">
                  {p.what === 'waypoint' ? `Waypoint ${p.n}` : `The ${p.what === 'start' ? 'start' : result.type === 'back' ? 'turning point' : 'finish'}`} was moved {metresText(p.m)} to the nearest path that may be walked{p.military && ', because the chosen point is inside a mapped military area'}.
                </p>
              ))}
              <div className="grid gap-2">
                {result.routes.map((r, i) => <RouteCard key={i} route={trailHours ? { ...r, hours: trailHours[i] } : r} wild={result.req?.wild} base={result.base} title={titleOf(i)} index={noOf(result, i)} chosen={i === chosen} onChoose={() => setChosen(i)} type={result.type} mixed={!result.routes.every((x) => x.short)} byTime={result.byTime} start={new Date(result.startAt)} back={result.type === 'direct' ? 'arrive' : 'back'}
                  ticked={canTick ? ticks.includes(i) : null} onTick={ticks.includes(i) || ticks.length < MAX_COMPARED ? () => setTicks((old) => (old.includes(i) ? old.filter((x) => x !== i) : [...old, i].sort())) : null}
                  onTurn={result.type === 'back' ? null : working ? 'busy' : () => turn(i)} onSave={() => save(i)} saved={savedState(r, i)}
                  onRemove={several ? (working ? 'busy' : () => remove(i)) : null} onKeep={several ? (working ? 'busy' : () => keep(i)) : null}
                  onAround={working ? null : ({ lo, hi, at }) => edit({ around: { lo, hi, at } })} />)}
              </div>
              {!outdated && (
                <div className="mt-3 grid gap-2">
                  {progress && others ? progressBox : (
                    <div className="flex flex-wrap gap-2">
                      {!result.loaded && <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3'} disabled={!ready || Boolean(progress)} onClick={() => run({ more: true })}>Show other routes</button>}
                      {result.routes.length > 1 && <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3'} disabled={!canGoOn || picks.length < 2} onClick={() => goOn('compare')}>{picks.length > 1 && canTick ? `Compare ${picks.length} routes` : 'Compare the routes'}</button>}
                      {result.before && !single && <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3'} onClick={goBack}>{result.before.loaded ? 'Back to your trail' : 'Back to the routes before'}</button>}
                    </div>
                  )}
                  {canTick && picks.length < 2 && <p className={HINT + ' !mt-0'}>To compare, tick two or three routes.</p>}
                  {others && errorBox}
                </div>
              )}
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-slate-600">
                {editing && <Hiker className="h-10 w-10" />}
                <p className="min-w-48 flex-1 basis-3/5" aria-live="polite">
                  {editing ? textOf(editing.progress) || 'Changing the route…' : result.loaded ? 'Change the trail: tap the map where it should pass, or drag its line. Drag a white dot to move it, tap it to remove it. The button with the dashed line on the map draws a line where there is no path. For a different route, set waypoints and limits under Find.' : 'Change the chosen route: drag its line on the map. On a phone, tap the line first, then drag the white dot; tap a dot to remove it. It goes where you put it, also on a road. The button with the dashed line on the map draws a line where there is no path.'}
                </p>
                {past[past.length - 1]?.route && !editing && <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3 shrink-0'} onClick={undo}>Undo route change</button>}
              </div>
              {heightsFound && result.loaded && <p className={HINT}>The file has no heights. They were looked up: Terrain Tiles (Mapzen, SRTM) or Open-Meteo.</p>}
              {editError && <p className="mt-2 text-sm text-red-700">{editError}</p>}
              {!route.loaded && <RouteDetails route={route} />}
              {recorded && !unchanged && <p className="mt-2 text-sm text-amber-800">Your recorded times belong to the recorded trail. With this route, Planned vs Actual is not available.</p>}
              <label className={LABEL + ' mt-4'} htmlFor="planName">Name</label>
              <input id="planName" className={INPUT} value={names[chosen] ?? autoName} onChange={(e) => { setNames({ ...names, [chosen]: e.target.value }); if (route === current && e.target.value.trim()) onRename(e.target.value.trim()); }} />
              {offlineButton && <div className="mt-3">{offlineButton}</div>}
              {!(result.loaded && unchanged && !route.vias.length) && <p className={HINT + ' !mt-3'}>{result.loaded ? 'The changed parts are from' : 'From'} OpenStreetMap, not checked on the ground. A new fence, a locked gate or a closed firing zone may not be on the map: check locally before you go. Heights: Terrain Tiles (Mapzen, SRTM) or Open-Meteo.</p>}
            </div>
          )}
          </div>
        </div>, slot)}
      {removal && past[past.length - 1] === removal.entry && !working && (
        <RemovedNote key={past.length} text={removal.text} onUndo={undo} onClose={() => setRemoval(null)} />
      )}
      {asking && (
        <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={() => setAsking(null)}>
          <div role="dialog" aria-modal="true" aria-labelledby="oldRouteTitle" className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-xl p-4 sm:p-6" onClick={(e) => e.stopPropagation()}>
            <h2 id="oldRouteTitle" className="text-lg font-semibold mb-2">The changes have not been calculated yet</h2>
            <p className="text-sm text-slate-600">The route on the map is from before you changed points or settings. Do you want to calculate it first, or compare the routes as they are?</p>
            <div className="mt-4 flex flex-wrap justify-end gap-2">
              <button type="button" className={BTN_SECONDARY} onClick={() => { setAsking(null); leave(); }}>Compare as they are</button>
              <button type="button" autoFocus className={BTN_PRIMARY} disabled={!ready} onClick={() => { setAsking(null); calculateFirst(); }}>Calculate first</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
