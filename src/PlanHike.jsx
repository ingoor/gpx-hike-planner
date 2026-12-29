// Plan a hike without a file (#107, #110): choose a start on the map, a loop, a route from A to B or out and back,
// and limits; compare up to three routes, change one by dragging its line (#108), and open it in the analysis
// or save it as GPX.
import { useEffect, useMemo, useRef, useState } from 'react';
import { Circle, LayersControl, MapContainer, Marker, Polyline, Popup, ScaleControl, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { BaseLayers } from './BaseLayers.jsx';
import { BTN_PRIMARY, BTN_SECONDARY, CARD, HINT, INPUT, LABEL } from './ui.jsx';
import { sunTimes } from './daylight.js';
import { buildRouteGpx, downloadText } from './gpxExport.js';
import { safeFileName } from './planShare.js';
import { FULL_CELLS, cellsFor } from './routeData.js';
import { cancelPlan, findPlaces, loadPlannerForm, planRoutes, savePlannerForm } from './planner.js';

const ROUTE_COLORS = ['#dc2626', '#2563eb', '#9333ea'];
const FIRST_VIEW = { center: [31.8, 35.0], zoom: 8 };

const TYPES = [['loop', 'Loop'], ['direct', 'A to B'], ['back', 'Out and back']];
const START_WITHIN = [[0, 'Exactly at the pin'], ...[1, 2, 3, 5, 10].map((km) => [km, `Best start within ${km} km of the pin`])];
const LIMITS = [['km', 'Length'], ['time', 'Time']];
const ROADS = [
  [0, 'Only cross roads'], [250, 'Up to 250 m'], [500, 'Up to 500 m'], [1000, 'Up to 1 km'], [2000, 'Up to 2 km'], [5000, 'Up to 5 km'],
  [null, 'Roads do not matter'],
];
const KINDS = [['track', 'Dirt tracks'], ['path', 'Single-track paths'], ['marked', 'Marked trails']];
const DIFFICULTY_CHOICES = [['any', 'Any trail'], ['noDifficult', 'No difficult or exposed trails'], ['easy', 'Easy paths only']];

const DEFAULTS = { type: 'loop', limitBy: 'km', km: '15', roads: 500, kinds: [], difficulty: 'any', backBy: 'sunset', startWithin: 0 };

const ERRORS = {
  noPaths: 'No paths found near the start. Choose a start nearer to a trail or road.',
  noRoute: 'No walkable route found between these two points. A private area, a locked gate or a road without a crossing may be in the way.',
  noLoop: 'No loop found with these limits. Try a longer loop, more road, another start, or "Best start within 3 km of the pin".',
  deadEnd: 'The start is on a dead end, far from any loop. Choose another start, or "Best start within 3 km of the pin".',
  noLoopMilitary: 'No loop found. Much of this area is a mapped military area, and those are never used. Choose another start, or a shorter loop.',
  noEdit: 'No path leads through that point. The route was not changed.',
  military: 'A chosen point is inside a mapped military area, and those are never used. Choose a point outside it.',
  load: 'The map data could not be loaded. The free OpenStreetMap servers may be busy: try again in a minute, or plan a shorter route.',
  crash: 'The search stopped, probably because this device ran out of memory. Try a shorter route, or use a computer.',
};

// What was planned last stays while the app is open, so "Choose another file" leads back to the same routes
let kept = { result: null, chosen: 0, place: '' };

const clock = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
const hm = (hours) => { const min = Math.round(hours * 60); return `${Math.floor(min / 60)} h ${min % 60} min`; };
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

const handleIcon = L.divIcon({
  className: '', iconSize: [36, 36], iconAnchor: [18, 18],
  html: '<div style="width:36px;height:36px;display:flex;align-items:center;justify-content:center"><div style="width:18px;height:18px;border-radius:50%;background:#fff;border:4px solid #0f172a;box-shadow:0 1px 4px rgba(0,0,0,.5)"></div></div>',
});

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
function EditableRoute({ route, positions, color, busy, edits, onEdit }) {
  const map = useMap();
  const [held, setHeld] = useState(null); // { m, at }: the point tapped on the line, not dragged yet
  const shown = held?.route === route ? held : null;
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
      onEdit({ at: m, to: map.mouseEventToLatLng(ev) });
    };
    map.on('mousemove', move);
    document.addEventListener('mouseup', up);
  };
  const tap = (e) => { if (!busy) { const m = metresAlong(route.points, e.latlng); setHeld({ route, m, at: pointAlong(route.points, m) }); } };
  return (
    <>
      <Polyline positions={positions} pathOptions={{ color, weight: 6, opacity: 0.9 }} interactive={false} />
      {/* A wide invisible line is easier to take hold of */}
      <Polyline positions={positions} pathOptions={{ color, weight: 26, opacity: 0 }} bubblingMouseEvents={false}
        eventHandlers={{ mousedown: grab, click: tap }} />
      {shown && (
        <Marker position={shown.at} icon={handleIcon} draggable={!busy} title="Drag to change the route"
          eventHandlers={{ dragend: (e) => { const to = e.target.getLatLng(); setHeld(null); onEdit({ at: shown.m, to }); } }} />
      )}
      {route.vias.map((v, i) => (
        <Marker key={`${edits}-${i}`} position={pointAlong(route.points, v.m)} icon={handleIcon} draggable={!busy} title="Drag to move, tap to remove"
          eventHandlers={{ dragend: (e) => onEdit({ index: i, to: e.target.getLatLng() }) }}>
          <Popup closeButton={false}>
            <button type="button" className="px-2 py-1 font-medium text-red-700" disabled={busy} onClick={() => onEdit({ index: i, to: null })}>Remove this point</button>
          </Popup>
        </Marker>
      ))}
    </>
  );
}

function MapEvents({ onPick, onView, onBase }) {
  const map = useMapEvents({
    click: (e) => onPick([e.latlng.lat, e.latlng.lng]),
    moveend: () => { const c = map.getCenter(); onView({ center: [c.lat, c.lng], zoom: map.getZoom() }); },
    baselayerchange: (e) => { if (map.getContainer().isConnected) onBase(e.name); },
  });
  return null;
}

// Moves the map: to a place, or to show all routes. The map also follows size changes of its box.
function MoveMap({ target }) {
  const map = useMap();
  useEffect(() => {
    if (!target) return;
    if (target.bounds) map.fitBounds(target.bounds, { padding: [30, 30] });
    else map.setView(target.center, Math.max(map.getZoom(), target.zoom ?? 14));
  }, [map, target]);
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

function Choice({ name, options, value, onChange }) {
  return (
    <div className="flex rounded-xl border border-slate-300 overflow-hidden" role="radiogroup" aria-label={name}>
      {options.map(([id, label]) => (
        <button key={id} type="button" role="radio" aria-checked={value === id} onClick={() => onChange(id)}
          className={`flex-1 px-3 py-2 text-sm font-medium ${value === id ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'}`}>
          {label}
        </button>
      ))}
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
function RouteCard({ route, index, chosen, onChoose, type, mixed, byTime, start, back }) {
  const color = ROUTE_COLORS[index];
  return (
    <button type="button" aria-pressed={chosen} onClick={onChoose}
      className={`w-full text-left rounded-xl border p-3 ${chosen ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 bg-white hover:border-emerald-400'}`}>
      <span className="flex items-center gap-2 font-semibold text-slate-900">
        <span className="inline-block w-6 h-1.5 rounded-full" style={{ background: color }} aria-hidden="true" />
        Route {index + 1}: {route.km.toFixed(1)} km
        <span className="ml-auto">{hm(route.hours)}</span>
      </span>
      <span className="mt-1 block text-sm text-slate-600">
        {route.up === null ? 'Climb unknown' : `↑ ${Math.round(route.up)} m · ↓ ${Math.round(route.down)} m`}
        {' · '}on roads {metresText(route.roadM)}
        {byTime && start && ` · ${back} at ${clock(new Date(start.getTime() + route.hours * 3600000))}`}
      </span>
      {route.from && (
        <span className="mt-1 block text-sm text-slate-600">
          Starts {metresText(route.from.m)} from your pin{route.from.parkingM !== null && `, car park ${route.from.parkingM < 50 ? 'right there' : `${metresText(route.from.parkingM)} away`}`}
        </span>
      )}
      {type === 'loop' && route.vias.length === 0 && route.repeatM > 50 && (
        <span className="mt-1 block text-sm text-slate-600">The first {metresText(route.repeatM)} from the start to the loop are also the way back</span>
      )}
      {mixed && route.short && route.vias.length === 0 && <span className="mt-1 block text-sm text-slate-600">Shorter, but keeps your road limit</span>}
      {(route.overRoadM > 0 || route.overLimit) && (
        <span className="mt-1 block text-sm text-amber-800">
          {[route.overRoadM > 0 && `${metresText(route.overRoadM)} more on roads than your limit`, route.overLimit && (byTime ? 'takes longer than your time' : 'longer than your limit')].filter(Boolean).join('; ')}
        </span>
      )}
    </button>
  );
}

function RouteDetails({ route }) {
  const share = (m) => `${Math.round((m / (route.km * 1000)) * 100)} %`;
  const kinds = [['crossing', 'Larger roads crossed'], ['gate', 'Gates without access information'], ['ford', 'Fords'], ['tunnel', 'Tunnels and underpasses'], ['hard', 'Difficult or hardly visible trail']];
  return (
    <div className="mt-3 text-sm text-slate-700">
      <p>
        Single track {share(route.pathM)} · marked trails {share(route.markedM)} · surface not mapped {share(route.unknownM)}
        {route.repeatM > 100 && ` · walked twice ${metresText(route.repeatM)}`}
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

// pace: { movingSpeed, packWeight, bodyWeight, breakPerKm, breakPer100m, packBreakRate } from Hike Plan Parameters
export default function PlanHike({ pace, startDateTime, onStartDateTime, stopBeforeSunset, times, baseLayer, onBaseLayer, online, onOpen, onBack }) {
  const [form, setForm] = useState(() => ({ ...DEFAULTS, start: null, finish: null, view: FIRST_VIEW, ...loadPlannerForm() }));
  const change = (part) => setForm((f) => ({ ...f, ...part }));
  useEffect(() => { savePlannerForm(form); }, [form]);
  const { type, limitBy, start, finish } = form;
  const [firstView] = useState(form.view);

  const [picking, setPicking] = useState(start ? 'finish' : 'start'); // the point the next tap on the map sets
  const point = type === 'loop' ? 'start' : picking;
  const setPoint = (which, at) => {
    change({ [which]: at });
    if (which === 'start' && !finish) setPicking('finish');
  };
  const [target, setTarget] = useState(null);

  const [query, setQuery] = useState('');
  const [places, setPlaces] = useState(null); // null | 'busy' | 'error' | [{ name, detail, lat, lon }]
  const [placeName, setPlaceName] = useState(kept.place);
  const search = async (e) => {
    e.preventDefault();
    if (!query.trim()) return;
    setPlaces('busy');
    try { setPlaces(await findPlaces(query.trim())); } catch { setPlaces('error'); }
  };
  const pickPlace = (p) => {
    const at = [p.lat, p.lon];
    if (point === 'start') setPlaceName(p.name);
    setPoint(point, at);
    setTarget({ center: at });
    setPlaces(null);
    setQuery('');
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
  const back = useMemo(() => {
    if (form.backBy !== 'sunset') return new Date(`${day}T${form.backBy}`);
    if (!start) return null;
    const { sunset } = sunTimes(startDate, ...start);
    return sunset && new Date(sunset.getTime() - stopBeforeSunset * 60000);
  }, [form.backBy, day, start, startDate, stopBeforeSunset]);
  const hours = back ? (back.getTime() - startDate.getTime()) / 3600000 : null;

  const km = Number(form.km);
  const byTime = limitBy === 'time';
  // Longest walk that fits in the time on flat ground: how large an area to look at
  const flatKm = hours > 0 ? hours / (1 / pace.movingSpeed + pace.breakPerKm / 60) : 0;
  const limit = byTime ? { hours } : km > 0 ? { km } : {};
  const req = {
    type, start, finish: type === 'loop' ? null : finish, limit, startWithin: form.startWithin, maxKm: byTime ? flatKm : km,
    roads: form.roads, kinds: form.kinds, difficulty: form.difficulty, pace,
  };
  const limitOk = byTime ? hours >= 0.25 : km > 0 || (type !== 'loop' && form.km === '');
  const ready = Boolean(start && (type === 'loop' || finish) && limitOk && online);
  const large = useMemo(() => {
    const maxKm = byTime ? flatKm : km;
    if (!start || (type === 'loop' ? !(maxKm > 0) : !finish)) return false;
    return maxKm > 1000 || cellsFor({ type, start, finish, maxKm, startWithin: form.startWithin }).size > FULL_CELLS;
  }, [type, start, finish, byTime, flatKm, km, form.startWithin]);

  // ---------- Search ----------
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState(null);
  const [result, setResult] = useState(kept.result); // { routes, moved, byTime, startAt, type }
  const [chosen, setChosen] = useState(kept.chosen);
  const [name, setName] = useState(null); // typed by the person; null = a name made from the route
  useEffect(() => { kept = { result, chosen, place: placeName }; }, [result, chosen, placeName]);
  useEffect(() => () => cancelPlan(), []); // leaving the screen ends the search
  const mapRef = useRef(null);
  const run = async (wish = req) => {
    setError(null);
    setResult(null);
    setName(null);
    setProgress({ stage: 'start' });
    try {
      const { routes, moved } = await planRoutes(wish, setProgress);
      setResult({ routes: routes.map((r) => ({ ...r, earlier: [] })), moved, byTime, startAt: startDateTime, type, req: wish });
      setChosen(0);
      setTarget({ bounds: L.latLngBounds(routes.flatMap((r) => r.points.map((p) => [p.lat, p.lon]))) });
      // The map with the routes right below or beside it
      setTimeout(() => mapRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
    } catch (e) {
      if (e.code !== 'cancelled') setError(e);
      else return;
    }
    setProgress(null);
  };
  // Changes the chosen route by hand: { at, to } a point dragged off the line, { index, to } a point set before
  const [editing, setEditing] = useState(false);
  const [edits, setEdits] = useState(0); // counts every try, so a point whose move failed goes back to its place
  const [editError, setEditError] = useState('');
  const putRoute = (r) => { setResult((old) => ({ ...old, routes: old.routes.map((x, i) => (i === chosen ? r : x)) })); setName(null); };
  const edit = async ({ at = null, index = null, to }) => {
    const old = result.routes[chosen];
    const { track, vias, points } = old;
    setEditing(true);
    setEditError('');
    try {
      const line = points.map((p) => [p.lat, p.lon]);
      const hold = pointAlong(points, index === null ? at : vias[index].m);
      const { route: changed } = await planRoutes(result.req, () => {}, { track, vias, at, index, to: to && [to.lat, to.lng], points: line, hold });
      putRoute({ ...changed, from: old.from, earlier: [...old.earlier, old] });
    } catch (e) {
      if (e.code !== 'cancelled') setEditError(ERRORS[e.code] ?? ERRORS.load);
    }
    setEdits((n) => n + 1);
    setEditing(false);
  };
  const progressText = progress && {
    start: 'Starting…',
    load: `Loading paths${progress.parts > 1 ? `, part ${progress.part} of ${progress.parts}` : ''}… ${progress.mb ? `${progress.mb.toFixed(1)} MB` : 'waiting for the map server'}`,
    parking: 'Looking for car parks…',
    heights: 'Loading heights…',
    network: 'Building the path network…',
    search: `Searching routes… ${progress.found || 0} found`,
  }[progress.stage];

  const route = result?.routes[chosen];
  const outdated = Boolean(result) && JSON.stringify(result.req) !== JSON.stringify(req);
  const sameType = result?.type === type;
  const roadsEverywhere = result?.type === 'loop' && !outdated && !(result.req.startWithin > 0) && result.routes.every((r) => r.overRoadM > 0);
  const moveStart = () => { change({ startWithin: 3 }); run({ ...req, startWithin: 3 }); };
  const autoName = route ? `${{ loop: 'Loop', direct: 'Route', back: 'Out and back' }[result.type]} ${route.km.toFixed(1)} km${placeName ? ` ${placeName}` : ''}` : '';
  const routeName = (name ?? autoName).trim() || autoName;
  const gpx = () => buildRouteGpx(routeName, route.points);
  const fileName = `${safeFileName(routeName)}.gpx`;
  const open = () => {
    if (result.byTime) onStartDateTime(result.startAt);
    onOpen(new File([gpx()], fileName, { type: 'application/gpx+xml' }), { oneDay: result.byTime });
  };

  const lines = useMemo(() => (result?.routes ?? []).map((r) => r.points.map((p) => [p.lat, p.lon])), [result]);
  const pick = (at) => { if (point === 'start') setPlaceName(''); setPoint(point, at); };

  return (
    <section>
      <button type="button" className="text-sm text-slate-600 underline" onClick={onBack}>← Back to the file screen</button>
      <h2 className="text-2xl font-semibold mt-2 mb-3">Plan a new hike</h2>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_24rem]">
        <div className="lg:sticky lg:top-18 self-start scroll-mt-16" ref={mapRef}>
          <form onSubmit={search} className="flex gap-2 mb-2">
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
          <p className="text-sm text-slate-600 mb-2" aria-live="polite">
            {point === 'start' ? (start ? 'Tap the map to move the start, or drag its pin.' : 'Tap the map to set the start.') : `Tap the map to ${finish ? 'move' : 'set'} the ${type === 'back' ? 'turning point' : 'finish'}${finish ? ', or drag its pin' : ''}.`}
          </p>
          <div className="h-[45vh] lg:h-[70vh] rounded-2xl overflow-hidden border border-slate-200 relative z-0">
            <MapContainer center={firstView.center} zoom={firstView.zoom} className="h-full w-full" scrollWheelZoom>
              <LayersControl position="topright"><BaseLayers shown={baseLayer} /></LayersControl>
              {/* After a change to another type of route, a tap on an old line sets a point like anywhere else on the map */}
              {!sameType && lines.map((positions, i) => (
                <Polyline key={`o${i}`} positions={positions} pathOptions={{ color: ROUTE_COLORS[i], weight: 4, opacity: 0.4 }} interactive={false} />
              ))}
              {sameType && lines.map((positions, i) => i !== chosen && (
                <Polyline key={`r${i}`} positions={positions} pathOptions={{ color: ROUTE_COLORS[i], weight: 4, opacity: 0.55 }} bubblingMouseEvents={false} eventHandlers={{ click: () => setChosen(i) }} />
              ))}
              {route && sameType && <EditableRoute key={`c${chosen}`} route={route} positions={lines[chosen]} color={ROUTE_COLORS[chosen]} busy={editing || Boolean(progress)} edits={edits} onEdit={edit} />}
              {start && form.startWithin > 0 && <Circle center={start} radius={form.startWithin * 1000} interactive={false} pathOptions={{ color: '#059669', weight: 2, fillOpacity: 0.05, dashArray: '6 6' }} />}
              {start && <Marker position={start} icon={pinIcon(type === 'loop' ? 'S' : 'A', '#059669')} draggable title="Start" eventHandlers={{ dragend: (e) => { const p = e.target.getLatLng(); setPlaceName(''); change({ start: [p.lat, p.lng] }); } }} />}
              {type !== 'loop' && finish && <Marker position={finish} icon={pinIcon('B', '#1e293b')} draggable title="Finish" eventHandlers={{ dragend: (e) => { const p = e.target.getLatLng(); change({ finish: [p.lat, p.lng] }); } }} />}
              <ScaleControl position="bottomleft" metric imperial={false} />
              <MapEvents onPick={pick} onView={(view) => change({ view })} onBase={onBaseLayer} />
              <MoveMap target={target} />
            </MapContainer>
          </div>
        </div>

        <div className="grid gap-4 self-start">
          <div className={CARD + ' grid gap-4'}>
            <Choice name="Route type" options={TYPES} value={type} onChange={(v) => { change({ type: v }); setPicking(v !== 'loop' && start ? 'finish' : 'start'); }} />
            <div className="flex flex-wrap items-center gap-2 text-sm">
              {type !== 'loop' && (
                <>
                  <span className="text-slate-600">Set on the map:</span>
                  {[['start', 'Start (A)', start], ['finish', type === 'back' ? 'Turning point (B)' : 'Finish (B)', finish]].map(([id, label, set]) => (
                    <button key={id} type="button" aria-pressed={picking === id} onClick={() => setPicking(id)}
                      className={`rounded-full border px-3 py-1 ${picking === id ? 'border-emerald-600 bg-emerald-50 text-emerald-800' : 'border-slate-300 text-slate-700 hover:bg-slate-100'}`}>{label}{set && ' ✓'}</button>
                  ))}
                </>
              )}
              <button type="button" className="underline text-slate-700" onClick={useMyLocation}>Start at my location</button>
              {locating && <span className="text-slate-600">{locating}</span>}
            </div>

            <Select id="planWithin" label="Start of the route" options={START_WITHIN} value={form.startWithin} onChange={(startWithin) => change({ startWithin })} />

            <div>
              <p className={LABEL}>Plan by</p>
              <Choice name="Plan by" options={LIMITS} value={limitBy} onChange={(v) => change({ limitBy: v })} />
            </div>
            {!byTime && (
              <div>
                <label className={LABEL} htmlFor="planKm">Maximum length (km)</label>
                <input id="planKm" type="number" inputMode="decimal" min="1" step="1" className={INPUT} value={form.km} onChange={(e) => change({ km: e.target.value })} />
                <p className={HINT}>{type === 'loop' ? 'Loops come as close to this as the paths allow, never over it.' : `${type === 'back' ? 'Out and back together. ' : ''}Leave empty for no maximum.`}</p>
              </div>
            )}
            {byTime && (
              <div className="grid grid-cols-2 gap-3">
                <div className="col-span-2">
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
                <div>
                  <label className={LABEL} htmlFor="planBack">{type === 'direct' ? 'Arrive by' : 'Back by'}</label>
                  <select id="planBack" className={INPUT} value={form.backBy} onChange={(e) => change({ backBy: e.target.value })}>
                    <option value="sunset">Before sunset</option>
                    {times.map((t) => <option key={t} value={t}>{t}</option>)}
                  </select>
                </div>
                <p className={HINT + ' col-span-2 !mt-0'}>
                  {form.backBy === 'sunset' && !start ? 'Set the start on the map to see the time of sunset.'
                    : !back ? 'The sun does not set on this day there. Choose a time instead.'
                      : hours < 0.25 ? `That leaves no time to walk: ${form.backBy === 'sunset' ? `hiking stops at ${clock(back)}, before sunset` : 'the end is before the start'}.`
                        : `${hm(hours)} available${form.backBy === 'sunset' ? `, until ${clock(back)} (${stopBeforeSunset} min before sunset)` : ''}. Routes are measured at your own pace, breaks and climbs included.`}
                </p>
              </div>
            )}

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
            </div>
            <Select id="planDifficulty" label="Trail difficulty" options={DIFFICULTY_CHOICES} value={form.difficulty} onChange={(difficulty) => change({ difficulty })} />

            {large && !progress && <p className="text-sm text-amber-800">This is a large area. Loading its map can take several minutes, and may be too much for a phone. The smallest streets are left out.</p>}
            {!online && <p className="text-sm text-amber-800">Planning a route needs the internet.</p>}
            {progress ? (
              <div className="flex items-center gap-3">
                <span className="inline-block h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-emerald-600 border-r-transparent" />
                <span className="flex-1 text-sm text-slate-700" aria-live="polite">{progressText}</span>
                <button type="button" className={BTN_SECONDARY + ' !py-2'} onClick={() => { cancelPlan(); setProgress(null); }}>Cancel</button>
              </div>
            ) : (
              <button type="button" className={BTN_PRIMARY} disabled={!ready} onClick={() => run()}>Find routes</button>
            )}
            {error && (
              <p className="text-sm text-red-700">
                {ERRORS[error.code] ?? ERRORS.load}
                {error.code === 'load' && error.detail && <span className="block text-xs text-slate-500 mt-1 break-words">{error.detail}</span>}
              </p>
            )}
          </div>

          {result && route && (
            <div className={CARD + ' order-first'}>
              <h3 className="font-semibold text-slate-900 mb-2">{result.routes.length === 1 ? 'One route found' : `${result.routes.length} routes to compare`}</h3>
              {outdated && (
                <div className="mb-3 flex items-center gap-3 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
                  <span className="flex-1">You changed the settings. These routes are from before.</span>
                  <button type="button" className={BTN_PRIMARY + ' !py-1.5 !px-3 shrink-0'} disabled={!ready || Boolean(progress)} onClick={() => run()}>Search again</button>
                </div>
              )}
              {result.type === 'loop' && result.routes.every((r) => r.short) && (
                <p className="mb-2 text-sm text-amber-800">No loop close to {result.byTime ? 'the time you have' : `${result.req.limit.km} km`} was found from here. These are the longest.</p>
              )}
              {roadsEverywhere && (
                <div className="mb-3 flex items-center gap-3 text-sm text-amber-800">
                  <span className="flex-1">Every loop from this start needs more road than you allow.</span>
                  <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3 shrink-0'} disabled={!ready || Boolean(progress)} onClick={moveStart}>Find a better start within 3 km</button>
                </div>
              )}
              {result.moved.map((p, i) => p.m > 100 && (i > 0 || !(result.req.startWithin > 0)) && (
                <p key={i} className="mb-2 text-sm text-amber-800">
                  The {!i ? 'start' : result.type === 'back' ? 'turning point' : 'finish'} was moved {metresText(p.m)} to the nearest path that may be walked{p.military && ', because the chosen point is inside a mapped military area'}.
                </p>
              ))}
              <div className="grid gap-2">
                {result.routes.map((r, i) => <RouteCard key={i} route={r} index={i} chosen={i === chosen} onChoose={() => setChosen(i)} type={result.type} mixed={!result.routes.every((x) => x.short)} byTime={result.byTime} start={new Date(result.startAt)} back={result.type === 'direct' ? 'arrive' : 'back'} />)}
              </div>
              <div className="mt-3 flex items-center gap-3 text-sm text-slate-600">
                <p className="flex-1" aria-live="polite">
                  {editing ? 'Changing the route…' : 'Change the chosen route: drag its line on the map. On a phone, tap the line first, then drag the white dot.'}
                </p>
                {route.earlier.length > 0 && !editing && (
                  <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3 shrink-0'} onClick={() => { setEditError(''); setEdits((n) => n + 1); putRoute(route.earlier[route.earlier.length - 1]); }}>Undo</button>
                )}
              </div>
              {editError && <p className="mt-2 text-sm text-red-700">{editError}</p>}
              <RouteDetails route={route} />
              <label className={LABEL + ' mt-4'} htmlFor="planName">Name</label>
              <input id="planName" className={INPUT} value={name ?? autoName} onChange={(e) => setName(e.target.value)} />
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={BTN_PRIMARY + ' flex-1'} onClick={open}>Open in the analysis</button>
                <button type="button" className={BTN_SECONDARY} onClick={() => downloadText(gpx(), fileName)}>Save GPX</button>
              </div>
              <p className={HINT + ' !mt-3'}>From OpenStreetMap, not checked on the ground. A new fence, a locked gate or a closed firing zone may not be on the map: check locally before you go. Heights: Terrain Tiles (Mapzen, SRTM) or Open-Meteo.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
