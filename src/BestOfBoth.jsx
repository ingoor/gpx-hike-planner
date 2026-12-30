// Best of both (Compare tab): choose the better branch wherever the two routes part, and take the new route along
import React, { useMemo, useState } from 'react';
import { MapContainer, Marker, Polyline, ScaleControl, TileLayer, Tooltip as MapTooltip } from 'react-leaflet';
import L from 'leaflet';
import { analyzePointGroups, clock24, formatDateTime, hm, waterPointsAlongTrail } from './trail.js';
import { OfflineMap } from './OfflineSign.jsx';
import { planRoute } from './routePlan.js';
import { indexFrom, judge, longestGap, routeSummary, slopeKm } from './compare.js';
import { cutTrail, findBranches, mixRoutes, oppositeWays, placeAt, togetherKm, trackGpx } from './mixRoute.js';
import { PLACE_MAX_M, RESUPPLY_MAX_M } from './resupply.js';
import { downloadText } from './gpxExport.js';
import { safeFileName } from './planShare.js';
import { BTN_PRIMARY, BTN_SECONDARY } from './ui.jsx';
import { COLOR, FitBoth, LETTER, RouteBadge, segmentLines, sidesOf } from './compareParts.jsx';

// The two routes that are combined are a and b in this file. With three routes to choose from they can be others:
// show[side] is the letter and colour they have on the rest of the page.
const SIDES = ['a', 'b'];
const SHARED_COLOR = '#334155';
const SKIP_KM = 0.05; // a branch shorter than this only leaves out what the other route adds

// Figures of one branch, in the shape judge() compares. Only what can be said about a part of a route:
// no days, darkness or weather.
function branchFigures(route, [from, to]) {
  const { points } = route.analysis;
  const at = (km) => route.t[indexFrom(points.map((p) => p.distance), km)];
  const cut = cutTrail(points, [from, to]);
  const groups = [];
  cut.forEach((p, i) => { if (i === 0 || p.segment !== cut[i - 1].segment) groups.push([]); groups[groups.length - 1].push(p); });
  const part = analyzePointGroups(groups);
  const along = (list, keep) => {
    if (list.status !== 'ok') return null;
    const here = list.points.filter((p) => keep(p) && p.atKm >= from && p.atKm <= to).map((p) => ({ atKm: p.atKm - from }));
    return { count: here.length, gap: longestGap(here, to - from), source: list.source };
  };
  const slope = slopeKm(part);
  return {
    km: to - from, minutes: Math.round((at(to) - at(from)) * 60), ascent: part.stats.totalAscent, steepKm: slope[2] + slope[3],
    waterPoints: along(route.waterPoints, (p) => p.drinkable !== false), resupply: along(route.resupply, () => true),
    days: 1, dark: 0, peak: null, weather: null,
  };
}

const TITLE = { start: 'Start: the routes begin at different places', end: 'End: the routes finish at different places' };

// A number on the map for each branch
const numberIcon = (n, color) => L.divIcon({
  className: '', iconSize: [22, 22], iconAnchor: [11, 11],
  html: `<div style="width:22px;height:22px;border-radius:9999px;background:#fff;color:#0f172a;border:3px solid ${color};box-shadow:0 1px 3px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;font:700 11px system-ui,sans-serif">${n}</div>`,
});

function MixMap({ routes, show, branches, picks, onPick, tiles }) {
  const [ptsA, ptsB] = [routes.a.analysis.points, routes.b.analysis.points];
  const shapes = useMemo(() => {
    const shared = [];
    let km = 0;
    branches.forEach((x) => { if (x.a[0] > km) shared.push(...segmentLines(cutTrail(ptsA, [km, x.a[0]]))); km = x.a[1]; });
    const total = ptsA[ptsA.length - 1].distance;
    if (total > km) shared.push(...segmentLines(cutTrail(ptsA, [km, total])));
    return {
      shared,
      bounds: L.latLngBounds([...ptsA, ...ptsB].map((p) => [p.lat, p.lon])),
      branches: branches.map((x) => Object.fromEntries([['a', ptsA], ['b', ptsB]].map(([side, pts]) => {
        const mid = placeAt(pts, (x[side][0] + x[side][1]) / 2);
        return [side, { km: x[side][1] - x[side][0], lines: segmentLines(cutTrail(pts, x[side])), mid: [mid.lat, mid.lon] }];
      }))),
    };
  }, [ptsA, ptsB, branches]);
  const order = (x, i) => (picks[i] === 'a' ? ['b', 'a'] : ['a', 'b']); // the chosen branch is drawn on top
  return (
    <div className="h-72 sm:h-96 rounded-xl overflow-hidden border border-slate-200 relative z-0">
      <MapContainer bounds={shapes.bounds} className="h-full w-full" scrollWheelZoom>
        <TileLayer url={tiles.url} maxZoom={19} maxNativeZoom={tiles.maxZoom} errorTileUrl={tiles.errorTileUrl ?? ''} attribution={tiles.attribution} />
        <OfflineMap />
        <ScaleControl imperial={false} />
        <FitBoth bounds={shapes.bounds} />
        <Polyline positions={shapes.shared} pathOptions={{ color: '#fff', weight: 9, opacity: 0.8 }} interactive={false} />
        <Polyline positions={shapes.shared} pathOptions={{ color: SHARED_COLOR, weight: 5, opacity: 1 }}><MapTooltip sticky>Both routes</MapTooltip></Polyline>
        {shapes.branches.map((x, i) => order(x, i).filter((side) => x[side].km > 0).map((side) => {
          const on = picks[i] === side;
          return (
            <React.Fragment key={`${i}${side}${on}`}>
              {on && <Polyline positions={x[side].lines} pathOptions={{ color: '#fff', weight: 10, opacity: 0.8 }} interactive={false} />}
              <Polyline positions={x[side].lines} pathOptions={{ color: COLOR[show[side]], weight: on ? 6 : 3, opacity: on ? 1 : 0.6, dashArray: on ? null : '4 7' }} interactive={false} />
              {/* A wide invisible line, so that a branch is easy to tap */}
              <Polyline positions={x[side].lines} pathOptions={{ color: '#000', weight: 22, opacity: 0 }} eventHandlers={{ click: () => onPick(i, side) }}>
                <MapTooltip sticky>{`Part ${i + 1}, route ${LETTER[show[side]]}${on ? ' (chosen)' : ': click to choose'}`}</MapTooltip>
              </Polyline>
            </React.Fragment>
          );
        }))}
        {shapes.branches.map((x, i) => <Marker key={`${i}${picks[i]}`} position={x[picks[i]].mid} icon={numberIcon(i + 1, COLOR[show[picks[i]]])} interactive={false} />)}
      </MapContainer>
    </div>
  );
}

function Branch({ n, show, branch, figures, verdict, pick, onPick }) {
  const winner = verdict.winner;
  return (
    <fieldset className="rounded-xl border border-slate-200 p-3">
      <legend className="px-1 text-sm font-semibold text-slate-900">Part {n}{TITLE[branch.kind] && <span className="font-normal text-slate-600"> · {TITLE[branch.kind]}</span>}</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {SIDES.map((side) => {
          const f = figures[side];
          const on = pick === side;
          return (
            <label key={side} className={`flex items-start gap-2 rounded-lg border p-2 cursor-pointer text-sm ${on ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200 hover:bg-slate-50'}`}>
              <input type="radio" name={`branch-${n}`} className="mt-1 accent-emerald-600" checked={on} onChange={() => onPick(side)} aria-label={`Part ${n}, route ${LETTER[show[side]]}`} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5 font-medium text-slate-900">
                  <RouteBadge side={show[side]} />{f.km < SKIP_KM ? 'Leave this part out' : `${f.km.toFixed(1)} km · ${hm(f.minutes)}`}
                  {winner === side && <span className="ml-auto text-xs font-medium text-emerald-700">Suggested</span>}
                </span>
                {f.km >= SKIP_KM && (
                  <span className="block text-slate-600">
                    ↑ {Math.round(f.ascent)} m{f.steepKm >= 0.05 && ` · ${f.steepKm.toFixed(1)} km steep`}
                    {f.waterPoints?.count > 0 && ` · ${f.waterPoints.count} water`}{f.resupply?.count > 0 && ` · ${f.resupply.count} resupply`}
                  </span>
                )}
              </span>
            </label>
          );
        })}
      </div>
      <p className="mt-2 text-xs text-slate-600">{winner ? `Why ${LETTER[show[winner]]}: ${verdict[winner].join('. ')}.` : 'No clear difference between the two.'}</p>
    </fieldset>
  );
}

// rules: { pace, dayRules } the new route is planned with; waterMaxM: how far a water point may be off the trail;
// keys: what matters to the person (Answer card); onReverse: turns b, or null; onOpen(file): open as main trail
function Mix({ routes, show, sums, names, tiles, keys, rules, waterMaxM, ownSettings, onReverse, onOpen }) {
  const { a, b } = routes;
  const [ptsA, ptsB] = [a.analysis.points, b.analysis.points];
  const { meets, branches, opposite } = useMemo(() => {
    const found = findBranches(ptsA, ptsB);
    return { ...found, opposite: oppositeWays(ptsA, ptsB, found.branches, found.meets) };
  }, [ptsA, ptsB]);
  const figures = useMemo(() => branches.map((x) => {
    const pair = { a: branchFigures(a, x.a), b: branchFigures(b, x.b) };
    // Without a point on either branch, the longest stretch would only repeat which branch is shorter
    ['waterPoints', 'resupply'].forEach((key) => { if (!pair.a[key]?.count && !pair.b[key]?.count) { pair.a[key] = null; pair.b[key] = null; } });
    return pair;
  }), [branches, a, b]);
  const verdicts = figures.map((f) => judge(f.a, f.b, keys));
  // Start with the suggestions (the quicker branch where there is none); choices of the person stay
  const [choice, setChoice] = useState({ for: branches, all: 'best', own: {} });
  const { all, own } = choice.for === branches ? choice : { all: 'best', own: {} };
  const best = verdicts.map((v, i) => v.winner ?? (figures[i].b.minutes < figures[i].a.minutes ? 'b' : 'a'));
  const picks = branches.map((_, i) => own[i] ?? (all === 'best' ? best[i] : all));
  const pick = (i, side) => setChoice({ for: branches, all, own: { ...own, [i]: side } });
  const pickAll = (value) => setChoice({ for: branches, all: value, own: {} });

  const picked = picks.join('');
  const mix = useMemo(() => {
    if (!branches.length) return null;
    const plan = planRoute(mixRoutes(ptsA, ptsB, branches, [...picked], { a: a.analysis.ways, b: b.analysis.ways }), rules);
    const near = (key, limit) => {
      const lists = [a[key], b[key]];
      if (lists.some((x) => x.status !== 'ok')) return { status: 'loading', points: [] };
      const byId = new Map(lists.flatMap((x) => x.points).map((p) => [p.id, p]));
      return { status: 'ok', source: 'mix', points: waterPointsAlongTrail([...byId.values()], plan.analysis.points).filter((p) => p.offTrailM <= limit(p)) };
    };
    return {
      plan,
      sum: routeSummary({
        ...plan, recorded: null, heat: [], water: null, dayWater: [], dayWeather: { status: 'idle', days: [] }, countries: { status: 'idle', list: [] },
        waterPoints: near('waterPoints', () => waterMaxM),
        resupply: near('resupply', (p) => (p.group === 'Village / town' ? PLACE_MAX_M : RESUPPLY_MAX_M)),
      }),
    };
  }, [ptsA, ptsB, branches, picked, rules, waterMaxM, a, b]);

  const switchHint = opposite && (
    <p className="mb-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-sm px-3 py-2">
      The two routes mostly run in opposite directions. {onReverse
        ? <><button type="button" className="underline font-medium" onClick={onReverse}>Switch the direction of {LETTER[show.b]}</button> to combine them better.</>
        : 'Turn one of them round first to combine them better.'}
    </p>
  );
  if (!meets) return <>{switchHint}<p className="text-sm text-slate-600">These two routes never come within 40 m of each other{opposite ? ' in the same direction' : ''}, so they cannot be combined.</p></>;
  if (opposite && togetherKm(ptsA, branches) < 0.5) return switchHint;
  if (!branches.length) return <p className="text-sm text-slate-600">These two routes follow the same path all the way, so there is nothing to choose.</p>;

  const onlyOne = SIDES.find((side) => picks.every((x) => x === side));
  const mixName = `${names.a} + ${names.b}`;
  const fileName = `${safeFileName(mixName)}.gpx`;
  const gpx = () => trackGpx(mixName, mix.plan.analysis.points);
  const all3 = [mix.sum, sums.a, sums.b];
  const dated = all3.some((s) => s.days > 1) || new Set(all3.map((s) => s.finish?.toDateString())).size > 1;
  const finish = (s) => (!s.finish ? '–' : dated ? formatDateTime(s.finish) : clock24(s.finish));
  const rows = [
    ['Distance', (s) => `${s.km.toFixed(1)} km`], ['Ascent', (s) => `${Math.round(s.ascent)} m`], ['Steeper than 15 %', (s) => `${s.steepKm.toFixed(1)} km`],
    ['Total time', (s) => hm(s.minutes)], ['Hiking days', (s) => String(s.days)], ['Finish', finish],
    ['Water points', (s) => s.waterPoints?.count ?? '–'], ['Longest stretch without a water point', (s) => (s.waterPoints ? `${s.waterPoints.gap.km.toFixed(1)} km` : '–')],
    ['Resupply points', (s) => s.resupply?.count ?? '–'], ['Longest stretch without resupply', (s) => (s.resupply ? `${s.resupply.gap.km.toFixed(1)} km` : '–')],
  ];
  const pill = (on) => `px-3 py-1.5 rounded-full text-sm border ${on ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'}`;
  const preset = (value) => Object.keys(own).length === 0 && all === value;
  return (
    <div>
      {switchHint}
      <p className="text-sm text-slate-600">
        The routes run together for {togetherKm(ptsA, branches).toFixed(1)} km and split {branches.length === 1 ? 'once' : `${branches.length} times`}. For each part where they differ, choose the better way in the list or on the map to make one new route.
      </p>
      <div className="my-3 flex flex-wrap gap-2" role="group" aria-label="Choose all parts at once">
        <button type="button" aria-pressed={preset('best')} className={pill(preset('best'))} onClick={() => pickAll('best')}>{keys.length > 0 ? 'Best for what matters to you' : 'Easiest parts'}</button>
        {SIDES.map((side) => <button key={side} type="button" aria-pressed={preset(side)} className={pill(preset(side))} onClick={() => pickAll(side)}>All {LETTER[show[side]]}</button>)}
      </div>
      <MixMap routes={routes} show={show} branches={branches} picks={picks} onPick={pick} tiles={tiles} />
      <div className="mt-4 space-y-4">
        {branches.map((x, i) => <Branch key={i} n={i + 1} show={show} branch={x} figures={figures[i]} verdict={verdicts[i]} pick={picks[i]} onPick={(side) => pick(i, side)} />)}
      </div>

      <h4 className="mt-5 font-semibold text-slate-900">Your new route</h4>
      <table className="mt-1 w-full text-sm table-fixed">
        <colgroup><col className="w-[34%]" /><col /><col /><col /></colgroup>
        <thead><tr className="text-left"><th aria-label="Result" /><th className="px-2 py-1 font-semibold text-emerald-800">New route</th>{SIDES.map((side) => <th key={side} className="px-2 py-1"><RouteBadge side={show[side]} /></th>)}</tr></thead>
        <tbody>
          {rows.map(([label, get]) => (
            <tr key={label} className="border-t border-slate-200 align-top">
              <th scope="row" className="py-1.5 text-left font-normal text-slate-600">{label}</th>
              <td className="px-2 py-1.5 font-semibold text-slate-900">{get(mix.sum)}</td>
              {SIDES.map((side) => <td key={side} className="px-2 py-1.5 text-slate-700">{get(sums[side])}</td>)}
            </tr>
          ))}
        </tbody>
      </table>

      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={BTN_PRIMARY} disabled={Boolean(onlyOne)} onClick={() => onOpen(new File([gpx()], fileName, { type: 'application/gpx+xml' }))}>Plan the new route</button>
        <button type="button" className={BTN_SECONDARY + ' disabled:opacity-40'} disabled={Boolean(onlyOne)} onClick={() => downloadText(gpx(), fileName)}>Export GPX</button>
      </div>
      {onlyOne && branches.length === 1 && <p className="mt-2 text-sm text-slate-600">The routes split only once, so either choice is one of the two routes as it is.</p>}
      {onlyOne && branches.length > 1 && <p className="mt-2 text-sm text-slate-600">All parts now follow {LETTER[show[onlyOne]]}. Choose at least one part of {LETTER[show[onlyOne === 'a' ? 'b' : 'a']]} to make a new route.</p>}
      <p className="mt-3 text-xs text-slate-500">
        A change from one route to the other happens where they are closest, at most 40 m apart. Check on the map that you can walk across there. Where both routes run together, the new route follows {LETTER[show.a]}.{ownSettings && ` It is planned with the date, pack and speed of ${LETTER[show.a]}.`}
      </p>
    </div>
  );
}

// routes, sums, names: { a, b, c? }; rulesOf(side): { pace, dayRules }; canReverse(side), onReverse(side);
// onOpen(file, side): opens the new route as the main trail; side: whose settings it was planned with
export default function BestOfBoth({ routes, sums, names, rulesOf, canReverse, onReverse, onOpen, ...rest }) {
  const sides = sidesOf(routes);
  const pairs = sides.flatMap((x, i) => sides.slice(i + 1).map((y) => x + y));
  const [chosen, setChosen] = useState('ab');
  const pair = pairs.includes(chosen) ? chosen : pairs[0];
  const [x, y] = pair;
  const two = (from) => ({ a: from[x], b: from[y] });
  return (
    <>
      {pairs.length > 1 && (
        <div className="mb-3 flex flex-wrap items-center gap-2" role="group" aria-label="Which two routes to combine">
          <span className="text-sm text-slate-600">Combine</span>
          {pairs.map((p) => (
            <button key={p} type="button" aria-pressed={p === pair} onClick={() => setChosen(p)}
              className={`px-3 py-1.5 rounded-full text-sm border ${p === pair ? 'bg-emerald-600 border-emerald-600 text-white' : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-100'}`}>
              {LETTER[p[0]]} and {LETTER[p[1]]}
            </button>
          ))}
        </div>
      )}
      <Mix key={pair} {...rest} show={{ a: x, b: y }} routes={two(routes)} sums={two(sums)} names={two(names)} rules={rulesOf(x)}
        onReverse={canReverse(y) ? () => onReverse(y) : null} onOpen={(file) => onOpen(file, x)} />
    </>
  );
}
