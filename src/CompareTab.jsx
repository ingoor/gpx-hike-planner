// Compare tab: the open trail (A) against a second one (B). Which route to hike and why, all results side by
// side, both on one map and one elevation profile, and a ghost race: two hikers walking both routes at once.
// Routes found in the Route step, and plans ticked in Start, can be three (C).
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CircleMarker, MapContainer, Marker, Polyline, ScaleControl, TileLayer, Tooltip as MapTooltip } from 'react-leaflet';
import L from 'leaflet';
import {
  HIKER_STATE, axisTicks as ticks, cautions, compareRows, criteriaFor, hikerAt, indexFrom, judgeAll, plannedHiker, fromOwnStart, raceTimes, recordedHiker, routeSummary, sharedPath,
} from './compare.js';
import { SLOPE_LEGEND, formatDateTime, hm, waterL } from './trail.js';
import { BTN_SECONDARY, CARD, DifficultyBadge, Section } from './ui.jsx';
import { COLOR, FitBoth, LETTER, RouteBadge, segmentLines, sidesOf } from './compareParts.jsx';
import { OfflineMap } from './OfflineSign.jsx';
import { offlineText } from './connection.js';
import { useConnection } from './useConnection.js';
import BestOfBoth from './BestOfBoth.jsx';
import SharePdf from './SharePdf.jsx';

const eachSide = (sides, fn) => Object.fromEntries(sides.map((side) => [side, fn(side)]));
// Markers close to each other stand side by side: how far each is moved, in marker widths. near(i, j): the two would overlap
const spread = (n, near) => Array.from({ length: n }, (_, i) => {
  const group = Array.from({ length: n }, (_x, j) => j).filter((j) => j === i || near(i, j));
  return group.indexOf(i) - (group.length - 1) / 2;
});

// ---------- Choosing the second trail ----------
function ChooseSecond({ plans, busy, error, onFile, onPlan, onCancel }) {
  const [over, setOver] = useState(false);
  return (
    <div className={CARD}>
      <h3 className="text-lg font-semibold"><span data-help="compare-second">Compare with another route</span></h3>
      <p className="text-sm text-slate-600 mt-1">
        Both routes get the same start time, speed, breaks, pack and daily limits, so every difference comes from the routes themselves.
      </p>
      <label
        className={`mt-4 flex flex-col items-center justify-center text-center px-4 py-8 rounded-2xl border-2 border-dashed cursor-pointer transition-colors ${over ? 'bg-emerald-50 border-emerald-500' : 'border-slate-300 hover:border-emerald-400'}`}
        onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => { e.preventDefault(); setOver(false); onFile(e.dataTransfer.files?.[0]); }}
      >
        <span className="font-medium">{busy ? 'Reading the trail…' : 'Select or drop a second GPX or FIT file'}</span>
        <input type="file" className="sr-only" accept=".gpx,.fit" disabled={busy} aria-label="Second GPX or FIT file"
          onChange={(e) => { onFile(e.target.files?.[0]); e.target.value = ''; }} />
      </label>
      {error && <p className="mt-3 text-red-700" role="alert">{error}</p>}
      {plans.length > 0 && (
        <div className="mt-5">
          <h4 className="font-semibold text-slate-900">Or one of your recent plans</h4>
          <ul className="mt-2 divide-y divide-slate-200 rounded-2xl border border-slate-200 overflow-hidden">
            {plans.map((p) => (
              <li key={p.id}>
                <button type="button" className="w-full text-left px-4 py-3 hover:bg-emerald-50" disabled={busy} onClick={() => onPlan(p)}>
                  <span className="block font-medium text-slate-900 truncate">{p.trailName || p.fileName}</span>
                  <span className="block text-xs text-slate-500">{p.distanceKm.toFixed(1)} km</span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
      {onCancel && <button type="button" className="mt-4 text-sm text-slate-600 underline" onClick={onCancel}>Cancel</button>}
    </div>
  );
}

// ---------- Which route to hike ----------
function Answer({ sums, names, keys, onKeys, loading }) {
  const online = useConnection() === 'online';
  const sides = sidesOf(sums);
  const three = sides.length > 2;
  const result = judgeAll(sums, keys);
  const { winner, total } = result;
  const chosen = keys.length > 0;
  const criteria = criteriaFor(sides.map((side) => sums[side]));
  const extras = criteria.filter((c) => c.onlyChosen);
  const toggle = (key) => onKeys(keys.includes(key) ? keys.filter((k) => k !== key) : [...keys, key]);
  return (
    <div className={CARD}>
      <h3 className="text-sm font-medium text-slate-500">Which route should I hike?</h3>
      <p className="mt-1 text-xl sm:text-2xl font-semibold text-slate-900 flex items-center gap-2" aria-live="polite">
        {winner && <RouteBadge side={winner} className="!w-7 !h-7 !text-sm" />}
        <span className="min-w-0 break-words">
          {winner ? `${names[winner]} ${chosen ? `fits you ${three ? 'best' : 'better'}` : `is the ${three ? 'easiest' : 'easier'} route`}`
            : total === 0 ? 'No clear difference' : 'It is a tie'}
        </span>
      </p>
      <p className="text-sm text-slate-600">
        {winner && `${three ? 'Best, or as good as the best,' : 'Better'} on ${result[winner].length} of the ${total} ${chosen ? 'points you chose' : 'points'} where the routes clearly differ.`}
        {!winner && total > 0 && (three ? `No route stands out alone.${chosen ? '' : ' Choose what matters most to you below.'}` : chosen ? 'Each route is better on the same number of the points you chose.' : 'Each route is better on the same number of points. Choose what matters most to you below.')}
        {!winner && total === 0 && (chosen ? 'The routes are about the same on the points you chose.' : 'The routes are about the same on every point.')}
        {loading && ' Weather, water or shops are still loading.'}
      </p>

      <fieldset className="mt-4">
        <legend data-help="compare-keys" className="text-sm font-medium text-slate-700">What matters most to you? {chosen && <button type="button" className="ml-1 font-normal text-emerald-700 underline" onClick={() => onKeys([])}>Count everything</button>}</legend>
        <div className="mt-2 flex flex-wrap gap-2">
          {criteria.map((c) => (
            <button key={c.key} type="button" aria-pressed={keys.includes(c.key)} onClick={() => toggle(c.key)}
              className={`px-3 py-1.5 rounded-full text-sm border ${keys.includes(c.key) ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'}`}>
              {c.chip}
            </button>
          ))}
        </div>
        {!chosen && extras.length > 0 && <p className="mt-1.5 text-xs text-slate-500">{extras.map((c) => `“${c.chip}”`).join(' and ')} count{extras.length === 1 && 's'} only when you choose {extras.length === 1 ? 'it' : 'them'}: “Quieter” and “Less time” already say much the same.</p>}
      </fieldset>

      <div className={`mt-4 grid gap-4 ${three ? 'md:grid-cols-3' : 'md:grid-cols-2'}`}>
        {sides.map((side) => {
          const warn = cautions(sums[side]);
          return (
            <div key={side} className="rounded-xl border border-slate-200 p-3">
              <h4 className="font-semibold flex items-center gap-2"><RouteBadge side={side} /><span className="min-w-0 break-words">Reasons for {names[side]}</span></h4>
              {result[side].length > 0
                ? <ul className="mt-2 space-y-1 text-sm">{result[side].map((r) => <li key={r} className="flex gap-2"><span aria-hidden="true" className="text-emerald-700">✓</span><span>{r}</span></li>)}</ul>
                : <p className="mt-2 text-sm text-slate-500">Nothing clearly better{chosen ? ' on the points you chose' : ''}.</p>}
              {warn.length > 0 && (
                <ul className="mt-3 space-y-1 text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" aria-label="Before you choose this route">
                  {warn.map((w) => <li key={w} className="flex gap-2"><span aria-hidden="true">⚠</span><span>{w}</span></li>)}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {result.same.length > 0 && <p className="mt-3 text-sm text-slate-600">About the same: {result.same.join(', ')}.</p>}
      {!online && result.unknown.length > 0 && !loading && <p className="mt-1 text-sm text-amber-800">{offlineText()} The missing data is loaded when you are connected again.</p>}
      {result.unknown.length > 0 && !loading && <p className="mt-1 text-sm text-slate-600">Not compared, because the data is missing or comes from different sources: {result.unknown.join(', ')}.</p>}
    </div>
  );
}

// ---------- Side by side ----------
function SideBySide({ groups, names, sides }) {
  const three = sides.length > 2;
  const cell = (row, side) => (
    <td key={side} className={`px-1 sm:px-2 py-1.5 align-top break-words ${row.better.includes(side) ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>
      {row.badge ? <DifficultyBadge level={row[side] === '–' ? null : row[side]} /> : row[side]}
      {row.better.includes(side) && <span className="text-emerald-700" title="Easier"> ✓<span className="sr-only"> easier</span></span>}
    </td>
  );
  return (
    <>
      <table className={`w-full table-fixed ${three ? 'text-xs sm:text-sm' : 'text-sm'}`}>
        <colgroup><col className={three ? 'w-[28%]' : 'w-[34%]'} />{sides.map((side) => <col key={side} />)}{!three && <col className="hidden sm:table-column sm:w-[18%]" />}</colgroup>
        <thead>
          <tr className="text-left">
            <th className="px-2 py-1" aria-label="Result" />
            {sides.map((side) => (
              <th key={side} className="px-1 sm:px-2 py-1 font-semibold align-bottom"><span className="flex items-center gap-1.5"><RouteBadge side={side} /><span className="truncate" title={names[side]}>{names[side]}</span></span></th>
            ))}
            {!three && <th className="hidden sm:table-cell px-2 py-1 font-medium text-slate-500 align-bottom">B against A</th>}
          </tr>
        </thead>
        {groups.map((g) => (
          <tbody key={g.title}>
            <tr><th colSpan={sides.length + 1} scope="colgroup" className="px-2 pt-4 pb-1 text-left text-xs uppercase tracking-wide text-emerald-800">{g.title}</th>{!three && <td className="hidden sm:table-cell" />}</tr>
            {g.rows.map((row) => (
              <tr key={row.label} className="border-t border-slate-200">
                <th scope="row" className="px-2 py-1.5 text-left font-normal text-slate-600 align-top">
                  {row.label}
                  {row.diff && row.diff !== 'Same' && <span className="block sm:hidden text-xs text-slate-500">B: {row.diff}</span>}
                </th>
                {sides.map((side) => cell(row, side))}
                {!three && <td className="hidden sm:table-cell px-2 py-1.5 align-top text-slate-500">{row.diff}</td>}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
      <p className="text-xs text-slate-500 mt-3">✓ marks the {three ? 'easiest value, and those about as good,' : 'easier value'} where the difference is large enough to notice. Points within 40 m of each other count as the same path.</p>
    </>
  );
}

// ---------- Steepness ----------
function Steepness({ sums, names }) {
  const sides = sidesOf(sums);
  const max = Math.max(...sides.map((side) => sums[side].km)) || 1;
  return (
    <div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600 mb-3">
        {SLOPE_LEGEND.map(([color, label]) => <span key={label} className="inline-flex items-center gap-1.5"><span className="w-3 h-3 rounded-sm" style={{ background: color }} />{label}</span>)}
      </div>
      {sides.map((side) => (
        <div key={side} className="mb-4">
          <div className="flex items-center gap-2 text-sm mb-1"><RouteBadge side={side} /><span className="truncate">{names[side]}</span><span className="ml-auto text-slate-500 shrink-0">{sums[side].km.toFixed(1)} km</span></div>
          <div className="flex gap-0.5 h-5" style={{ width: `${(sums[side].km / max) * 100}%` }}>
            {sums[side].slope.map((km, i) => km > 0 && (
              <span key={SLOPE_LEGEND[i][1]} className="h-full rounded-sm min-w-0.5" style={{ background: SLOPE_LEGEND[i][0], flex: `${km} 1 0` }}
                title={`${SLOPE_LEGEND[i][1]}: ${km.toFixed(1)} km, ${Math.round((km / sums[side].km) * 100)} %`} />
            ))}
          </div>
        </div>
      ))}
      <table className="w-full text-sm">
        <thead><tr className="text-left text-slate-500"><th className="font-medium py-1">Slope, up or down</th>{sides.map((side) => <th key={side} className="font-medium text-right"><RouteBadge side={side} /></th>)}</tr></thead>
        <tbody>
          {SLOPE_LEGEND.map(([, label], i) => (
            <tr key={label} className="border-t border-slate-200">
              <td className="py-1">{label}</td>
              {sides.map((side) => <td key={side} className="text-right tabular-nums">{sums[side].slope[i].toFixed(1)} km <span className={`text-slate-500 ${sides.length > 2 ? 'block sm:inline' : ''}`}>({Math.round((sums[side].slope[i] / (sums[side].km || 1)) * 100)} %)</span></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// ---------- Day by day ----------
function DayByDay({ routes }) {
  const sides = sidesOf(routes);
  const n = Math.max(...sides.map((side) => routes[side].dayPlan.legs.length));
  const cell = (side, i) => {
    const r = routes[side];
    const d = r.dayPlan.legs[i];
    if (!d) return <span className="text-slate-500">Already finished</span>;
    return (
      <>
        <span className="block font-medium text-slate-900">{d.distance.toFixed(1)} km · {hm(Math.round(d.hours * 60))}</span>
        <span className="block text-slate-600">↑ {Math.round(d.ascent)} m · ↓ {Math.round(d.descent)} m</span>
        <span className="block text-slate-600">{r.dayWater[i] && `${waterL(r.dayWater[i].perPerson)} water · `}ends {r.daylight[i].finish.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })}</span>
      </>
    );
  };
  return (
    <table className="w-full text-sm table-fixed">
      <colgroup><col className="w-10 sm:w-16" />{sides.map((side) => <col key={side} />)}</colgroup>
      <thead><tr className="text-left"><th className="py-1 font-medium text-slate-500">Day</th>{sides.map((side) => <th key={side}><RouteBadge side={side} /></th>)}</tr></thead>
      <tbody>
        {Array.from({ length: n }, (_, i) => (
          <tr key={i} className="border-t border-slate-200 align-top"><td className="py-2">{i + 1}</td>{sides.map((side) => <td key={side} className="py-2 pr-2">{cell(side, i)}</td>)}</tr>
        ))}
      </tbody>
    </table>
  );
}

// ---------- Map ----------
// The hikers' markers. moved: how many marker widths beside its place, when others are there too
const hikerIcon = (side, moved) => L.divIcon({
  className: '',
  iconSize: [26, 26],
  iconAnchor: [13 - moved * 22, 13],
  html: `<div style="width:26px;height:26px;border-radius:9999px;background:${COLOR[side]};color:#fff;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5);display:flex;align-items:center;justify-content:center;font:700 12px system-ui,sans-serif">${LETTER[side]}</div>`,
});
const HIKER_ICONS = Object.fromEntries(Object.keys(COLOR).map((side) => [side, Object.fromEntries([-1, -0.5, 0, 0.5, 1].map((moved) => [moved, hikerIcon(side, moved)]))]));
const WEIGHTS = { 2: [7, 3], 3: [11, 7, 3] };

const CompareMap = React.memo(function CompareMap({ routes, names, tiles, hikers, hover }) {
  const sides = sidesOf(routes);
  const n = sides.length;
  const pointsA = routes.a.analysis.points;
  const pointsB = routes.b.analysis.points;
  const pointsC = routes.c?.analysis.points;
  const { lines, bounds } = useMemo(() => {
    const all = [pointsA, pointsB, ...(pointsC ? [pointsC] : [])];
    return { lines: all.map(segmentLines), bounds: L.latLngBounds(all.flat().map((p) => [p.lat, p.lon])) };
  }, [pointsA, pointsB, pointsC]);
  // Each next route is drawn thinner on top of the one before, so a shared path shows every colour
  const tracks = useMemo(() => (
    <>
      <Polyline positions={lines.flat()} pathOptions={{ color: '#fff', weight: WEIGHTS[lines.length][0] + 3, opacity: 0.8 }} interactive={false} />
      {lines.map((positions, i) => {
        const side = ['a', 'b', 'c'][i];
        return <Polyline key={side} positions={positions} pathOptions={{ color: COLOR[side], weight: WEIGHTS[lines.length][i], opacity: 1 }}><MapTooltip sticky>{LETTER[side]}: {names[side]}</MapTooltip></Polyline>;
      })}
    </>
  ), [lines, names]);
  // Closer than about 3 % of the map: the markers would cover each other
  const close = 0.03 * bounds.getSouthWest().distanceTo(bounds.getNorthEast());
  const moved = spread(n, (i, j) => L.latLng(hikers[sides[i]]).distanceTo(L.latLng(hikers[sides[j]])) < close);
  return (
    <div className="h-72 sm:h-96 rounded-xl overflow-hidden border border-slate-200 relative z-0">
      <MapContainer bounds={bounds} className="h-full w-full" scrollWheelZoom>
        <TileLayer url={tiles.url} maxZoom={19} maxNativeZoom={tiles.maxZoom} errorTileUrl={tiles.errorTileUrl ?? ''} attribution={tiles.attribution} />
        <OfflineMap />
        <ScaleControl imperial={false} />
        <FitBoth bounds={bounds} />
        {tracks}
        {sides.map((side) => hover?.[side] && (
          <CircleMarker key={side} center={[hover[side].lat, hover[side].lon]} radius={7} pathOptions={{ color: '#fff', weight: 2, fillColor: COLOR[side], fillOpacity: 1 }} interactive={false} />
        ))}
        {sides.map((side, i) => hikers?.[side] && <Marker key={side} position={[hikers[side].lat, hikers[side].lon]} icon={HIKER_ICONS[side][moved[i]]} interactive={false} zIndexOffset={1000} />)}
      </MapContainer>
    </div>
  );
});

// ---------- Elevation profile of both routes ----------
const CHART_H = 230;
const PAD = { l: 44, r: 14, t: 16, b: 34 };
const MAX_CHART_POINTS = 1500;

// xs: { a, b }: the position of every trail point on the x-axis (km or hours)
function BothProfiles({ routes, xs, xUnit, hikers, hover, onHover }) {
  const boxRef = useRef(null);
  const [width, setWidth] = useState(0);
  const [at, setAt] = useState(null); // x value under the pointer
  useLayoutEffect(() => {
    const el = boxRef.current;
    const observer = new ResizeObserver(() => setWidth(el.clientWidth));
    observer.observe(el);
    setWidth(el.clientWidth);
    return () => observer.disconnect();
  }, []);
  const sides = sidesOf(routes);
  const pts = eachSide(sides, (side) => routes[side].analysis.points);
  const maxX = Math.max(...sides.map((side) => xs[side][xs[side].length - 1])) || 1;
  const lowest = Math.min(...sides.map((side) => routes[side].analysis.stats.minElevation));
  const highest = Math.max(...sides.map((side) => routes[side].analysis.stats.maxElevation));
  const room = Math.max(10, (highest - lowest) * 0.06);
  const [lo, hi] = [lowest - room, highest + room];
  const sx = useCallback((v) => PAD.l + (v / maxX) * Math.max(1, width - PAD.l - PAD.r), [maxX, width]);
  const sy = useCallback((v) => PAD.t + (1 - (v - lo) / (hi - lo)) * (CHART_H - PAD.t - PAD.b), [lo, hi]);

  const ptsA = routes.a.analysis.points;
  const ptsB = routes.b.analysis.points;
  const ptsC = routes.c?.analysis.points;
  const { a: xsA, b: xsB, c: xsC } = xs;
  const drawing = useMemo(() => {
    const path = (points, x) => {
      const step = Math.max(1, Math.floor(points.length / MAX_CHART_POINTS));
      let d = '';
      let seg = null;
      points.forEach((p, i) => {
        const edge = p.segment !== seg || i === points.length - 1 || points[i + 1].segment !== p.segment;
        if (i % step !== 0 && !edge) return;
        d += `${p.segment === seg ? 'L' : 'M'}${sx(x[i]).toFixed(1)} ${sy(p.elevation).toFixed(1)}`;
        seg = p.segment;
      });
      return d;
    };
    return (
      <>
        {ticks(lo, hi, 5).map((v) => (
          <g key={v}>
            <line x1={PAD.l} x2={width - PAD.r} y1={sy(v)} y2={sy(v)} stroke="var(--color-slate-200)" />
            <text x={PAD.l - 6} y={sy(v) + 4} textAnchor="end" fontSize="11" fill="var(--color-slate-600)">{v}</text>
          </g>
        ))}
        {ticks(0, maxX, width < 500 ? 4 : 8).map((v) => <text key={v} x={sx(v)} y={CHART_H - PAD.b + 16} textAnchor="middle" fontSize="11" fill="var(--color-slate-600)">{v}</text>)}
        <text x={PAD.l} y={10} fontSize="11" fill="var(--color-slate-600)">Elevation (m)</text>
        <text x={width - PAD.r} y={CHART_H - 3} textAnchor="end" fontSize="11" fill="var(--color-slate-600)">{xUnit === 'km' ? 'Distance (km)' : 'Hiking time (hours, breaks included, nights left out)'}</text>
        <path d={path(ptsA, xsA)} fill="none" stroke={COLOR.a} strokeWidth="2" strokeLinejoin="round" />
        <path d={path(ptsB, xsB)} fill="none" stroke={COLOR.b} strokeWidth="2" strokeLinejoin="round" />
        {ptsC && <path d={path(ptsC, xsC)} fill="none" stroke={COLOR.c} strokeWidth="2" strokeLinejoin="round" />}
      </>
    );
  }, [ptsA, ptsB, ptsC, xsA, xsB, xsC, sx, sy, lo, hi, maxX, width, xUnit]);

  const pointAt = (side, x) => (x > xs[side][xs[side].length - 1] + 1e-9 ? null : pts[side][indexFrom(xs[side], x)]);
  const show = (x) => {
    const v = x === null ? null : Math.min(maxX, Math.max(0, x));
    setAt(v);
    onHover(v === null ? null : eachSide(sides, (side) => pointAt(side, v)));
  };
  const onMove = (e) => {
    const box = boxRef.current.getBoundingClientRect();
    // offsetX follows the drawing also when the app is shown turned (landscape view on an iPhone)
    const px = e.nativeEvent.offsetX ?? e.clientX - box.left;
    show(((px - PAD.l) / Math.max(1, width - PAD.l - PAD.r)) * maxX);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') { show(null); return; }
    const step = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!step) return;
    e.preventDefault();
    show((at ?? 0) + (step * maxX) / 50);
  };
  const hikerX = (side, h) => {
    const x = xs[side];
    const i = h.index;
    const p = pts[side];
    const span = p[i].distance - p[i - 1].distance;
    const f = span > 0 ? (h.km - p[i - 1].distance) / span : 0;
    return x[i - 1] + (x[i] - x[i - 1]) * f;
  };
  // The hikers on the graph, next to each other instead of on top of each other when they are together
  const spots = hikers && sides.map((side) => [sx(hikerX(side, hikers[side])), sy(hikers[side].elevation)]);
  const moved = spots && spread(sides.length, (i, j) => Math.abs(spots[i][0] - spots[j][0]) < 18 && Math.abs(spots[i][1] - spots[j][1]) < 18);
  return (
    <div ref={boxRef} className="relative" style={{ height: CHART_H }}>
      {width > 0 && (
        <svg width={width} height={CHART_H} role="img" tabIndex={0} aria-label="Elevation profile of the routes. Use the left and right arrow keys to read values."
          className="block touch-pan-y focus:outline-2 focus:outline-emerald-500"
          onPointerMove={onMove} onPointerDown={onMove} onPointerLeave={() => show(null)} onKeyDown={onKey} onBlur={() => show(null)}>
          <g pointerEvents="none">{drawing}</g>
          <g pointerEvents="none">
            {at !== null && <line x1={sx(at)} x2={sx(at)} y1={PAD.t} y2={CHART_H - PAD.b} stroke="var(--color-slate-500)" />}
            {at !== null && sides.map((side) => hover?.[side] && <circle key={side} cx={sx(at)} cy={sy(hover[side].elevation)} r="4" fill={COLOR[side]} stroke="var(--color-white)" strokeWidth="2" />)}
            {spots && sides.map((side, i) => (
              <g key={side} transform={`translate(${spots[i][0] + moved[i] * 18} ${spots[i][1]})`}>
                <circle r="9" fill={COLOR[side]} stroke="var(--color-white)" strokeWidth="2" />
                <text y="4" textAnchor="middle" fontSize="11" fontWeight="700" fill="#fff">{LETTER[side]}</text>
              </g>
            ))}
          </g>
        </svg>
      )}
      {at !== null && (
        <div className="absolute top-3 pointer-events-none bg-white border border-slate-300 rounded shadow-sm px-3 py-2 text-xs"
          style={sx(at) > width / 2 ? { right: width - sx(at) + 10 } : { left: sx(at) + 10 }}>
          <div className="text-slate-500">{xUnit === 'km' ? `${at.toFixed(1)} km` : `After ${hm(Math.round(at * 60))}`}</div>
          {sides.map((side) => (
            <div key={side} className="flex items-center gap-1.5 mt-0.5">
              <span className="w-3 h-0.5" style={{ background: COLOR[side] }} />
              <strong className="text-slate-900">{hover?.[side] ? `${Math.round(hover[side].elevation)} m` : 'Finished'}</strong>
              <span className="text-slate-500">{LETTER[side]}{hover?.[side] && xUnit === 'h' && `, km ${hover[side].distance.toFixed(1)}`}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------- Map, profile and ghost race ----------
const SPEEDS = [[0.5, 'Slow'], [1, 'Normal'], [2, 'Fast']];

// pos: { a, b, c? }: where each hiker is
function raceLine(pos) {
  const list = Object.entries(pos).map(([side, p]) => ({ name: `Hiker ${LETTER[side]}`, ...p })).sort((x, y) => y.done - x.done);
  const both = list.length === 2;
  const join = (names) => names.join(' and ');
  const walking = list.filter((x) => x.state !== 'done');
  if (!walking.length) return `${both ? 'Both' : 'All'} hikers have finished.`;
  const finished = list.filter((x) => x.state === 'done').map((x) => x.name);
  if (finished.length) return `${join(finished)} ${finished.length > 1 ? 'are' : 'is'} finished. ${join(walking.map((x) => `${x.name} still has ${((1 - x.done) * 100).toFixed(0)} % to go`))}.`;
  const lead = Math.round((list[0].done - list[1].done) * 100);
  if (lead >= 1) return `${list[0].name} is ahead${both ? '' : ` of ${list[1].name}`} by ${lead} % of the route.`;
  if (both || Math.round((list[0].done - list[2].done) * 100) < 1) return `${both ? 'Both' : 'All'} hikers have done the same share of their route.`;
  return `${join([list[0].name, list[1].name])} have done the same share of their route, and are ahead of ${list[2].name}.`;
}

function MapAndRace({ routes, names, tiles, ownSettings }) {
  const [xUnit, setXUnit] = useState('km');
  const [hover, setHover] = useState(null);
  const sides = sidesOf(routes);
  const three = sides.length > 2;
  const bothRecorded = [routes.a, routes.b, routes.c].every((r) => !r || Boolean(r.analysis.stats.recorded));
  const [asRecorded, setAsRecorded] = useState(false);
  const recordedPace = bothRecorded && asRecorded;
  const { a, b } = routes;
  const analysisC = routes.c?.analysis;
  const dayPlanC = routes.c?.dayPlan;
  const tC = routes.c?.t;
  // Plans with different start times race from the start of each one, not by the clock
  const starts = sides.map((side) => routes[side].dayPlan.legs[0].start.getTime());
  const apart = starts.some((x) => x !== starts[0]);
  const sinceStart = recordedPace || apart;
  const hikers = useMemo(() => {
    const planned = (r) => { const h = plannedHiker({ analysis: r.analysis, dayPlan: r.dayPlan, t: r.t }); return apart ? fromOwnStart(h) : h; };
    const hiker = (r) => (recordedPace ? recordedHiker(r.analysis) : planned(r));
    return {
      a: hiker({ analysis: a.analysis, dayPlan: a.dayPlan, t: a.t }), b: hiker({ analysis: b.analysis, dayPlan: b.dayPlan, t: b.t }),
      ...(analysisC && { c: hiker({ analysis: analysisC, dayPlan: dayPlanC, t: tC }) }),
    };
  }, [recordedPace, apart, a.analysis, a.dayPlan, a.t, b.analysis, b.dayPlan, b.t, analysisC, dayPlanC, tC]);
  const race = useMemo(() => raceTimes(Object.values(hikers)), [hikers]);
  const length = race.end - race.start;

  // The race clock, in ms since the start; it starts again when the plan changes
  const [clock, setClock] = useState({ for: hikers, ms: 0, playing: false });
  const { ms, playing } = clock.for === hikers ? clock : { ms: 0, playing: false };
  const [speed, setSpeed] = useState(1);
  const days = Math.max(...Object.values(hikers).map((h) => h.stages.length));
  // One hiking day takes about 30 seconds, a long tour at most 90
  const perSecond = useMemo(() => {
    const walked = Math.max(...Object.values(hikers).map((h) => h.stages.reduce((t, x) => t + x.end - x.start, 0)));
    return walked / Math.min(90, 20 + 10 * days);
  }, [hikers, days]);
  useEffect(() => {
    if (!playing) return undefined;
    let frame;
    let last = null;
    const tick = (now) => {
      // About 25 steps a second are smooth enough and keep phones cool
      if (last === null) last = now;
      if (now - last >= 40) {
        const dt = Math.min(200, now - last) / 1000;
        last = now;
        setClock((c) => {
          if (c.for !== hikers || !c.playing) return c;
          const next = Math.min(length, race.skip(race.start + c.ms + dt * perSecond * speed) - race.start);
          return { ...c, ms: next, playing: next < length };
        });
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, speed, perSecond, hikers, race, length]);
  const play = () => setClock({ for: hikers, ms: ms >= length ? 0 : ms, playing: !playing });

  const now = race.start + ms;
  const pos = eachSide(sides, (side) => hikerAt(hikers[side], now));
  const xs = useMemo(() => {
    const x = (analysis, t) => (xUnit === 'km' ? analysis.points.map((p) => p.distance) : t);
    return { a: x(a.analysis, a.t), b: x(b.analysis, b.t), ...(analysisC && { c: x(analysisC, tC) }) };
  }, [xUnit, a.analysis, a.t, b.analysis, b.t, analysisC, tC]);
  const pill = (on) => `px-3 py-1 rounded-full text-sm border ${on ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'}`;
  return (
    <div>
      <CompareMap routes={routes} names={names} tiles={tiles} hikers={pos} hover={hover} />

      <div className="mt-3 rounded-xl border border-slate-200 p-3">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="button" onClick={play} className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-semibold hover:bg-emerald-700">
            {playing ? 'Pause' : ms >= length ? 'Play again' : ms > 0 ? 'Continue' : 'Start the ghost race'}
          </button>
          <span className="font-semibold text-slate-900 tabular-nums">
            {sinceStart ? `After ${hm(Math.round(ms / 60000))}` : formatDateTime(new Date(now))}
          </span>
          <label className="ml-auto text-sm text-slate-600 inline-flex items-center gap-2">Playback
            <select className="border border-slate-300 rounded-lg px-2 py-1 bg-white" value={speed} onChange={(e) => setSpeed(Number(e.target.value))}>
              {SPEEDS.map(([v, label]) => <option key={v} value={v}>{label}</option>)}
            </select>
          </label>
        </div>
        <input type="range" className="w-full mt-3 accent-emerald-600" min={0} max={length} step={60000} value={ms} aria-label="Race time"
          aria-valuetext={sinceStart ? `After ${hm(Math.round(ms / 60000))}` : formatDateTime(new Date(now))}
          onChange={(e) => setClock({ for: hikers, ms: Number(e.target.value), playing: false })} />
        <div className={`grid gap-2 mt-1 ${three ? 'sm:grid-cols-3' : 'sm:grid-cols-2'}`}>
          {sides.map((side) => (
            <div key={side} className="flex items-start gap-2 text-sm">
              <RouteBadge side={side} className="mt-0.5" />
              <span className="min-w-0">
                <span className="block font-medium text-slate-900">{HIKER_STATE[pos[side].state]}</span>
                <span className="block text-slate-600 tabular-nums">km {pos[side].km.toFixed(1)} · {Math.round(pos[side].elevation)} m high · {Math.floor(pos[side].done * 100 + 1e-6)} % done</span>
              </span>
            </div>
          ))}
        </div>
        <p className="text-sm text-slate-700 mt-2">{raceLine(pos)}</p>
        {bothRecorded && (
          <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Pace of the hikers">
            <button type="button" aria-pressed={!recordedPace} className={pill(!recordedPace)} onClick={() => setAsRecorded(false)}>Planned pace</button>
            <button type="button" aria-pressed={recordedPace} className={pill(recordedPace)} onClick={() => setAsRecorded(true)}>As recorded</button>
          </div>
        )}
        {!recordedPace && <p className="text-xs text-slate-500 mt-2">{apart ? 'Each hiker starts when their own plan starts, and the clock shows the time since then.' : `${three ? 'All' : 'Both'} hikers start at the planned start time.`} They walk at {ownSettings ? 'the pace of their plan' : 'your planned pace'}; breaks are spread along the way.</p>}
      </div>

      <div className="mt-5 flex flex-wrap items-center gap-2 mb-2">
        <h4 className="font-semibold text-slate-900 mr-auto">Elevation profile</h4>
        <button type="button" aria-pressed={xUnit === 'km'} className={pill(xUnit === 'km')} onClick={() => setXUnit('km')}>By distance</button>
        <button type="button" aria-pressed={xUnit === 'h'} className={pill(xUnit === 'h')} onClick={() => setXUnit('h')}>By hiking time</button>
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm mb-1">
        {sides.map((side) => <span key={side} className="inline-flex items-center gap-1.5 min-w-0"><RouteBadge side={side} /><span className="truncate">{names[side]}</span></span>)}
      </div>
      <BothProfiles routes={routes} xs={xs} xUnit={xUnit} hikers={pos} hover={hover} onHover={setHover} />
    </div>
  );
}

// ---------- The tab ----------
// foot: for routes found in the Route step and plans ticked in Start, what to do next; they are chosen outside the tab then
// settings: for plans that keep their own settings, the card that shows them
// rulesOf(side): { pace, dayRules } of a route; onReverse(side): walks a route the other way, where canReverse(side)
// pdf: null, or { made (when it was opened), layer, settingsDiffer, onClose } while the comparison is shared as PDF
// routes: { a, b, c? } as routeSummary needs them (b null until a second trail is chosen), with t for the race
export default function CompareTab({ routes, names, tiles, plans, busy, error, reversed, rulesOf, waterMaxM, canReverse, onFile, onPlan, onReverse, onRemove, onOpenSecond, onOpenMix, settings = null, foot = null, pdf = null }) {
  const [keys, setKeys] = useState([]);
  const [changing, setChanging] = useState(false);
  const { a, b, c } = routes;
  const sides = sidesOf(routes);
  const ptsA = a.analysis.points;
  const ptsB = b?.analysis.points;
  const ptsC = c?.analysis.points;
  const shared = useMemo(() => (ptsB ? sharedPath({ a: ptsA, b: ptsB, ...(ptsC && { c: ptsC }) }) : null), [ptsA, ptsB, ptsC]);
  if (!b || changing) {
    return (
      <ChooseSecond plans={plans} busy={busy} error={error} onCancel={b ? () => setChanging(false) : null}
        onFile={async (f) => { if (f && await onFile(f)) setChanging(false); }}
        onPlan={async (p) => { if (await onPlan(p)) setChanging(false); }} />
    );
  }
  const sums = eachSide(sides, (side) => routeSummary(routes[side]));
  const loading = sides.some((side) => [routes[side].dayWeather, routes[side].waterPoints, routes[side].resupply].some((x) => x.status === 'loading' || x.status === 'idle'));
  const sameRoute = sides.every((side) => shared[side] > 0.95 * sums[side].km);
  const link = 'text-emerald-700 underline';
  return (
    <div className="space-y-4">
      {pdf && <SharePdf data={{ routes: eachSide(sides, (side) => routes[side]), sums, shared, names: eachSide(sides, (side) => names[side]), keys, settingsDiffer: pdf.settingsDiffer, made: pdf.made }}
        layer={pdf.layer} loading={loading} onClose={pdf.onClose} />}
      {!foot && <div className={`${CARD} !py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm`}>
        <span className="inline-flex items-center gap-2 min-w-0"><RouteBadge side="a" /><span className="break-words min-w-0">{names.a} <span className="text-slate-500">(open trail)</span></span></span>
        <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <span className="inline-flex items-center gap-2 min-w-0"><RouteBadge side="b" /><span className="break-words min-w-0">{names.b}{reversed && ' (other direction)'}</span></span>
          <button type="button" className={link} onClick={() => setChanging(true)}>Change</button>
          <button type="button" className={link} onClick={() => onReverse('b')}>Switch direction</button>
          <button type="button" className={link} onClick={onRemove}>Remove</button>
        </span>
      </div>}
      {settings}
      {sameRoute && <p className="rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-sm px-3 py-2">{foot ? 'These routes' : 'Both files'} follow almost the same path, so most results are close to each other.</p>}
      <Answer sums={sums} names={names} keys={keys} onKeys={setKeys} loading={loading} />
      <Section title="Side by Side" className={CARD}><SideBySide groups={compareRows(sums, shared)} names={names} sides={sides} /></Section>
      <Section title="Map, Profile and Ghost Race" className={CARD}>
        {sides.every((side) => routes[side].dayPlan.legs.length > 0) ? <MapAndRace routes={routes} names={names} tiles={tiles} ownSettings={Boolean(settings)} /> : <p>Set a start date and time first.</p>}
      </Section>
      <Section title="Best of Both Route" className={CARD}>
        <BestOfBoth routes={routes} sums={sums} names={names} tiles={tiles} keys={keys} rulesOf={rulesOf} waterMaxM={waterMaxM} ownSettings={Boolean(settings)}
          canReverse={canReverse} onReverse={onReverse} onOpen={onOpenMix} />
      </Section>
      <Section title="Steepness" className={CARD}><Steepness sums={sums} names={names} /></Section>
      {sides.some((side) => sums[side].days > 1) && <Section title="Days Side by Side" className={CARD}><DayByDay routes={routes} /></Section>}
      {foot ?? <div className="text-sm text-slate-600">
        <button type="button" className={BTN_SECONDARY} onClick={onOpenSecond}>Open B as the main trail</button>
        <p className="mt-1">Your plan for A stays in your recent plans.</p>
      </div>}
    </div>
  );
}
