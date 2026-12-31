import React, { useState, useMemo, useEffect, useCallback, useRef, useEffectEvent } from 'react';
import { fitMap, forgetFit, graphIsSet } from './mapFit.js';
import { CONFIDENCE, CONFIDENCE_LABEL } from './places.js';
import { MapContainer, TileLayer, LayersControl, LayerGroup, Polyline, ScaleControl, CircleMarker, Circle, Marker, Pane, Tooltip as MapTooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  LPH_FALLBACK, LPH_MIN, LPH_MAX, LPH_COOL_TEMP, LPH_HOT_TEMP,
  WATER_LIST_VERSION, WATER_TYPES, ASCENT_ML_DEFAULT, ASCENT_ML_MAX, fetchWaterPoints, waterCovers, waterLine, waterColor, WATER_POINT_COLOR, CONFIDENCE_COLOR,
} from './water.js';
import {
  SLOPE_WINDOW_M, SLOPE_LEGEND, QUARTER_TIMES, WATER_POINT_MAX_M, toDateTimeLocalValue, parseDateTimeLocal, hoursToMinutes,
  formatDuration, waterL, hm, clock24, formatDateTime, computeFinish, buildTrailLines, buildSlopeGradientStops, readTrailFile, reverseAnalysis,
  trimAnalysis, nearestOnTrail, nextQuarter, directionArrows, waterPointsAlongTrail,
} from './trail.js';
import {
  NO_PLAN, pruneCache, netKey, planTiming, recordedMinutes, planDays, planDaylight, planFinish, loadPlanWeather, savedPlanWeather, planWater, planHeat, isLoopTrail,
} from './routePlan.js';
import CompareTab from './CompareTab.jsx';
import { FoundChoice, FoundPicker } from './FoundRoutes.jsx';
import { picksLeft } from './foundRoutes.js';
import { useSecondRoute } from './useSecondRoute.js';
import { RATING_RULE, effortText, rateTrip } from './difficulty.js';
import HelpTips, { useHelpTips } from './HelpTips.jsx';
import { CompareIcon, PlanSettings } from './ComparePlans.jsx';
import { settingRows, planItem } from './planItems.js';
import { HINT, INPUT, LABEL, BTN_PRIMARY, BTN_SECONDARY, CARD, Section, Card, Note, SettingsFold, Stat, DifficultyBadge } from './ui.jsx';
import { listPlans, savePlan, deletePlans, listBin, planId, restorePlans, setPlanSaved, addPlans, protectStorage } from './savedPlans.js';
import { isBackupFile, readBackup } from './planBackup.js';
import PlanLists, { Bookmark } from './PlanLists.jsx';
import { SYNC_ADDRESS, onPlansReceived, setOpenPlan, leavePairing, syncNow, syncProblem, useSync } from './syncControl.js';
import YourData from './YourData.jsx';
import About from './About.jsx';
import { VERSION_TEXT } from './version.js';
import { PAIR_PREFIX } from './syncCode.js';
import { GARMIN_PREFIX, useGarminKey } from './garmin.js';
import { ConnectGarmin, SendToGarmin } from './Garmin.jsx';
import { SHORT_PREFIX, browserKey, makeShortLink, readShortLink } from './shareLink.js';
import OfflineButton from './OfflineButton.jsx';
import { areaCells, useOfflinePlans } from './offlinePlans.js';
import { fetchCountries } from './countries.js';
import { isOnline, netFetch, offlineText } from './connection.js';
import { useConnection, useRetryKey } from './useConnection.js';
import { OfflineSign } from './OfflineSign.jsx';
import PlanHike, { HandMarks, forgetDraft } from './PlanHike.jsx';
import { answerTestPlans, testPlansMissing } from './testPlans.js';
import { HeightHandle, Panel, Tile, useBoxSize } from './OneScreen.jsx';
import { findHeights, hasHeights, putHeights } from './trailHeights.js';
import { findWays } from './pathTypes.js';
import { SAME_SPEED, WAY_SPEEDS_DEFAULT, WAY_SPEED_MAX, WAY_SPEED_MIN, cutParts, kmByKind, turnParts, usesKinds } from './surface.js';
import { trackRoute } from './trackEdit.js';
import { supplyWarnings } from './supply.js';
import { fetchResupply, RESUPPLY_LIST_VERSION, RESUPPLY_GROUPS, RESUPPLY_COLOR, RESUPPLY_MAX_M, PLACE_MAX_M } from './resupply.js';
import { setSectionOpen, loadFilters, saveFilter } from './viewState.js';
import { buildPlanGpx, downloadText } from './gpxExport.js';
import { DEFAULT_SET, loadParamSets, storeParamSets, setNames } from './paramSets.js';
import { SATELLITE, SATELLITE_LAYER } from './satellite.js';
import { trackOnTrail, compareWithPlan, tilesAlongTrail, downloadTiles, deleteTrailTiles, comparable, ROUGH_ACC_M, FAR_OFF_M } from './onTrail.js';
import { hikeFromAnalysis, hikeFigures, calibrate, usableHikes, oldHikeCount, loadHikes, storeHikes } from './calibrate.js';
import { buildPlanFile, readPlanFile, buildPlanLink, readPlanLink, safeFileName, LINK_PREFIX, browserId } from './planShare.js';
import {
  MOVING_SPEED_DEFAULT, MOVING_SPEED_MIN, MOVING_SPEED_MAX, BREAK_MIN_PER_KM_DEFAULT, BREAK_MIN_PER_100M_DEFAULT,
  BREAK_INPUT_MAX, STOP_MIN_S, STOP_RADIUS_M, BREAK_FULL_HOURS, plannedSpeedByGrade,
} from './timing.js';
import {
  BODY_WEIGHT_DEFAULT_KG, BODY_WEIGHT_MIN, BODY_WEIGHT_MAX, PACK_WEIGHT_MAX, PACK_WEIGHT_DEFAULT_KG,
  PACK_BREAK_MIN_PER_KG_HOUR_DEFAULT, PACK_BREAK_INPUT_MAX, sharedSlowdown,
} from './pack.js';
import {
  sunTimes, STOP_BEFORE_SUNSET_MIN_DEFAULT, MORNING_START_DEFAULT,
  MAX_DAY_HOURS_DEFAULT, MAX_DAY_HOURS_MIN, MAX_DAY_HOURS_MAX, MAX_DAY_KM_DEFAULT, MAX_DAY_KM_MIN, MAX_DAY_KM_MAX,
} from './daylight.js';
import { findKeySections, KEY_SECTION_RULE, namedSections } from './climbs.js';
import { describeCode, trailProfile, weatherIsOld } from './weather.js';
import { EXTRA, ExtraSwitches, LIGHT_COLOR, LightNote, TrailLayers } from './extraLayers.jsx';
import { hoursIn, routeLight } from './shade.js';
import { loadDark, applyDark, enterLandscape, leaveLandscape } from './theme.js';
import { GraphLabels, MapLabels, RANK } from './Labels.jsx';
import { plannedHiker } from './compare.js';
import { playEvents, playPlan } from './playHike.js';
import { PlayBar, PlayOnGraph, PlayOnMap, jumpToKm, pauseOrGoOn, usePlayer } from './PlayHike.jsx';
import { PROFILE_TOUCH, oneFinger, useProfileRelease } from './profileTouch.js';
import { clampRange, zoomAround, panRange, elevationDomain, rangeInBox, sameRange, zoomTicks } from './profileZoom.js';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, ReferenceLine, ReferenceDot, ReferenceArea, ComposedChart, Bar, BarChart, Cell, Legend } from 'recharts';

// Pans the map to a picked water point (#46)
// Once for each point: the app makes the point anew at every drawing, and the map has to stay where it is moved to
function PanTo({ point }) {
  const map = useMap();
  const { id, lat, lon } = point ?? {};
  useEffect(() => {
    if (id === undefined) return;
    forgetFit(map);
    map.setView([lat, lon], Math.max(map.getZoom(), 14), { animate: true });
  }, [map, id, lat, lon]);
  return null;
}

// On-trail mode (#55): centres the map on the hiker each time `tick` changes
function PanToPosition({ pos, tick }) {
  const map = useMap();
  useEffect(() => {
    if (!pos || !tick) return;
    forgetFit(map);
    map.setView([pos.lat, pos.lon], Math.max(map.getZoom(), 15), { animate: true });
  }, [map, tick]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}
// Tells which base layer is shown, so "Save map" downloads that layer (#55), and which overlays are switched
// on or off (#85). Leaflet also takes the layers off when the map itself closes; that is not a choice.
function LayerWatch({ onBase, onOverlay }) {
  const map = useMapEvents({
    baselayerchange: (e) => { if (map.getContainer().isConnected) onBase(e.name); },
    overlayadd: (e) => { if (map.getContainer().isConnected) onOverlay(e.name, true); },
    overlayremove: (e) => { if (map.getContainer().isConnected) onOverlay(e.name, false); },
  });
  return null;
}
// The maps that may be saved for use without a connection; the satellite view may not (satellite.js)
const TILE_LAYERS = {
  OpenStreetMap: {
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', maxZoom: 16,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  },
  'OpenTopoMap (topographic)': {
    url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png', maxZoom: 15,
    attribution: 'Map data: &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, SRTM | Map style: &copy; <a href="https://opentopomap.org">OpenTopoMap</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/">CC-BY-SA</a>)',
  },
};
// The map in the comparison PDF. Satellite images may not be stored, so not be put into a file either
const PDF_LAYERS = {
  OpenStreetMap: { ...TILE_LAYERS.OpenStreetMap, credit: '© OpenStreetMap contributors', note: '' },
  'OpenTopoMap (topographic)': { ...TILE_LAYERS['OpenTopoMap (topographic)'], credit: 'Map data: © OpenStreetMap contributors, SRTM | Map style: © OpenTopoMap (CC-BY-SA)', note: '' },
};
const PDF_NO_SATELLITE = { ...PDF_LAYERS['OpenTopoMap (topographic)'], note: 'The PDF shows the topographic map, because satellite images may not be stored in a file.' };
const SHOWN_LAYERS = SATELLITE_LAYER ? { ...TILE_LAYERS, [SATELLITE]: SATELLITE_LAYER } : TILE_LAYERS;

// Zooms the map to fit the trail whenever a new trail is loaded
function FitBounds({ bounds }) {
  const map = useMap();
  useEffect(() => {
    map.fitBounds(bounds, { padding: [20, 20] });
  }, [map, bounds]);
  return null;
}

// Index of the trail point nearest to a screen position, or null if none is within maxPx pixels.
// toPixel(point) -> { x, y }
export function nearestPointIndex(points, toPixel, x, y, maxPx) {
  let best = null;
  let bestD2 = maxPx * maxPx;
  points.forEach((p, i) => {
    const px = toPixel(p);
    const d2 = (px.x - x) ** 2 + (px.y - y) ** 2;
    if (d2 <= bestD2) { bestD2 = d2; best = i; }
  });
  return best;
}

const WATER_CACHE_DAYS = 30; // saved water points older than this are loaded again (#59)
// Off-trail filter choices (m) and the default (#25)
const WATER_POINT_FILTER_M = [100, 250, 500, 1000, 2000];
const WATER_POINT_FILTER_DEFAULT_M = 500;
const SPRING = 'Spring'; // water point type hidden by the "Hide springs" setting (#29)

// The line of the legend a water point belongs to, by its colour: a confidence level, or 'true', 'null', 'false' (drinkable)
const waterKind = (wp) => (wp.confidence && wp.drinkable !== false ? wp.confidence : String(wp.drinkable ?? null));
const waterQuality = (wp) => (wp.confidence ? `Water ${wp.confidence}: ${wp.note}`
  : wp.drinkable === true ? 'Drinking water' : wp.drinkable === false ? 'Not drinking water' : 'Drinkable: unknown');
const SURE_WATER = (wp) => wp.drinkable !== false && wp.confidence !== 'possible'; // to rely on when a day has nothing else
// Villages are shown from further away than shops; the search goes further than both
const nearEnough = (r) => r.offTrailM <= (r.group === 'Village / town' ? PLACE_MAX_M : RESUPPLY_MAX_M);
// Opening hours of a resupply point, with a note on Saturday in Israel (#97)
const resupplyHours = (r) => [r.hours, r.saturday && `Saturday: ${r.saturday}`].filter(Boolean).join(' · ');
// Hiking days alternate between these two colours on the profile and the map (#30)
const FADED = 0.3; // opacity on the map of what lies outside the chosen day
const CHOSEN_DAY = '#4338ca';
const DAY_COLORS = ['#6366f1', '#64748b'];
const dayColor = (day) => DAY_COLORS[(day - 1) % DAY_COLORS.length];
const OVERLAY_OF = { water: 'Water pts', resupply: 'Resupply pts' }; // names in the map's layer menu
const SECTION_COLOR = { climb: '#dc2626', descent: '#2563eb' };

// Small round map label (day number, climb id) as a Leaflet div icon
function badgeIcon(text, color, size = 22) {
  return L.divIcon({
    className: '',
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${color};color:#fff;border:2px solid #fff;`
      + `box-shadow:0 1px 3px rgba(0,0,0,.4);display:flex;align-items:center;justify-content:center;font:600 11px system-ui,sans-serif">${text}</div>`,
  });
}

// Walking-direction arrow on the map (#49), rotated to the compass bearing
const arrowIcons = new Map();
function arrowIcon(angle) {
  const a = Math.round(angle / 5) * 5;
  if (!arrowIcons.has(a)) {
    arrowIcons.set(a, L.divIcon({
      className: 'route-arrow',
      iconSize: [18, 18],
      iconAnchor: [9, 9],
      html: `<svg width="18" height="18" viewBox="0 0 18 18" style="transform:rotate(${a}deg)"><path d="M9 2 L15 15 L9 11.5 L3 15 Z" fill="#0f172a" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/></svg>`,
    }));
  }
  return arrowIcons.get(a);
}

// Diamond marker for resupply points (#57), one cached icon per colour
const diamondIcons = new Map();
function diamondIcon(color) {
  if (!diamondIcons.has(color)) {
    diamondIcons.set(color, L.divIcon({
      className: '',
      html: `<div style="width:11px;height:11px;background:${color};border:2px solid #fff;transform:rotate(45deg);box-shadow:0 0 2px rgba(0,0,0,.5)"></div>`,
      iconSize: [15, 15],
      iconAnchor: [7.5, 7.5],
    }));
  }
  return diamondIcons.get(color);
}

// The km shown on the profile for what is selected: a day as it is, a climb or descent with some trail around it
const focusRange = (focus, points) => {
  const a = points[focus.fromIndex]?.distance;
  const b = points[focus.toIndex]?.distance;
  if (a === undefined || b === undefined) return null;
  const around = focus.around * (b - a);
  return clampRange(a - around, b + around, points[points.length - 1].distance);
};

// Map and elevation profile always show the same part of the trail:
// - a chosen day, climb or descent (focus) zooms both, letting go of it shows the whole trail on both
// - the map follows the profile when that is zoomed (zoom.by 'graph'), after a short pause
// - the profile follows the map when the person moves or zooms that
// focus: { key, fromIndex, toIndex, around } | null; zoom: { range, by } | null; onRange(range, by) sets it
function KeepTogether({ focus, zoom, points, bounds, onRange }) {
  const map = useMap();
  const lastKey = useRef(null);
  const key = focus?.key ?? null;
  useEffect(() => {
    if (key === lastKey.current) return;
    const hadFocus = lastKey.current !== null;
    lastKey.current = key;
    if (focus) {
      const pts = points.slice(focus.fromIndex, focus.toIndex + 1).map((p) => [p.lat, p.lon]);
      if (pts.length < 2) return;
      fitMap(map, pts, { padding: [40, 40], maxZoom: 16, animate: false }, true);
      onRange(focusRange(focus, points), 'focus');
    } else if (hadFocus) {
      fitMap(map, bounds, { padding: [20, 20], animate: false }, true);
      onRange(null, 'focus');
    }
  }, [map, key, focus, points, bounds, onRange]);

  useEffect(() => {
    if (zoom?.by !== 'graph') return undefined;
    const { range } = zoom;
    const timer = setTimeout(() => {
      const pts = range ? points.filter((p) => p.distance >= range[0] && p.distance <= range[1]).map((p) => [p.lat, p.lon]) : bounds;
      if (pts.length > 1) fitMap(map, pts, range ? { padding: [30, 30], maxZoom: 16 } : { padding: [20, 20] }, true);
    }, 200);
    return () => clearTimeout(timer);
  }, [map, zoom, points, bounds]);

  const range = zoom?.range ?? null;
  const follow = useEffectEvent(() => {
    const b = map.getBounds();
    const day = focus ? [points[focus.fromIndex]?.distance ?? 0, points[focus.toIndex]?.distance ?? 0] : null;
    const next = rangeInBox(points, { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() }, points[points.length - 1].distance, { day, range });
    if (next !== undefined) onRange(next, 'map');
  });
  useEffect(() => {
    const moved = () => { if (!graphIsSet(map)) follow(); };
    map.on('moveend', moved);
    return () => { map.off('moveend', moved); };
  }, [map]);
  // Another route, or the same with changes: the profile starts anew, the map may still show a part
  const again = useEffectEvent(() => { if (focus && graphIsSet(map)) onRange(focusRange(focus, points), 'focus'); else follow(); });
  useEffect(() => { again(); }, [points]);
  return null;
}

// What the map tells about a water or resupply point (a resupply point has a color of its own)
const PointFacts = ({ point: p }) => (
  <>
    <strong>{p.type}</strong>{p.name && ` · ${p.name}`}<br />
    {!p.color ? <>{waterQuality(p)}<br /></> : p.confidence && <>Resupply {p.confidence}: {p.note}<br /></>}
    {p.color ? resupplyHours(p) && <>Open: {resupplyHours(p)}<br /></> : p.confidence && p.hours && <>Open: {p.hours}<br /></>}
    At {p.atKm.toFixed(1)} km, {Math.round(p.offTrailM)} m off the trail
  </>
);

// Tooltip of the elevation profile: distance and elevation, plus any water point within 150 m along the trail (#59)
const WATER_TOOLTIP_KM = 0.15;
// compact: on a phone, where the full box would hide the graph; a tap on the point tells the rest
function ProfileTooltip({ active, payload, waterPoints = [], resupply = [], compact = false }) {
  const p = active && payload?.[0]?.payload;
  if (!p) return null;
  const near = waterPoints.filter((wp) => Math.abs(wp.atKm - p.distance) <= WATER_TOOLTIP_KM);
  const shops = resupply.filter((r) => Math.abs(r.atKm - p.distance) <= WATER_TOOLTIP_KM);
  if (compact) {
    const points = [...near.map((wp) => [wp, waterColor(wp)]), ...shops.map((x) => [x, x.color])];
    return (
      <div className="bg-white border border-slate-300 rounded shadow-sm px-2 py-1 text-xs max-w-[11rem]">
        <div className="font-medium">{p.distance.toFixed(2)} km · {p.elevation.toFixed(0)} m</div>
        {points.slice(0, 1).map(([x, color]) => (
          <div key={x.id} className="flex items-center gap-1">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: color }} />
            <span className="truncate">{x.type}{x.name && ` · ${x.name}`}</span>
            {points.length > 1 && <span className="shrink-0">+{points.length - 1}</span>}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div className="bg-white border border-slate-300 rounded shadow-sm px-3 py-2 text-xs max-w-[16rem]">
      <div className="font-medium">Distance: {p.distance.toFixed(2)} km</div>
      <div>Elevation: {p.elevation.toFixed(0)} m</div>
      {near.map((wp) => (
        <div key={wp.id} className="mt-1.5 pt-1.5 border-t">
          <div className="flex items-center gap-1 font-medium">
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: waterColor(wp) }} />
            {wp.type}{wp.name && ` · ${wp.name}`}
          </div>
          <div>{waterQuality(wp)}</div>
          {wp.confidence && wp.hours && <div>Open: {wp.hours}</div>}
          <div>At {wp.atKm.toFixed(1)} km, {Math.round(wp.offTrailM)} m off the trail</div>
        </div>
      ))}
      {shops.map((r) => (
        <div key={r.id} className="mt-1.5 pt-1.5 border-t">
          <div className="flex items-center gap-1 font-medium">
            <span className="inline-block w-2.5 h-2.5 rotate-45" style={{ background: r.color }} />
            {r.type}{r.name && ` · ${r.name}`}
          </div>
          {r.confidence && <div>Resupply {r.confidence}: {r.note}</div>}
          {resupplyHours(r) && <div>Open: {resupplyHours(r)}</div>}
          <div>At {r.atKm.toFixed(1)} km, {Math.round(r.offTrailM)} m off the trail</div>
        </div>
      ))}
    </div>
  );
}

// The Hike Plan Parameters a parameter set holds (#63), with the app's original values
const FACTORY_PARAMS = {
  movingSpeed: MOVING_SPEED_DEFAULT, breakPerKm: BREAK_MIN_PER_KM_DEFAULT, breakPer100m: BREAK_MIN_PER_100M_DEFAULT,
  waySpeeds: WAY_SPEEDS_DEFAULT,
  packBreakRate: PACK_BREAK_MIN_PER_KG_HOUR_DEFAULT, morningStart: MORNING_START_DEFAULT, stopBeforeSunset: STOP_BEFORE_SUNSET_MIN_DEFAULT,
  maxDayHours: MAX_DAY_HOURS_DEFAULT, maxDayKm: MAX_DAY_KM_DEFAULT,
  packWeight: PACK_WEIGHT_DEFAULT_KG, bodyWeightText: String(BODY_WEIGHT_DEFAULT_KG),
  overnightLitres: 1, lphOverride: null, ascentMl: ASCENT_ML_DEFAULT, hideSprings: true,
};
// A trail name from its file name
const nameOfFile = (fileName) => fileName.replace(/\.[^/.]+$/, '').replace(/[-_]/g, ' ');

// The settings of a plan from before the kinds of way counted: its times stay as they were
const PLAN_DEFAULTS = { ...FACTORY_PARAMS, planMode: 'km', waySpeeds: SAME_SPEED };

const NO_DAY_ENDS = [];
// Saved points; gen -1 has them loaded again, such as after WATER_CACHE_DAYS (#59)
// Without a connection every age is good. With one, a list that is too old or of an older kind stays until the search answers
const freshPoints = (cache, version) => (cache?.points
  ? { ...cache, restored: true, gen: isOnline() && (cache.version !== version || Date.now() - cache.fetchedAt > WATER_CACHE_DAYS * 86400000) ? -1 : 0 } : null);
// Body weight in kg from its typed text
const bodyWeightOf = (text) => clampNumber(text === '' ? String(BODY_WEIGHT_DEFAULT_KG) : text, BODY_WEIGHT_MIN, BODY_WEIGHT_MAX);

// How much longer something makes the moving time, from its factor: "+6 %"
const percentMore = (factor) => { const v = Math.round((factor - 1) * 100); return `${v < 0 ? '−' : v > 0 ? '+' : '±'}${Math.abs(v)} %`; };

// Whole number from an input value, kept within min..max (min when empty or not a number)
// Typed number -> within [min, max]; empty or invalid gives min
function clampNumber(value, min, max) {
  const n = Number(value);
  return Number.isFinite(n) && value !== '' ? Math.min(max, Math.max(min, n)) : min;
}

const HOVER_RADIUS_PX = 25; // how close the mouse must be to the track on the map

// Reports the trail point under the mouse on the map
function MapHover({ points, onHover }) {
  const map = useMapEvents({
    mousemove(e) {
      const { x, y } = e.containerPoint;
      onHover(nearestPointIndex(points, (p) => map.latLngToContainerPoint([p.lat, p.lon]), x, y, HOVER_RADIUS_PX));
    },
    mouseout() { onHover(null); },
  });
  return null;
}

// ---------- Component ----------
const NEW_HIKE = { id: 'new', loaded: null };
// km along roads of a route made in this app; null for the trail of a file
// What only a route made in this app tells: km along roads, walked twice and through towns, how quiet it is, and how much
// longer it is than without "Wild route"; null when not known
const wayOf = (route) => (route && !route.loaded && Number.isFinite(route.roadM)
  ? { roadKm: route.roadM / 1000, repeatKm: (route.repeatM ?? 0) / 1000, extraKm: Number.isFinite(route.baseKm) ? route.km - route.baseKm : null, ...(Number.isFinite(route.quiet) && { quiet: route.quiet, townKm: route.townM / 1000 }) } : null);
const DRAWN_KIND = ['drawn'];
const foundAnalyses = new WeakMap(); // route of the planner -> its analysis, so its online data is not loaded again

// ---------- Recorded file: actual vs. planned (#22, #33) ----------
// Difference colours (#33): negative in red, otherwise blue
const DIFF_NEG = '#dc2626';
const DIFF_POS = '#2563eb';

function diffParts(planned, actual, { unit = '', digits = 0, time = false } = {}) {
  if (planned === null || actual === null || planned === undefined || actual === undefined) return null;
  const diff = actual - planned;
  const pct = planned !== 0 ? Math.round((diff / planned) * 100) : null;
  const sign = diff > 0 ? '+' : diff < 0 ? '−' : '±';
  const abs = Math.abs(diff);
  const text = time ? formatDuration(Math.round(abs)) : `${abs.toFixed(digits)} ${unit}`;
  return { diff, text: `${sign}${text}`, pct: pct === null ? null : `${sign}${Math.abs(pct)} %`, color: diff < 0 ? DIFF_NEG : DIFF_POS };
}

// One measure: actual big, planned small, the difference coloured, and two bars to compare
function CompareCard({ label, planned, actual, plannedText, actualText, opts }) {
  const d = diffParts(planned, actual, opts);
  const max = Math.max(planned ?? 0, actual ?? 0) || 1;
  const bar = (v, color) => (
    <span className="block h-2 rounded-full bg-slate-100 overflow-hidden">
      <span className="block h-full rounded-full" style={{ width: `${Math.max(2, ((v ?? 0) / max) * 100)}%`, background: color }} />
    </span>
  );
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className="mt-1 flex items-baseline justify-between gap-2 flex-wrap">
        <span className="text-xl font-semibold text-slate-900">{actualText}</span>
        {d && (
          <span className="text-sm font-semibold" style={{ color: d.color }}>
            {d.text}{d.pct && <span className="font-normal"> ({d.pct})</span>}
          </span>
        )}
      </div>
      <div className="mt-3 space-y-1.5 text-xs text-slate-500">
        <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2"><span>Actual</span>{bar(actual, 'var(--color-slate-900)')}</div>
        <div className="grid grid-cols-[4.5rem_1fr] items-center gap-2"><span>Planned</span>{bar(planned, '#94a3b8')}</div>
        <div className="text-right">Planned: {plannedText}</div>
      </div>
    </div>
  );
}

function ActualVsPlanned({ analysis, s, timing, recorded, onUseSpeed }) {
  // Your speed on flat ground without the pack, if this hike is typical
  const flatKmh = recorded.movingKmh ? recorded.movingKmh * timing.gradeFactor * timing.wayFactor * timing.packFactor : null;
  const plannedGrades = plannedSpeedByGrade(analysis.points, analysis.slopes, timing.movingAt);
  const watch = s.watchTotals;
  const actualAscent = watch?.ascent ?? s.totalAscent;
  const actualDescent = watch?.descent ?? s.totalDescent;
  const cards = [
    ['Moving speed', timing.packSpeed, recorded.movingKmh, `${timing.packSpeed.toFixed(1)} km/h`, recorded.movingKmh ? `${recorded.movingKmh.toFixed(1)} km/h` : '–', { unit: 'km/h', digits: 1 }],
    ['Moving time', timing.movingMinutes, recorded.movingMinutes, formatDuration(timing.movingMinutes), formatDuration(recorded.movingMinutes), { time: true }],
    ['Break time', timing.breakMinutes, recorded.breakMinutes, formatDuration(timing.breakMinutes), formatDuration(recorded.breakMinutes), { time: true }],
    ['Total time', timing.minutes, recorded.minutes, formatDuration(timing.minutes), formatDuration(recorded.minutes), { time: true }],
    ['Ascent', s.totalAscent, actualAscent, `${Math.round(s.totalAscent)} m`, `${Math.round(actualAscent)} m`, { unit: 'm' }],
    ['Descent', s.totalDescent, actualDescent, `${Math.round(s.totalDescent)} m`, `${Math.round(actualDescent)} m`, { unit: 'm' }],
  ];
  const grades = (s.gradeSpeeds ?? []).map((g, k) => ({
    name: g.label.replace(/ \(.*\)$/, ''),
    range: (g.label.match(/\((.*)\)/) ?? [])[1] ?? '',
    km: g.km,
    actual: g.kmh === null ? null : Math.round(g.kmh * 10) / 10,
    planned: plannedGrades[k].kmh === null ? null : Math.round(plannedGrades[k].kmh * 10) / 10,
  }));
  return (
    <div>
      <p className="text-sm text-slate-600 mb-3">What this recorded file shows against the plan for the same track.
        Differences: <span style={{ color: DIFF_NEG }} className="font-semibold">red</span> = actual is lower, <span style={{ color: DIFF_POS }} className="font-semibold">blue</span> = actual is higher or the same.</p>
      <div className="grid gap-3 grid-cols-1 @lg:grid-cols-2 @3xl:grid-cols-3">
        {cards.map(([label, planned, actual, plannedText, actualText, opts]) => (
          <CompareCard key={label} label={label} planned={planned} actual={actual} plannedText={plannedText} actualText={actualText} opts={opts} />
        ))}
      </div>

      {grades.length > 0 && (
        <Section title="Moving speed by slope" className="mt-5" gap="">
          <div className="h-60 w-full mt-2">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={grades} margin={{ top: 5, right: 5, left: -15, bottom: 5 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} interval={0} />
                <YAxis tick={{ fontSize: 11 }} unit="" width={45} />
                <Tooltip formatter={(v, n) => [v === null ? '–' : `${v} km/h`, n]} labelFormatter={(n) => { const g = grades.find((x) => x.name === n); return g ? `${n} (${g.range}), ${g.km.toFixed(1)} km` : n; }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="planned" name="Planned (km/h)" fill="#94a3b8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="actual" name="Actual (km/h, red = slower)" fill={DIFF_POS} radius={[4, 4, 0, 0]}>
                  {grades.map((g) => <Cell key={g.name} fill={g.actual === null ? '#e2e8f0' : g.actual < g.planned ? DIFF_NEG : DIFF_POS} />)}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="overflow-x-auto mt-2">
            <table className="w-full text-sm whitespace-nowrap [&_td]:px-2 [&_th]:px-2 [&_td]:py-1">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="font-medium">Slope</th>
                  <th className="font-medium text-right">Distance</th>
                  <th className="font-medium text-right">Actual</th>
                  <th className="font-medium text-right">vs. planned</th>
                </tr>
              </thead>
              <tbody>
                {grades.map((g) => {
                  const d = g.actual === null || g.planned === null ? null : diffParts(g.planned, g.actual, { unit: 'km/h', digits: 1 });
                  return (
                    <tr key={g.name} className="border-t">
                      <td>{g.name} <span className="text-xs text-slate-500">{g.range}</span></td>
                      <td className="text-right">{g.km.toFixed(1)} km</td>
                      <td className="text-right">{g.actual === null ? '–' : `${g.actual.toFixed(1)} km/h`}</td>
                      <td className="text-right font-medium" style={{ color: d?.color }}>{d ? `${d.text} (${d.pct})` : '–'}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Section>
      )}

      {flatKmh && Math.abs(flatKmh - timing.flatSpeed) >= 0.05 && (
        <button type="button" className={BTN_PRIMARY + ' mt-4'} onClick={() => onUseSpeed(flatKmh)}>
          Use {flatKmh.toFixed(1)} km/h as my flat moving speed
        </button>
      )}
      <p className="text-xs text-slate-500 mt-3">
        Planned = this app's estimate for the same track. Break = standing still for {STOP_MIN_S} seconds or more (within {STOP_RADIUS_M} m), or a paused watch. Slow walking counts as moving. Stops over 3 hours and nights are left out.
        Actual ascent and descent: {watch ? 'as the watch recorded them (FIT session totals)' : 'from the recorded elevation (the file has no watch totals), so they match the plan'}.
        Slopes are measured over at least {SLOPE_WINDOW_M} m; a slope needs 0.2 km of walking to get a speed. The button sets your speed on flat ground without a pack, worked out from this hike with the planned pack; steepness, footpaths and pack still slow it.
      </p>
    </div>
  );
}

// ---------- Key climbs and descents (#21) ----------
function KeySections({ sections, multiDay, selected, onSelect }) {
  // In order of appearance along the trail (#30)
  const rows = [...sections.climbs, ...sections.descents].sort((a, b) => a.fromKm - b.fromKm);
  if (rows.length === 0) {
    return <p className="text-sm">No key climbs or descents. {KEY_SECTION_RULE}</p>;
  }
  return (
    <div>
      <ul className="space-y-1 text-sm">
        {rows.map((x, i) => (
          <li key={x.id}>
            {multiDay && x.day !== rows[i - 1]?.day && <p className="mt-2 mb-1 text-xs font-semibold text-slate-600">Day {x.day}</p>}
            <button
              type="button"
              onClick={() => onSelect(x.id)}
              className={`w-full text-left px-2 py-1 rounded border ${selected === x.id ? 'bg-amber-200 border-amber-400' : 'bg-white border-amber-200'}`}
            >
              <strong className={x.kind === 'climb' ? 'text-red-700' : 'text-blue-700'}>{x.id}</strong>{' '}
              km {x.fromKm.toFixed(1)}–{x.toKm.toFixed(1)}: {x.lengthKm.toFixed(1)} km,{' '}
              {x.kind === 'climb' ? '+' : '−'}{Math.round(Math.abs(x.heightM))} m, average {Math.abs(x.avgSlope).toFixed(0)} %, max {Math.abs(x.maxSlope).toFixed(0)} %
            </button>
          </li>
        ))}
      </ul>
      <Note>
        {KEY_SECTION_RULE} Click one to show it on the profile and map.
      </Note>
    </div>
  );
}

// ---------- Multi-day split view (#20) ----------
function EndKmInput({ leg, totalKm, onEndKm, fixed }) {
  // Remounted (key) whenever the day's end changes, so it always starts from the current value
  const [text, setText] = useState(leg.toKm.toFixed(1));
  const commit = () => {
    const km = Number(text.replace(',', '.'));
    // Leaving the box without changing the number does not fix the day (#91)
    if (text.trim() !== '' && km === Number(leg.toKm.toFixed(1))) { setText(leg.toKm.toFixed(1)); return; }
    if (Number.isFinite(km) && km > 0 && km < totalKm) onEndKm(leg.day - 1, km);
    else setText(leg.toKm.toFixed(1));
  };
  return (
    <input
      type="text"
      inputMode="decimal"
      aria-label={`Day ${leg.day} ends at km`}
      className={`w-16 border rounded px-1 text-right ${fixed ? 'border-amber-500 bg-amber-50' : ''}`}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onBlur={commit}
      onKeyDown={(e) => { if (e.key === 'Enter') commit(); }}
    />
  );
}

// "10 h 22 min", for narrow table cells
const shortDuration = (min) => `${Math.floor(min / 60)} h ${min % 60} min`;

// Darkness on a hiking day (#32): before sunrise in the morning, after sunset or after dark in the evening
function darkness(dl) {
  if (!dl || dl.level === 'none') return [];
  const out = [];
  if (dl.startsInDark) out.push({ text: 'Starts before sunrise', short: 'Before sunrise', tone: 'red' });
  if (dl.level === 'red') out.push({ text: 'Ends after dark', short: 'After dark', tone: 'red' });
  else if (dl.marginH < 0) out.push({ text: 'Ends after sunset', short: 'After sunset', tone: 'amber' });
  return out;
}

function DarknessBadges({ dl, short = false }) {
  const items = darkness(dl);
  if (items.length === 0) return <span className="text-xs text-emerald-700">☀ Daylight</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {items.map((x) => (
        <span key={x.text} className={`text-xs rounded-full px-2 py-0.5 ${x.tone === 'red' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-800'}`} title={x.text}>🌙 {short ? x.short : x.text}</span>
      ))}
    </span>
  );
}

function SectionChips({ items, onOpen }) {
  if (items.length === 0) return <span className="text-slate-400">–</span>;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {items.map((x) => (
        <button
          key={x.id}
          type="button"
          onClick={(e) => { e.stopPropagation(); onOpen(x.id); }}
          title={`km ${x.fromKm.toFixed(1)}–${x.toKm.toFixed(1)}, ${x.kind === 'climb' ? '+' : '−'}${Math.round(Math.abs(x.heightM))} m. Show it on the map and the profile`}
          className="text-xs font-semibold rounded-full px-2 py-0.5 text-white"
          style={{ background: SECTION_COLOR[x.kind] }}
        >
          {x.id}
        </button>
      ))}
    </span>
  );
}

// Day by Day plan (#20, #32): a table on wide screens, a card per day on phones
// Heat and sun risk (#45)
const HEAT_STYLE = { warm: 'bg-amber-50 text-amber-800', hot: 'bg-orange-100 text-orange-800', 'very-hot': 'bg-red-100 text-red-800' };
function HeatBadge({ level, title }) {
  if (!level) return null;
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${HEAT_STYLE[level.key]}`} title={title}>☀ {level.label}</span>;
}

// Difficulty of one day: the level, and the effort km behind it
const DayRating = ({ rating }) => (rating ? (
  <span title={effortText(rating)}><DifficultyBadge level={rating.level} /><span className="block text-xs text-slate-500">{rating.effort.toFixed(1)} effort</span></span>
) : '–');

function DaySplit({ legs, water, totalKm, selected, onSelect, onEndKm, onReset, fixedEnds = [], daylight, difficulty = [], heat = [], resupply = [], waterPoints = [], weatherDays, sections, onOpenSection }) {
  // The card of the day that is picked, on the map, the profile or here, comes into view
  const cards = useRef(null);
  useEffect(() => {
    const box = cards.current;
    const card = box?.querySelector(`[data-day="${selected}"]`);
    if (card) box.scrollTo({ left: card.offsetLeft - box.offsetLeft - (box.clientWidth - card.offsetWidth) / 2, behavior: 'smooth' });
  }, [selected]);
  const fmtTime = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const litres = waterL;
  const rows = legs.map((leg, i) => {
    const dl = daylight[i];
    const w = weatherDays.find((x) => x.day === leg.day);
    const wx = w && !w.error ? w.summary : null;
    const daySections = sections
      .filter((x) => x.day === leg.day)
      .sort((a, b) => a.fromKm - b.fromKm);
    return { leg, i, dl, wx, daySections, water: water[i], shops: resupply[i] ?? null, wps: waterPoints[i] ?? null };
  });
  const dateLabel = (d) => d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
  // A day end the user typed is marked, with a × that plans the day automatically again (#91)
  const endKm = (leg, i) => {
    if (i >= legs.length - 1) return leg.toKm.toFixed(1);
    const fixed = Number.isFinite(fixedEnds[i]);
    return (
      <>
        {onEndKm ? <EndKmInput key={leg.toKm} leg={leg} totalKm={totalKm} onEndKm={onEndKm} fixed={fixed} /> : leg.toKm.toFixed(1)}
        {fixed && (onEndKm ? (
          <button type="button" className="ml-1 rounded-full bg-amber-100 text-amber-900 hover:bg-amber-200 px-2 py-0.5 text-xs" aria-label={`Day ${leg.day}: plan the end automatically`}
            title="You set where this day ends, so it does not follow the plan settings. Click to plan it automatically again."
            onClick={(e) => { e.stopPropagation(); onEndKm(i, null); }}>fixed ×</button>
        ) : <span className="ml-1 rounded-full bg-amber-100 text-amber-900 px-2 py-0.5 text-xs">fixed</span>)}
      </>
    );
  };
  const temps = (wx) => (wx ? <>{fmt(wx.maxTemp)}° <span className="text-slate-400">/ {fmt(wx.minTemp)}°</span></> : '–');
  const heatOf = (leg) => heat.find((h) => h.day === leg.day);
  // Resupply and water points that day (#57): the count, with their names on hover
  const resupplyText = (pts) => (pts === null ? '–' : (
    <span title={pts.map((r) => `${r.atKm.toFixed(1)} km ${r.type}${r.name ? ` · ${r.name}` : ''}`).join('\n')}>{pts.length}</span>
  ));
  const heatBadge = (leg) => {
    const h = heatOf(leg);
    return h?.level ? <span className="block mt-0.5"><HeatBadge level={h.level} title={`Up to ${Math.round(h.peak)} °C in the sun. See Weather.`} /></span> : null;
  };
  const rain = (wx) => (wx ? `${fmt(wx.rainChance)} % · ${fmt(wx.precip, 1)} mm` : '–');
  const waterText = (wtr) => (wtr ? litres(wtr.perPerson) : '–');
  // One day's details as a card
  const dayDetails = ({ leg, i, dl, wx, daySections, water: wtr, shops, wps }) => (
    <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 text-sm">
      <div><dt className="text-xs text-slate-500">km</dt><dd>{leg.fromKm.toFixed(1)}–{endKm(leg, i)} ({leg.distance.toFixed(1)} km)</dd></div>
      <div><dt className="text-xs text-slate-500">Hiking time</dt><dd>{formatDuration(hoursToMinutes(leg.hours))}</dd></div>
      <div><dt className="text-xs text-slate-500">Ascent / descent</dt><dd>{Math.round(leg.ascent)} / {Math.round(leg.descent)} m</dd></div>
      <div><dt className="text-xs text-slate-500">Difficulty</dt><dd><DayRating rating={difficulty[i]} /></dd></div>
      <div><dt className="text-xs text-slate-500">Water</dt><dd>{waterText(wtr)}</dd></div>
      <div><dt className="text-xs text-slate-500">Water pts</dt><dd>{resupplyText(wps)}</dd></div>
      <div><dt className="text-xs text-slate-500">Resupply pts</dt><dd>{resupplyText(shops)}</dd></div>
      <div><dt className="text-xs text-slate-500">High / low</dt><dd>{temps(wx)}{heatBadge(leg)}</dd></div>
      <div><dt className="text-xs text-slate-500">Rain</dt><dd>{rain(wx)}</dd></div>
      <div><dt className="text-xs text-slate-500">Key climbs</dt><dd><SectionChips items={daySections} onOpen={onOpenSection} /></dd></div>
      <div><dt className="text-xs text-slate-500">Darkness</dt><dd><DarknessBadges dl={dl} /></dd></div>
      <div><dt className="text-xs text-slate-500">Sunrise / sunset</dt><dd>🌅 {dl?.sunrise ? clock(dl.sunrise) : '–'} · 🌇 {dl?.sunset ? clock(dl.sunset) : '–'}</dd></div>
    </dl>
  );
  return (
    <Section title="Day by Day Plan" className={CARD} gap="mb-2"
      actions={onReset && <button type="button" className="text-sm text-emerald-700 underline" onClick={onReset}>Reset day ends</button>}>

      {/* Sunrise and sunset once (#32, #79): they hardly change from day to day. When they move by
          10 minutes or more over the trip, the last day's time is added. */}
      {(() => {
        const first = rows[0]?.dl;
        const last = rows[rows.length - 1]?.dl;
        if (!first?.sunrise && !first?.sunset) return null;
        const moved = (a, b) => a && b && Math.abs(clockMinutes(a) - clockMinutes(b)) >= 10;
        const time = (a, b) => (a ? clock(a) : '–') + (rows.length > 1 && moved(a, b) ? ` (day ${rows.length}: ${clock(b)})` : '');
        return (
          <p className="inline-block rounded-xl bg-amber-50 border border-amber-200 px-3 py-1.5 text-sm text-amber-900 mb-3">
            🌅 Sunrise {time(first.sunrise, last?.sunrise)} · 🌇 Sunset {time(first.sunset, last?.sunset)}
          </p>
        );
      })()}

      {/* Wide screens: one table */}
      <div className="hidden @3xl:block overflow-x-auto">
        <table className="w-full text-sm whitespace-nowrap [&_td]:px-1.5 [&_th]:px-1.5 [&_td]:py-1.5">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="font-medium">Day</th>
              <th className="font-medium">km (distance)</th>
              <th className="font-medium">Difficulty</th>
              <th className="font-medium text-right">↑ / ↓</th>
              <th className="font-medium text-right">Time</th>
              <th className="font-medium">Start–finish</th>
              <th className="font-medium text-right">High / low</th>
              <th className="font-medium text-right">Rain</th>
              <th className="font-medium">Climbs</th>
              <th className="font-medium">Darkness</th>
              <th className="font-medium text-right">Water</th>
              <th className="font-medium text-right">Water pts</th>
              <th className="font-medium text-right">Resupply pts</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ leg, i, dl, wx, daySections, water: wtr, shops, wps }) => (
              <tr
                key={leg.day}
                className={`border-t cursor-pointer ${selected === leg.day ? 'bg-emerald-50' : 'hover:bg-slate-50'}`}
                onClick={(e) => { if (e.target.tagName !== 'INPUT') onSelect(leg.day); }}
              >
                <td><strong>{leg.day}</strong><span className="block text-xs text-slate-500">{dateLabel(leg.start)}</span></td>
                <td>{leg.fromKm.toFixed(1)}–{endKm(leg, i)} <span className="text-slate-500">({leg.distance.toFixed(1)} km)</span></td>
                <td><DayRating rating={difficulty[i]} /></td>
                <td className="text-right">{Math.round(leg.ascent)} / {Math.round(leg.descent)} m</td>
                <td className="text-right">{shortDuration(hoursToMinutes(leg.hours))}</td>
                <td>{fmtTime(leg.start)}–{fmtTime(computeFinish(leg.start, leg.hours))}</td>
                <td className="text-right">{temps(wx)}{heatBadge(leg)}</td>
                <td className="text-right">{rain(wx)}</td>
                <td><SectionChips items={daySections} onOpen={onOpenSection} /></td>
                <td><DarknessBadges dl={dl} short /></td>
                <td className="text-right">{waterText(wtr)}</td>
                <td className="text-right">{resupplyText(wps)}</td>
                <td className="text-right">{resupplyText(shops)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* A narrow panel: a card per day, beside each other, so many days do not make a long page */}
      <div ref={cards} className="@3xl:hidden -mx-1 flex snap-x snap-mandatory gap-3 overflow-x-auto px-1 pb-2">
        {rows.map(({ leg, i, dl, wx, daySections, water: wtr, shops, wps }) => (
          <div
            key={leg.day}
            data-day={leg.day}
            className={`shrink-0 snap-center rounded-xl border p-3 ${rows.length > 1 ? 'w-[88%] @lg:w-[47%]' : 'w-full'} ${selected === leg.day ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}
            onClick={(e) => { if (!['INPUT', 'BUTTON'].includes(e.target.tagName)) onSelect(leg.day); }}
          >
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">Day {leg.day} <span className="font-normal text-slate-500">{dateLabel(leg.start)}</span></span>
              <span className="text-sm">{fmtTime(leg.start)}–{fmtTime(computeFinish(leg.start, leg.hours))}</span>
            </div>
            {dayDetails({ leg, i, dl, wx, daySections, water: wtr, shops, wps })}
          </div>
        ))}
      </div>

      <Note>
        Type where a day ends (km) and press Enter; the days after it are planned again from there. A day end you type is marked &ldquo;fixed&rdquo; and no longer follows the plan settings; its × makes it automatic again. The other days follow the plan (daylight, and the max hours or km per day).
        Water (per person): hiking + ascent + the night after that day. Temperature and rain are for the hiking hours (see Weather).
        Click a climb (C) or descent (D) to see it on the map and the profile. Sunrise and sunset are on day 1 at the end of its stage.
      </Note>
    </Section>
  );
}

const clock = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
// Minutes after midnight of a time, to compare clock times on different days (#79)
const clockMinutes = (d) => d.getHours() * 60 + d.getMinutes();

// ---------- Weather per hiking day (#17, #31) ----------
const SOURCE_NOTE = {
  forecast: 'Forecast',
  archive: 'Measured weather on that day',
};
const fmt = (v, digits = 0) => (typeof v === 'number' && Number.isFinite(v) ? v.toFixed(digits) : '–');
const pad2 = (n) => String(n).padStart(2, '0');
// Open-Meteo hour key ("YYYY-MM-DDTHH:00") of the hour a Date falls in, in local time
const hourKeyOf = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}T${pad2(date.getHours())}:00`;
const sourceNote = (w) => (w.source === 'history' ? `Typical weather (average ${w.years}), not a forecast` : SOURCE_NOTE[w.source]);

// One card per hiking day: day, date, symbol, max/min temperature, rain chance and mm, warnings
function WeatherCard({ d, selected, onSelect }) {
  const head = (
    <>
      <span className="block text-xs font-semibold uppercase tracking-wide text-slate-500">Day {d.day}</span>
      <span className="block font-semibold text-slate-900">{d.start.toLocaleDateString(undefined, { weekday: 'long' })}</span>
      <span className="block text-sm text-slate-600">{d.start.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
    </>
  );
  const base = `w-full text-left rounded-2xl border p-3 transition-colors ${selected ? 'border-emerald-500 ring-2 ring-emerald-500/30 bg-emerald-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`;
  if (d.error) {
    return <button type="button" className={base} onClick={onSelect}>{head}<span className="block mt-2 text-sm text-slate-500">Weather not available</span></button>;
  }
  const w = d.summary;
  const { symbol, label } = describeCode(w.code);
  return (
    <button type="button" className={base} onClick={onSelect} aria-pressed={selected}>
      {head}
      <span className="flex items-center gap-2 mt-2">
        <span className="text-3xl" aria-hidden="true">{symbol}</span>
        <span>
          <span className="block text-lg font-semibold leading-tight">{fmt(w.maxTemp)}°<span className="text-slate-400 font-normal"> / {fmt(w.minTemp)}°</span></span>
          <span className="block text-xs text-slate-500">{label}</span>
        </span>
      </span>
      <span className="block mt-2 text-sm text-sky-700">💧 {fmt(w.rainChance)} % · {fmt(w.precip, 1)} mm</span>
      {w.warnings.length > 0 && (
        <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-red-100 text-red-800 text-xs font-medium px-2 py-0.5">
          ⚠ {w.warnings.length} {w.warnings.length === 1 ? 'warning' : 'warnings'}
        </span>
      )}
      {d.weather.source === 'history' && <span className="block mt-1 text-xs text-amber-700">Typical weather</span>}
    </button>
  );
}

// Loaded by itself once the connection is back
function WeatherMissing({ what }) {
  const connection = useConnection();
  return <p className="text-sm text-slate-600">{connection === 'online' ? `${what} could not be loaded: the weather service did not answer. Try again later.` : `${offlineText(connection)} ${what} appears here when you are connected again.`}</p>;
}

// The selected day in detail: hiking window, warnings, and every hour of the day (#31)
function WeatherDetail({ d }) {
  // Only the hiking hours by default; the whole day on request, remembered in this browser
  const [wholeDay, setWholeDay] = useState(() => Boolean(loadFilters().wxWholeDay));
  const changeWholeDay = (v) => { setWholeDay(v); saveFilter('wxWholeDay', v); };
  if (d.error) return <WeatherMissing what={`The weather for day ${d.day}`} />;
  const w = d.summary;
  const finish = computeFinish(d.start, d.hours);
  const startKey = hourKeyOf(d.start);
  const finishKey = hourKeyOf(finish);
  const all = d.weather.allHours ?? d.weather.hours;
  const isHiking = (time) => time >= startKey && time <= finishKey;
  const hoursShown = wholeDay ? all : all.filter((h) => isHiking(h.time));
  const chart = hoursShown.map((h) => ({
    time: h.time,
    temp: h.temp === null ? null : Math.round(h.temp * 10) / 10,
    rain: h.precip === null ? null : Math.round(h.precip * 10) / 10,
    wind: h.wind === null ? null : Math.round(h.wind),
  }));
  const multiDate = all.length > 24;
  const tick = (t) => (multiDate && t.endsWith('T00:00') ? `${t.slice(8, 10)}.${t.slice(5, 7)}` : t.slice(11, 13));
  const dayPrecip = all.reduce((sum, h) => sum + (Number.isFinite(h.precip) ? h.precip : 0), 0);
  return (
    <Section id="Weather of the day" titleClass="text-lg font-semibold" gap=""
      title={`Day ${d.day}: ${d.start.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`}
      actions={(
        <span className="text-sm text-slate-600">
          Hiking {clock(d.start)}–{clock(finish)} · km {fmt(d.fromKm, 1)}–{fmt(d.toKm, 1)}
        </span>
      )}>
      <p className="text-xs text-slate-500">
        {sourceNote(d.weather)} at km {fmt((d.fromKm + d.toKm) / 2, 1)} ({Math.round(d.elevation)} m).
      </p>
      <dl className="mt-3 grid grid-cols-2 @lg:grid-cols-4 gap-3">
        <Stat label="While hiking" value={`${fmt(w.minTemp)} to ${fmt(w.maxTemp)} °C`} note={describeCode(w.code).label} />
        <Stat label="Rain while hiking" value={`${fmt(w.rainChance)} % · ${fmt(w.precip, 1)} mm`} note={`Whole day ${dayPrecip.toFixed(1)} mm`} />
        <Stat label="Wind while hiking" value={`${fmt(w.wind)} km/h`} note={`Gusts ${fmt(w.gust)} km/h`} />
        <Stat label="Hiking time" value={formatDuration(hoursToMinutes(d.hours))} />
      </dl>
      {w.warnings.length > 0 && (
        <ul className="mt-3 space-y-1">
          {w.warnings.map((t) => <li key={t} className="text-sm rounded-lg bg-red-50 text-red-800 px-3 py-1.5">⚠ {t}</li>)}
        </ul>
      )}
      <div className="mt-4 inline-flex rounded-lg border border-slate-300 overflow-hidden text-sm" role="group" aria-label="Hours shown">
        {[[false, 'Hiking hours'], [true, 'Whole day']].map(([v, label]) => (
          <button key={label} type="button" aria-pressed={wholeDay === v} onClick={() => changeWholeDay(v)}
            className={`px-3 py-1 ${wholeDay === v ? 'bg-emerald-600 text-white' : 'bg-white text-slate-700 hover:bg-slate-100'}`}>{label}</button>
        ))}
      </div>
      <div className="h-56 w-full mt-2">
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart data={chart} margin={{ top: 5, right: 5, left: -10, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="time" tick={{ fontSize: 11 }} tickFormatter={wholeDay ? tick : (t) => t.slice(11, 13)} interval={wholeDay ? 2 : 0} />
            <YAxis yAxisId="t" tick={{ fontSize: 11 }} unit="°" width={40} />
            <YAxis yAxisId="r" orientation="right" tick={{ fontSize: 11 }} width={36} allowDecimals />
            <Tooltip labelFormatter={(t) => `${t.slice(11, 16)}${isHiking(t) ? ' (hiking)' : ''}`} />
            <Legend wrapperStyle={{ fontSize: 12 }} />
            {wholeDay && <ReferenceArea yAxisId="t" x1={startKey} x2={finishKey} fill="#10b981" fillOpacity={0.12} label={{ value: 'Hiking', position: 'insideTop', fontSize: 11, fill: '#047857' }} />}
            <Bar yAxisId="r" dataKey="rain" name="Rain (mm)" fill="#60a5fa" />
            <Line yAxisId="t" type="monotone" dataKey="temp" name="Temperature (°C)" stroke="#ef4444" dot={false} isAnimationActive={false} />
            <Line yAxisId="r" type="monotone" dataKey="wind" name="Wind (km/h)" stroke="#6b7280" dot={false} strokeDasharray="4 2" isAnimationActive={false} />
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="overflow-x-auto mt-3">
        <table className="w-full text-sm whitespace-nowrap [&_td]:px-2 [&_th]:px-2">
          <thead>
            <tr className="text-left text-slate-500">
              <th className="font-medium">Time</th>
              <th className="font-medium">Weather</th>
              <th className="font-medium text-right">Temp</th>
              <th className="font-medium text-right">Rain</th>
              <th className="font-medium text-right">Chance</th>
              <th className="font-medium text-right">Wind / gusts</th>
            </tr>
          </thead>
          <tbody>
            {hoursShown.map((h) => {
              const hiking = isHiking(h.time);
              const { symbol, label } = describeCode(h.code);
              return (
                <tr key={h.time} className={`border-t ${hiking ? 'bg-emerald-50 text-slate-900' : 'text-slate-500'}`}>
                  <td>{multiDate ? `${h.time.slice(8, 10)}.${h.time.slice(5, 7)} ` : ''}{h.time.slice(11, 16)}{hiking && <span className="ml-1 text-emerald-700 text-xs">hiking</span>}</td>
                  <td><span aria-hidden="true">{symbol}</span> {label}</td>
                  <td className="text-right">{fmt(h.temp)} °C</td>
                  <td className="text-right">{fmt(h.precip, 1)} mm</td>
                  <td className="text-right">{fmt(h.rainChance)} %</td>
                  <td className="text-right">{fmt(h.wind)} / {fmt(h.gust)} km/h</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Section>
  );
}

// When the weather was loaded, and a note when it could not be renewed. days: with weather
const loadedText = (at) => {
  const date = new Date(at);
  const today = date.toDateString() === new Date().toDateString();
  return `${today ? 'today' : `on ${date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}`} at ${clock24(date)}`;
};
const oldestWeather = (days) => days.filter((d) => d.weather).reduce((least, d) => Math.min(least, d.weather.at ?? 0), Infinity);
// The warning of the Weather tile when weather more than a day old could not be renewed
function dayOldWeather({ days, renewing }) {
  const at = oldestWeather(days);
  if (renewing || !days.some((d) => d.old) || Date.now() - at < 86400000) return '';
  return at ? `Weather loaded ${loadedText(at)}, not renewed yet` : 'Weather loaded some time ago, not renewed yet';
}
function WeatherAge({ days, renewing, onAgain }) {
  const connection = useConnection();
  const at = oldestWeather(days);
  if (at === Infinity) return null;
  const old = days.some((d) => d.old);
  if (old && !renewing) {
    const from = at ? `The weather below was loaded ${loadedText(at)}.` : 'The weather below was loaded some time ago.';
    return (
      <p className="mb-3 rounded-lg border border-amber-300 bg-amber-50 text-amber-900 px-3 py-2 text-sm">
        {connection === 'online' ? `The weather service did not answer. ${from} The app tries again by itself.` : `${offlineText(connection)} ${from} It is renewed when you are connected again.`}
      </p>
    );
  }
  return (
    <p className="mb-3 text-xs text-slate-500">
      {old ? 'Loading the latest weather…' : <>Loaded {loadedText(at)}.{connection === 'online' && !renewing && <>{' '}<button type="button" className="text-sky-700 underline" onClick={onAgain}>Load again</button></>}</>}
    </p>
  );
}

function WeatherSection({ state, onAgain }) {
  const [selected, setSelected] = useState(1);
  const days = state.status === 'ok' ? state.days : [];
  const current = days.find((d) => d.day === selected) ?? days[0];
  return (
    <div>
      {state.status === 'idle' && <p>Set a start date and time to see the weather.</p>}
      {state.status === 'loading' && <p>Loading weather…</p>}
      {state.status === 'error' && <WeatherMissing what="The weather" />}
      {state.status === 'ok' && (
        <>
          <WeatherAge days={days} renewing={state.renewing} onAgain={onAgain} />
          <div className="grid grid-cols-2 @lg:grid-cols-3 @3xl:grid-cols-4 gap-3">
            {days.map((d) => <WeatherCard key={d.day} d={d} selected={current?.day === d.day} onSelect={() => setSelected(d.day)} />)}
          </div>
          <p className="text-xs text-slate-500 mt-2">Temperatures, rain and warnings on the cards are for the hiking hours. Click a day for every hour of it.</p>
          {current && <div className="mt-4 pt-4 border-t"><WeatherDetail d={current} /></div>}
        </>
      )}
      <p className="text-xs text-slate-500 mt-3">
        From Open-Meteo. Forecast up to 15 days ahead; later dates show the 5-year average for those dates.
        Warnings are worked out from the forecast (heat, heavy rain, thunderstorms, strong wind, frost at the highest point); they are not official weather alerts.
      </p>
    </div>
  );
}

// Requests for shared plans; without an answer after a while, the app goes on without the online storage
const sendShare = (url, options) => netFetch(url, { ...options, signal: AbortSignal.timeout(30000) });

const LEAST_PROFILE = 84; // px: heading and a flat graph
const LEAST_MAP = 110; // px that always stay for the map

export default function TrailAnalyzer() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fileAnalysis, setAnalysis] = useState(null);
  // Walk the trail the other way (#49): set in Hike Plan Parameters, applied when the sheet closes
  const [reversed, setReversed] = useState(false);
  const [foundHeights, setFoundHeights] = useState(null); // looked up for a file without heights, one for each point
  const [reverseDraft, setReverseDraft] = useState(null);
  // Start from the beginning, or from the trail point nearest to the current location (#63): startKm along the
  // walking direction; the plan then covers the trail from there on
  const [startKm, setStartKm] = useState(0);
  const [locating, setLocating] = useState(null); // null | 'busy' | { error } | { offM }
  const directed = useMemo(() => (fileAnalysis && reversed ? reverseAnalysis(fileAnalysis) : fileAnalysis), [fileAnalysis, reversed]);
  const analysis = useMemo(() => (directed && startKm > 0 ? trimAnalysis(directed, startKm) ?? directed : directed), [directed, startKm]);
  const [fileName, setFileName] = useState('');
  const [trailName, setTrailName] = useState('');
  const [movingSpeed, setMovingSpeed] = useState(MOVING_SPEED_DEFAULT);
  // Speed on footpaths, dirt roads and paved ways, in % of the moving speed (surface.js)
  const [waySpeeds, setWaySpeeds] = useState(WAY_SPEEDS_DEFAULT);
  // The kinds of way along the open file's trail: { for (its analysis), parts (null when they could not be loaded) }
  const [foundWays, setFoundWays] = useState(null);
  const fileWays = foundWays && foundWays.for === fileAnalysis ? foundWays.parts : null;
  // The same along the trail as it is planned: in its direction, from its start on the trail
  const timed = useMemo(() => {
    if (!analysis || !fileWays) return analysis;
    const before = (directed.stats.totalDistance - analysis.stats.totalDistance) * 1000;
    const parts = reversed ? turnParts(fileWays) : fileWays;
    return { ...analysis, ways: before > 1 ? cutParts(parts, before) : parts };
  }, [analysis, directed, reversed, fileWays]);
  // Break minutes per km and per 100 m of ascent
  const [breakPerKm, setBreakPerKm] = useState(BREAK_MIN_PER_KM_DEFAULT);
  const [breakPer100m, setBreakPer100m] = useState(BREAK_MIN_PER_100M_DEFAULT);
  // Pack weight slows moving speed (Pandolf); body weight is needed for the equation
  const [packWeight, setPackWeight] = useState(PACK_WEIGHT_DEFAULT_KG);
  // Extra break minutes per moving hour per kg of pack
  const [packBreakRate, setPackBreakRate] = useState(PACK_BREAK_MIN_PER_KG_HOUR_DEFAULT);
  // Body weight is kept as typed, so typing e.g. 88.8 is not clamped after its first digit
  const [bodyWeightText, setBodyWeightText] = useState(String(BODY_WEIGHT_DEFAULT_KG));
  const bodyWeight = bodyWeightOf(bodyWeightText);
  // A shared plan has the slowdown by the pack in place of the sender's body weight. It is used until a weight is typed
  const [givenSlowdown, setGivenSlowdown] = useState(null);
  const packSlowdown = bodyWeightText === '' ? givenSlowdown : null;
  const slowdownUsed = packSlowdown?.pack === packWeight && packSlowdown.speed === movingSpeed;
  const [startDateTime, setStartDateTime] = useState(() => toDateTimeLocalValue(nextQuarter(new Date())));
  // The trail point under the mouse, in either the graph or the map: { index, source: 'chart' | 'map' }
  const [hover, setHover] = useState(null);
  // Map and elevation graph fill the browser window; everything else is hidden
  // Litres per hour per person typed by the user; null = use the value from the temperature
  const [lphOverride, setLphOverride] = useState(null);
  // Plan mode (#28, #29, #66, #70, #75): 'km' (stop at a max distance per day; the default), 'hours' (stop at a
  // max hiking time per day) or 'daylight' (hike from morning to evening: day 1 from the planned start, next days
  // from "Next days start at", every day until sunset minus "Stop hiking before sunset", which limits the other modes too).
  const [planMode, setPlanMode] = useState('km');
  const [maxDayHours, setMaxDayHours] = useState(MAX_DAY_HOURS_DEFAULT);
  const [maxDayKm, setMaxDayKm] = useState(MAX_DAY_KM_DEFAULT);
  // Springs are often dry or not drinkable; hidden from the water points by default (#29)
  const [hideSprings, setHideSprings] = useState(() => loadFilters().hideSprings ?? true);
  const [morningStart, setMorningStart] = useState(MORNING_START_DEFAULT);
  const [stopBeforeSunset, setStopBeforeSunset] = useState(STOP_BEFORE_SUNSET_MIN_DEFAULT);
  // Multi-day legs (#20): where each day ends (km, null = equal hiking time) and the selected day
  // Both are kept with the file and number of days they belong to, so a change of either starts again
  const [dayEndsState, setDayEndsState] = useState({ for: null, ends: [] });
  const [selectedDayState, setSelectedDayState] = useState({ for: null, day: null });
  // Litres per person per night: dinner, drinking during the night and breakfast
  const [overnightLitres, setOvernightLitres] = useState(1);
  // Extra millilitres per person per 100 m of ascent (0 switches it off)
  const [ascentMl, setAscentMl] = useState(ASCENT_ML_DEFAULT);
  // Water points near the trail: { status: 'idle' | 'loading' | 'ok' | 'error', points }
  const [waterPoints, setWaterPoints] = useState({ status: 'idle', points: [] });
  const [waterPointsTry, setWaterPointsTry] = useState(0);
  // Online data (weather, hike temperature, countries) by request, saved with the plan (#63)
  const netCacheRef = useRef({ weather: {}, countries: {} });
  const [refreshKey, setRefreshKey] = useState(0);
  const [weatherSince, setWeatherSince] = useState(0); // weather loaded before this moment (ms) is loaded again
  const online = useConnection() === 'online';
  // Parameter sets (#63)
  const [paramSets, setParamSets] = useState(() => loadParamSets(FACTORY_PARAMS));
  const [activeSet, setActiveSet] = useState(DEFAULT_SET);
  // ---------- On-trail mode (#55) ----------
  // null = off; { status: 'waiting' | 'ok' | 'error', error, lat, lon, acc, time, index, km, offM }
  const [gps, setGps] = useState(null);
  const watchIdRef = useRef(null);
  const trackPointsRef = useRef([]);
  const [followTick, setFollowTick] = useState(0);
  const [baseLayer, setBaseLayer] = useState(() => (SHOWN_LAYERS[loadFilters().baseLayer] ? loadFilters().baseLayer : 'OpenStreetMap'));
  const [tileDl, setTileDl] = useState(null); // null | { status: 'busy' | 'done' | 'stopped', done, total, failed }
  const tileAbortRef = useRef(null);
  const [installEvent, setInstallEvent] = useState(null);
  const [swReady, setSwReady] = useState(() => typeof navigator !== 'undefined' && Boolean(navigator.serviceWorker?.controller));
  useEffect(() => {
    const onPrompt = (e) => { e.preventDefault(); setInstallEvent(e); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    navigator.serviceWorker?.ready.then(() => setSwReady(true)).catch(() => {});
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
      tileAbortRef.current?.abort();
    };
  }, []);
  // ---------- Calibrate pace from past hikes (#56) ----------
  const [calHikes, setCalHikes] = useState(() => (typeof localStorage === 'undefined' ? [] : loadHikes()));
  const [showCal, setShowCal] = useState(false);
  const [calMsg, setCalMsg] = useState('');
  const [calBusy, setCalBusy] = useState(false);
  // The values last applied from a calibration, kept with the plan's settings: { at, hikes, movingSpeed, breakPerKm, breakPer100m }
  const [calibration, setCalibration] = useState(null);
  const writeHikes = (next) => { setCalHikes(next); storeHikes(next); };
  // Export file names (#63)
  const [exportName, setExportName] = useState(null);
  const [pdfName, setPdfName] = useState('');
  // Share dialog (#58): null, or { status, url, thinnedM, copied }
  const [share, setShare] = useState(null);
  // Map legend open or folded (#59): folded by default (#63); the user's choice is remembered on this device
  const [legendOpen, setLegendOpen] = useState(() => {
    try { return localStorage.getItem('mapLegendShown') === '1'; } catch { return false; }
  });
  // Over the whole screen the legend is open, unless that is a phone's; that is not remembered
  const [fullLegend, setFullLegend] = useState(() => window.innerWidth >= 640 && window.innerHeight >= 600);
  const toggleLegend = (open) => {
    if (full) { setFullLegend(open); return; }
    setLegendOpen(open);
    try { localStorage.setItem('mapLegendShown', open ? '1' : '0'); } catch { /* no storage */ }
  };
  // Resupply points near the trail (#57): like the water points, and kept with the saved plan
  const [resupply, setResupply] = useState({ status: 'idle', points: [] });
  const [resupplyTry, setResupplyTry] = useState(0);
  const [resupplyCache, setResupplyCache] = useState(null);
  const [rsHiddenGroups, setRsHiddenGroups] = useState(() => loadFilters().rsHiddenGroups ?? []);
  const [rsHiddenConfidence, setRsHiddenConfidence] = useState(() => loadFilters().rsHiddenConfidence ?? []);
  // Water points as loaded from OpenStreetMap, kept with the saved plan (#59): { fetchedAt, points } | null
  const [waterCache, setWaterCache] = useState(null);
  // Countries the trail passes through (#49): { status: 'idle' | 'loading' | 'ok' | 'error', list: [{ code, name }] }
  const [countries, setCountries] = useState({ status: 'idle', list: [] });
  // Water point filters (#25): types shown and maximum distance off the trail
  const [wpHiddenTypes, setWpHiddenTypes] = useState(() => loadFilters().wpHiddenTypes ?? []);
  // Confidence levels hidden (#93)
  const [wpHiddenConfidence, setWpHiddenConfidence] = useState(() => loadFilters().wpHiddenConfidence ?? []);
  // The other lines of the legend hidden: 'true', 'null', 'false' (drinkable, unknown, not drinking water)
  const [wpHiddenQuality, setWpHiddenQuality] = useState(() => loadFilters().wpHiddenQuality ?? []);
  const [wpMaxM, setWpMaxM] = useState(() => loadFilters().wpMaxM ?? WATER_POINT_FILTER_DEFAULT_M);
  // Map layers switched off in the map's layer menu (#85)
  // Layer names were renamed (Water points -> Water pts, Resupply -> Resupply pts); saved choices follow
  const OVERLAY_RENAMES = { 'Water points': 'Water pts', Resupply: 'Resupply pts' };
  const [hiddenOverlays, setHiddenOverlays] = useState(() => (loadFilters().hiddenOverlays ?? []).map((n) => OVERLAY_RENAMES[n] ?? n));
  // The layers of extraLayers.jsx that are switched on, by name; off at first
  const [shownExtras, setShownExtras] = useState(() => loadFilters().shownExtras ?? []);
  const extraOn = (key) => shownExtras.includes(EXTRA[key]);
  // The filters belong to the person, not to the plan (#85): changing one saves it in this browser, and every
  // plan opens with them. Only a shared read-only plan shows the filters it was shared with.
  const FILTER_SETTERS = { wpHiddenTypes: setWpHiddenTypes, wpHiddenConfidence: setWpHiddenConfidence, wpHiddenQuality: setWpHiddenQuality, wpMaxM: setWpMaxM, rsHiddenGroups: setRsHiddenGroups, rsHiddenConfidence: setRsHiddenConfidence, hideSprings: setHideSprings, baseLayer: setBaseLayer, hiddenOverlays: setHiddenOverlays, shownExtras: setShownExtras };
  const changeFilter = (key, value) => { FILTER_SETTERS[key](value); saveFilter(key, value); };
  const openFilters = (st, shared) => {
    const mine = shared ? {} : loadFilters();
    setWpHiddenTypes(mine.wpHiddenTypes ?? st.wpHiddenTypes ?? []);
    setWpHiddenConfidence(mine.wpHiddenConfidence ?? st.wpHiddenConfidence ?? []);
    setWpHiddenQuality(mine.wpHiddenQuality ?? st.wpHiddenQuality ?? []);
    setWpMaxM(mine.wpMaxM ?? st.wpMaxM ?? WATER_POINT_FILTER_DEFAULT_M);
    setRsHiddenGroups(mine.rsHiddenGroups ?? st.rsHiddenGroups ?? []);
    setRsHiddenConfidence(mine.rsHiddenConfidence ?? st.rsHiddenConfidence ?? []);
    setHideSprings(mine.hideSprings ?? st.hideSprings ?? true);
  };
  // One screen: the map stays, and one panel at a time opens beside it (on a phone: below it)
  // tile: 'plans' | 'route' | 'time' | 'days' | 'climbs' | 'weather' | 'water' | 'ontrail', or null for none
  const [openedTile, setTile] = useState('plans');
  // Only the map and the elevation profile. The panel that was open comes back afterwards
  const [full, setFull] = useState(false);
  const tile = full ? null : openedTile;
  const [bigPanel, setBigPanel] = useState(false);
  const [editRoute, setEditRoute] = useState(false); // whether a tap on the map changes the route
  const [comparing, setComparing] = useState(false);
  const [comparePdf, setComparePdf] = useState(null); // when "Share as PDF" was pressed on the Compare screen, or null
  const [profileOpen, setProfileOpen] = useState(true);
  const [playFor, setPlayFor] = useState(null); // "Play the hike": the trail (analysis) it was started for, or null; another trail ends it
  const playOpen = playFor !== null && playFor === analysis;
  const player = usePlayer();
  // Which part of the screen's height the elevation profile takes: { wide, narrow }, remembered on this device
  const [profileShares, setProfileShares] = useState(() => { try { return JSON.parse(localStorage.getItem('profileShares')) ?? {}; } catch { return {}; } });
  const [routeSlot, setRouteSlot] = useState(null); // where the planner puts its settings and routes
  const [rootRef, box] = useBoxSize();
  const wide = box.w >= 900 || (box.w > box.h && box.h < 600 && box.w >= 560); // the panel is beside the map
  const [byItself, setByItself] = useState(false); // the app opened the panel: its help tooltips wait until the person does
  const openTile = (id) => {
    setComparing(false);
    setTile(id);
    setByItself(false);
    if (id === null) setBigPanel(false); else setEditRoute(id === 'route');
  };
  const pressTile = (id) => openTile(tile === id && !comparing ? null : id);
  // The hike being planned or edited: a new one (loaded: null), or the one that was loaded, see firstDraft in PlanHike.jsx
  const [session, setSession] = useState(NEW_HIKE);
  // The route Details and Results are about: { id of its session, route, planner (saved with the plan) }, and the
  // route the Route step shows now. While they differ, Details and Results cannot be opened.
  const [current, setCurrent] = useState(null);
  // Lines the person drew where the map has no path are dashed on the maps of Results too
  const drawnRoute = current?.route?.marks?.drawn.length ? current.route : null;
  const [shownRoute, setShownRoute] = useState(null);
  const [canGoOn, setCanGoOn] = useState(false); // whether there is a route that is not being changed now
  const [picked, setPicked] = useState(0); // how many of the routes found would be compared: 2 or 3, or 0
  const [mapRoutes, setMapRoutes] = useState(null); // all routes on the map: one that was removed is no longer among them
  const onShown = useCallback((route, ok, count) => { setShownRoute(route); setCanGoOn(ok); setPicked(count); }, []);
  const plannerRef = useRef(null);
  const [showParams, setShowParams] = useState(false);
  // Menu at the top right: the actions that are rarely used, landscape view and dark mode
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef(null);
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false); };
    const onKey = (e) => { if (e.key === 'Escape') setMenuOpen(false); };
    document.addEventListener('pointerdown', onDown);
    window.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('pointerdown', onDown); window.removeEventListener('keydown', onKey); };
  }, [menuOpen]);
  const helpTips = useHelpTips();
  const [dark, setDark] = useState(loadDark);
  const toggleDark = () => { applyDark(!dark); setDark(!dark); };
  // Landscape view: null, 'native' (screen turned, full screen) or 'rotated' (the app drawn turned)
  const [landscape, setLandscape] = useState(null);
  const toggleLandscape = async () => {
    if (landscape) { await leaveLandscape(landscape); setLandscape(null); return; }
    setLandscape(await enterLandscape());
  };
  useEffect(() => {
    if (landscape !== 'native') return undefined;
    // Leaving full screen (the back button) ends the landscape view
    const onChange = () => { if (!document.fullscreenElement) setLandscape(null); };
    document.addEventListener('fullscreenchange', onChange);
    return () => document.removeEventListener('fullscreenchange', onChange);
  }, [landscape]);
  // Printable plan report (#34), shown instead of the app
  const [showReport, setShowReport] = useState(null); // the time the report was opened, or null

  const handleFileUpload = (event) => {
    loadFile(event.target.files?.[0]);
    event.target.value = ''; // picking the same file again reloads it
  };

  // Drag and drop onto the file field
  const [dragOver, setDragOver] = useState(false);
  const hasFile = (event) => [...(event.dataTransfer?.types ?? [])].includes('Files');
  const handleDragOver = (event) => {
    if (!hasFile(event)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
    setDragOver(true);
  };
  const handleDrop = (event) => {
    if (!hasFile(event)) return;
    event.preventDefault();
    setDragOver(false);
    loadFile(event.dataTransfer.files?.[0]);
  };

  // Saved plans (#43): the file just loaded (to save it with the plan) and the list for the Start step
  const [loadedFile, setLoadedFile] = useState(null);
  const [savedPlans, setSavedPlans] = useState([]);
  useEffect(() => { listPlans().then(setSavedPlans); listBin(); }, []); // listBin deletes what was in the bin for too long
  // Sync between devices: a newer version of the open plan waits until the person takes it (openNewer)
  const sync = useSync();
  const syncAlert = syncProblem(sync, online); // shown on the menu button
  const loadedId = loadedFile ? planId(loadedFile.name, loadedFile.size) : null;
  useEffect(() => { setOpenPlan(loadedId); }, [loadedId]);
  // The code of a pairing link (the QR code), to be confirmed in "Your data"; it is removed from the address at once
  const [pairText, setPairText] = useState(() => (SYNC_ADDRESS && window.location.hash.startsWith(PAIR_PREFIX) ? window.location.hash : null));
  const [garminText, setGarminText] = useState(() => (window.location.hash.startsWith(GARMIN_PREFIX) ? window.location.hash : null));
  const garminKey = useGarminKey();
  const [garminSend, setGarminSend] = useState(false);
  const [showAbout, setShowAbout] = useState(false);
  const [showData, setShowData] = useState(pairText !== null); // "Your data", opened from the menu
  useEffect(() => {
    const clear = () => window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if ([PAIR_PREFIX, GARMIN_PREFIX].some((p) => window.location.hash.startsWith(p))) clear();
    // Such a link opened while the app is already open changes only the address, the page is not loaded again
    const onHash = () => {
      const { hash } = window.location;
      if (hash.startsWith(GARMIN_PREFIX)) { clear(); setGarminText(hash); }
      if (SYNC_ADDRESS && hash.startsWith(PAIR_PREFIX)) { clear(); setPairText(hash); setShowData(true); }
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  const [sharedFile, setSharedFile] = useState(null);
  const takeTurn = useRef(0); // counts the routes and files opened, so that a slow one does not replace a later one
  // Compare tab: the second trail, { file, plan (the saved plan it came from, or null), name, analysis, reversed,
  // water, resupply } or null. Kept until another trail is opened; not saved with the plan.
  const [second, setSecond] = useState(null);
  const [secondBusy, setSecondBusy] = useState(false);
  const [secondError, setSecondError] = useState('');
  // Compare, opened from the Route step: the routes found there, { list: [{ analysis, label, file, startAt, route, name,
  // planner }], a, b, c (which ones; b null: compared with `second`; c null: only two) }. null: the open trail is compared.
  // Opened from Start: { ownSettings: true, list (plans, see planItems.js), a, b, c }
  const [found, setFound] = useState(null);
  // The plans ticked in Start, in the order they were ticked
  const [ticks, setTicks] = useState([]);
  const ticked = ticks.map((id) => savedPlans.find((p) => p.id === id)).filter(Boolean);
  const toggleTick = (id) => setTicks(ticks.includes(id) ? ticks.filter((x) => x !== id) : [...ticked.map((p) => p.id), id]);
  // A plan opened from a shared link is read-only (#68): everything can be looked at, no setting changed.
  // It stays read-only when opened again from Start.
  const [readOnly, setReadOnly] = useState(false);
  // A shared plan link (#58): "#plan=…" (the plan itself) or "#s=…" (the key of a plan in the online storage) opens the
  // plan, then the link part is removed from the address
  useEffect(() => {
    const { hash } = window.location;
    const short = hash.startsWith(SHORT_PREFIX);
    if (!short && !hash.startsWith(LINK_PREFIX)) return;
    const clear = () => window.history.replaceState(null, '', window.location.pathname + window.location.search);
    if (!short) clear();
    if (short) setLoading(true);
    (short ? readShortLink({ address: SYNC_ADDRESS, send: sendShare, hash }) : readPlanLink(hash)).then((shared) => {
      if (short) setLoading(false);
      if (shared?.error === 'unreachable') { setError('The shared plan could not be loaded. Check the internet connection, then reload this page.'); return; }
      if (short) clear();
      if (shared?.error) setError('This plan link has expired or is incomplete. Ask for a new link, or for the plan file.');
      else if (shared) setSharedFile(new File([shared.gpxText], `${safeFileName(shared.name)} - plan.gpx`, { type: 'application/gpx+xml' }));
      else setError('This plan link is incomplete or damaged. Ask for the link again, or for the plan file.');
    });
  }, []);

  // Asks the browser not to delete the plans when storage runs low; the lists then show its answer
  const askToProtect = () => protectStorage().then(() => setSavedPlans((x) => [...x]));
  // Adds the plans of a backup file to the lists in Start
  const [backupNote, setBackupNote] = useState(null); // { text } or { error }: the outcome, shown in "Your data" or with the lists
  const openData = (open) => { setBackupNote(null); setShowData(open); };
  const restoreBackup = async (file) => {
    setError('');
    setBackupNote(null);
    setLoading(true);
    try {
      const { plans, damaged } = await readBackup(file);
      const { added, updated, unchanged, overflow } = await addPlans(plans);
      const parts = [
        `${added} ${added === 1 ? 'plan' : 'plans'} added`,
        updated && `${updated} updated`,
        unchanged && `${unchanged} already here`,
      ].filter(Boolean).join(', ');
      const extra = [
        overflow && ` Recent is full, so ${overflow} ${overflow === 1 ? 'was' : 'were'} put in Saved.`,
        damaged && ` ${damaged} damaged ${damaged === 1 ? 'entry was' : 'entries were'} left out.`,
      ].filter(Boolean).join('');
      const stored = await listPlans();
      setSavedPlans(stored);
      // The open plan is an older version than the one in the backup: open that, or the next automatic save undoes it
      const newer = stored.find((p) => p.id === loadedId && p.savedAt !== savedPlans.find((x) => x.id === loadedId)?.savedAt && plans.some((x) => x.id === p.id && x.savedAt === p.savedAt));
      if (newer) await openSavedPlan(newer);
      setBackupNote({ text: `Backup opened: ${parts}.${extra}${newer ? ' The open plan now shows the newer version from the backup.' : ''}` });
      askToProtect();
    } catch (e) {
      setBackupNote({ error: /backup/.test(e?.message) ? e.message : 'The plans could not be stored. The storage of this browser may be full.' });
    } finally {
      setLoading(false);
    }
  };

  // Shows a loaded trail in the Route step. planner: what the planner showed when the plan was saved, or null
  const openSession = (trail, name, planner) => {
    // A plan saved before its heights were known
    const old = planner?.result?.routes[planner.chosen];
    if (old?.loaded && old.up === null && hasHeights(trail)) {
      const routes = planner.result.routes.map((r, i) => (i === planner.chosen ? trackRoute(trail, r.vias, r.marks) : r));
      planner = { ...planner, result: { ...planner.result, routes } };
    }
    const route = planner?.result?.routes[planner.chosen] ?? trackRoute(trail);
    const id = `trail ${Date.now()}`;
    setSession({ id, loaded: { route, name, planner } });
    setCurrent({ id, route, planner });
    setShownRoute(route);
  };
  // Reads a GPX or FIT file and shows its trail in the Route step. With `restore` (a saved plan) its settings are
  // put back. Routes of the planner are taken over by takeRoute.
  const loadFile = async (file, restore = null, fromLink = false) => {
    if (!file) return;
    if (isBackupFile(file)) { await restoreBackup(file); return; }
    takeTurn.current += 1; // a route on its way to the results is not wanted any more
    let locked = fromLink || Boolean(restore?.readOnly);
    setReadOnly(locked);
    setShowParams(false);
    setLoadedFile(file);
    setFileName(file.name);
    setTrailName(nameOfFile(file.name));
    setLoading(true);
    setError('');
    setHover(null);
    try {
      const read = await readTrailFile(file, file.name);
      const { fit, text } = read;
      let result = read.analysis;
      // A plan file shared from this app (#58) carries its settings: open it like a saved plan
      if (!restore && !fit) {
        const shared = readPlanFile(text);
        if (shared) restore = { settings: shared.settings, dayEnds: shared.dayEnds ?? [], water: shared.water ?? null, resupply: shared.resupply ?? null };
      }
      if (!result) setError(fit ? 'No positions found in this FIT file.' : 'No route or track points found in this GPX file.');
      // A link to a plan you shared yourself (#77) opens your own plan, editable: the one it was shared from,
      // or one with the same name and length; else the link's plan, editable. Only others get it read-only.
      if (fromLink && result) {
        const st = restore?.settings ?? {};
        const mine = st.sharedBy && st.sharedBy === browserId();
        const plans = await listPlans();
        const own = plans.filter((p) => !p.readOnly);
        const sameTrail = (p) => (p.trailName || '') === (st.trailName || '') && Math.abs(p.distanceKm - result.stats.totalDistance) < 0.3;
        const match = (mine && own.find((p) => p.id === st.sharedFrom)) || own.find(sameTrail);
        if (match) {
          await loadFile(new File([match.file], match.fileName), { ...match, shownAtOnce: true });
          return;
        }
        if (mine) { locked = false; setReadOnly(false); }
      }
      // A file without heights: look them up, once; they are saved with the plan
      let heights = null;
      if (result && !hasHeights(result)) {
        heights = restore?.heights ?? (isOnline() ? await findHeights(result) : null);
        if (heights) result = putHeights(result, heights);
      }
      setFoundHeights(heights);
      setReversed(Boolean(restore?.settings?.reversed));
      // Weather and other online data saved with the plan (#63), so it opens without internet
      onlineDelay.current = 0;
      waterAlong.current = result ? waterLine(result.points) : null;
      resupplyAlong.current = waterAlong.current;
      netCacheRef.current = restore?.net ? { ...restore.net } : { weather: {}, countries: {} };
      setRefreshKey(0);
      if (!restore) { setStartKm(0); setLocating(null); }
      openFilters(restore?.settings ?? {}, locked);
      // A saved plan brings its water points, unless they are older than WATER_CACHE_DAYS (#59)
      setWaterCache(freshPoints(restore?.water, WATER_LIST_VERSION));
      setResupplyCache(freshPoints(restore?.resupply, RESUPPLY_LIST_VERSION));
      setReverseDraft(null);
      setSecond(null);
      setSecondError('');
      setFound(null);
      setAnalysis(result);
      const ways = restore?.ways ?? restore?.settings?.ways;
      setFoundWays(result && ways ? { for: result, parts: ways } : null);
      if (result) {
        const back = Boolean(restore?.settings?.reversed);
        openSession(back ? reverseAnalysis(result) : result, restore?.settings?.trailName || nameOfFile(file.name), back ? null : restore?.planner ?? null);
      }
      if (result && restore) {
        applySettings(restore.settings, restore.dayEnds, result);
      }
      if (result) { openTile('time'); setByItself(true); }
    } catch {
      setError('Could not read this file. Use a GPX file or a Garmin FIT course or activity file.');
      setAnalysis(null);
    } finally {
      setLoading(false);
    }
  };

  // Reads the second trail of the Compare tab, from a file or a saved plan. Returns whether it worked.
  const loadSecond = async (file, plan = null) => {
    setSecondBusy(true);
    setSecondError('');
    try {
      const { analysis: read, text } = await readTrailFile(file, file.name);
      const heights = read && !hasHeights(read) ? plan?.heights ?? await findHeights(read) : null;
      const result = heights ? putHeights(read, heights) : read;
      if (!(result?.points.length > 1)) { setSecondError('No route or track points found in this file.'); return false; }
      const saved = plan ?? (text ? readPlanFile(text) : null);
      const ways = saved?.ways ?? saved?.settings?.ways ?? (usesKinds(waySpeeds) ? await findWays(result.points) : null);
      if (ways) result.ways = ways;
      setSecond({
        file, plan, analysis: result,
        name: saved?.settings?.trailName || nameOfFile(file.name),
        way: wayOf(saved?.planner?.result?.routes[saved.planner.chosen]),
        reversed: Boolean(saved?.settings?.reversed), water: freshPoints(saved?.water), resupply: freshPoints(saved?.resupply),
      });
      return true;
    } catch {
      setSecondError('Could not read this file. Use a GPX file or a Garmin FIT course or activity file.');
      return false;
    } finally {
      setSecondBusy(false);
    }
  };

  // Opens Compare from the Route step. list: its routes, or null for the open trail; picks: which of them, up to three
  const compareFound = async (list, picks = []) => {
    setSecondError('');
    if (list) {
      const read = await Promise.all(list.map(async (r) => {
        if (!foundAnalyses.has(r.route)) {
          const { analysis: x } = await readTrailFile(r.file, r.file.name);
          const heights = hasHeights(x) ? null : await findHeights(x);
          const whole = heights ? putHeights(x, heights) : x;
          const ways = r.route.ways ?? (usesKinds(waySpeeds) ? await findWays(whole.points) : null);
          foundAnalyses.set(r.route, ways ? { ...whole, ways } : whole);
        }
        return { ...r, analysis: foundAnalyses.get(r.route), label: list.length > 1 ? `Route ${r.no}` : r.name };
      }));
      setFound({ list: read, a: picks[0], b: picks[1] ?? null, c: picks[2] ?? null });
    } else setFound(null);
    setComparing(true);
  };
  // Opens Compare from Start with the plans ticked there, each with its own settings
  const comparePlans = async () => {
    setLoading(true);
    setError('');
    const items = await Promise.all(ticked.map((p) => planItem(p, {
      defaults: PLAN_DEFAULTS, bodyWeightOf, fresh: freshPoints, way: wayOf(p.planner?.result?.routes[p.planner.chosen]),
    }).catch(() => null)));
    setLoading(false);
    const bad = ticked.filter((_, i) => !items[i]);
    if (bad.length) { setError(`Could not read ${bad.map((p) => p.trailName || p.fileName).join(' and ')}.`); return; }
    setSecondError('');
    setFound({ ownSettings: true, list: items, a: 0, b: 1, c: items.length > 2 ? 2 : null });
    setComparing(true);
  };
  // ---------- Live: the results follow the route on the map ----------
  // What belongs to a route is kept while the app is open, so going back to it (undo, or another of the routes found) shows
  // its results at once, and a file that was changed and changed back is still the file with its recorded times
  const keptRoutes = useRef(new WeakMap());
  const plannedRoutes = useRef(new WeakSet()); // made in the planner, not opened from a file or the lists
  const usedStart = useRef(null); // the search whose start time was taken over already
  const onlineDelay = useRef(0); // how long to wait before water and resupply are asked for: a route may change again
  const waterAlong = useRef(null); // the line the water points in waterCache were loaded along
  const resupplyAlong = useRef(null); // the same for the resupply points
  const takeRoute = async ({ file, startAt, route, name, planner }) => {
    const turn = ++takeTurn.current;
    if (current && analysis) {
      keptRoutes.current.set(current.route, {
        fileAnalysis, fileWays, loadedFile, fileName, trailName, readOnly, foundHeights, reversed, waterCache, resupplyCache,
        startKm, dayEndsState, planner: current.planner, net: netCacheRef.current, waterAlong: waterAlong.current, resupplyAlong: resupplyAlong.current,
      });
    }
    if (startAt && planner.result.req !== usedStart.current) {
      usedStart.current = planner.result.req;
      setStartDateTime(startAt);
      setPlanMode('daylight');
    }
    const kept = keptRoutes.current.get(route);
    const show = (k) => {
      setError(''); setHover(null); setLocating(null); setReverseDraft(null);
      setLoadedFile(k.loadedFile); setFileName(k.fileName); setTrailName(k.trailName); setReadOnly(k.readOnly); setFoundHeights(k.foundHeights);
      setReversed(k.reversed); setWaterCache(k.waterCache); setResupplyCache(k.resupplyCache);
      setStartKm(k.startKm); if (k.dayEndsState) setDayEndsState(k.dayEndsState);
      netCacheRef.current = k.net; waterAlong.current = k.waterAlong; resupplyAlong.current = k.resupplyAlong;
      if (!k.waterCache) setWaterPoints({ status: 'loading', points: [] });
      if (!k.resupplyCache) setResupply({ status: 'loading', points: [] });
      setAnalysis(k.fileAnalysis);
      setFoundWays(k.fileWays ? { for: k.fileAnalysis, parts: k.fileWays } : null);
      setCurrent({ id: session.id, route, planner });
    };
    if (kept) { onlineDelay.current = 0; show(kept); return; }
    try {
      let { analysis: result } = await readTrailFile(file, file.name);
      const heights = result && !hasHeights(result) && isOnline() ? await findHeights(result) : null;
      if (turn !== takeTurn.current) return;
      if (!result) { setError('The results of this route could not be worked out.'); return; }
      if (heights) result = putHeights(result, heights);
      if (readOnly) openFilters({}, false);
      plannedRoutes.current.add(route);
      const sameHike = current?.id === session.id;
      // Without a connection the data of the route it was made from goes on; with one, points loaded along a route close to it do
      const nearby = sameHike && waterCache && (!isOnline() || waterCovers(waterAlong.current, result.points));
      const closeShops = sameHike && resupplyCache && (!isOnline() || waterCovers(resupplyAlong.current, result.points));
      onlineDelay.current = 2500;
      show({
        fileAnalysis: result, fileWays: route.ways ?? null, loadedFile: file, fileName: file.name, trailName: name, readOnly: false, foundHeights: heights, reversed: false,
        waterCache: nearby ? waterCache : null, resupplyCache: closeShops ? resupplyCache : null,
        startKm: 0, dayEndsState: null, net: sameHike ? netCacheRef.current : { weather: {}, countries: {} }, waterAlong: nearby ? waterAlong.current : waterLine(result.points), resupplyAlong: closeShops ? resupplyAlong.current : waterLine(result.points),
      });
    } catch {
      if (turn === takeTurn.current) setError('The results of this route could not be worked out.');
    }
  };

  // Every setting a saved plan keeps (#43)
  const planSettings = {
    trailName, startDateTime, planMode, maxDayHours, maxDayKm, movingSpeed, waySpeeds, breakPerKm, breakPer100m,
    packWeight, packBreakRate, bodyWeightText, lphOverride,
    groupSize: 1, // water is always for one person; still written, so that plans count as unchanged and other versions can read them
    hideSprings, morningStart, stopBeforeSunset, overnightLitres, ascentMl, wpHiddenTypes, wpHiddenConfidence, wpHiddenQuality, wpMaxM, reversed, rsHiddenGroups, rsHiddenConfidence,
    startKm, paramSet: activeSet, calibration,
    ...(packSlowdown && { packSlowdown }),
  };
  const applySettings = (st = {}, ends = [], result = null) => {
    const set = (v, fn) => { if (v !== undefined) fn(v); };
    set(st.trailName, setTrailName); set(st.startDateTime, setStartDateTime); set(st.planMode && (['km', 'hours', 'daylight'].includes(st.planMode) ? st.planMode : 'hours'), setPlanMode);
    set(st.maxDayHours, setMaxDayHours); set(st.maxDayKm, setMaxDayKm); set(st.movingSpeed, setMovingSpeed);
    setWaySpeeds(st.waySpeeds ?? SAME_SPEED); // a plan from before they counted keeps its times
    set(st.breakPerKm, setBreakPerKm); set(st.breakPer100m, setBreakPer100m); set(st.packWeight, setPackWeight);
    set(st.packBreakRate, setPackBreakRate); set(st.bodyWeightText, setBodyWeightText); setGivenSlowdown(st.packSlowdown ?? null); set(st.lphOverride, setLphOverride);
    set(st.morningStart, setMorningStart);
    set(st.stopBeforeSunset, setStopBeforeSunset); set(st.overnightLitres, setOvernightLitres); set(st.ascentMl, setAscentMl);
    set(st.paramSet, setActiveSet); setCalibration(st.calibration ?? null);
    setStartKm(Number(st.startKm) > 0 ? Number(st.startKm) : 0);
    setLocating(null);
    if (result && ends?.length) {
      const mode = ['km', 'hours', 'daylight'].includes(st.planMode) ? st.planMode : 'hours';
      const limit = mode === 'km' ? st.maxDayKm : mode === 'hours' ? st.maxDayHours : '';
      let a = st.reversed ? reverseAnalysis(result) : result;
      if (Number(st.startKm) > 0) a = trimAnalysis(a, Number(st.startKm)) ?? a;
      setDayEndsState({ for: `${mode}${limit}|${st.reversed ? 'R' : ''}|${a.points.length}|${a.stats.totalDistance}`, ends });
    }
  };
  const openSavedPlan = (plan) => loadFile(new File([plan.file], plan.fileName), plan);
  // The plan from a shared link is opened once it is decoded (#58)
  useEffect(() => {
    if (!sharedFile) return undefined;
    const timer = setTimeout(() => { setSharedFile(null); loadFile(sharedFile, null, true); }, 0);
    return () => clearTimeout(timer);
  }, [sharedFile]); // eslint-disable-line react-hooks/exhaustive-deps
  // Deleting a plan also deletes its map tiles, except those another saved plan uses (#101)
  const planPoints = async (plan) => {
    try {
      return (await readTrailFile(new Blob([plan.file]), plan.fileName)).analysis?.points ?? [];
    } catch {
      return [];
    }
  };
  // Closes the open plan, with its route on the map
  const closePlan = () => {
    setLoadedFile(null);
    setAnalysis(null);
    setCurrent(null);
    takeTurn.current += 1;
    if (session.id !== current?.id) return;
    forgetDraft(session.id);
    setSession({ ...NEW_HIKE, key: `new ${Date.now()}` });
    openTile('plans');
  };
  const BIN_FAILED = { error: 'Nothing was deleted, because the plans could not be moved to the bin. The storage of this browser may be full: empty the bin or delete recent plans first.' };
  // Returns the ids in the bin, or null when it did not work. An open plan is closed, or its next automatic save would bring it back
  const removePlans = async (gone) => {
    if (gone.some((p) => p.id === loadedId)) closePlan();
    const inBin = await deletePlans(gone.map((p) => p.id));
    await showPlansWithout(inBin ? gone : []);
    return inBin;
  };
  const removeSavedPlan = async (id) => {
    if (!await removePlans(savedPlans.filter((p) => p.id === id))) setBackupNote(BIN_FAILED);
  };
  // "Your data": deletes all recent or all saved plans. onlyHere: this device stops syncing first, so the others keep them
  const clearPlans = async (gone, onlyHere = false) => {
    if (onlyHere && await leavePairing()) return { error: 'Nothing was deleted, because the sync could not be stopped on this device.' };
    const inBin = await removePlans(gone);
    if (!inBin) return BIN_FAILED;
    const undo = async () => {
      const ok = inBin.length ? await restorePlans(inBin) : await addPlans(gone).then(() => true, () => false);
      setSavedPlans(await listPlans());
      return ok ? { text: 'The plans are back. Maps saved for offline use have to be loaded again.' } : { error: 'The plans could not be stored. The storage of this browser may be full.' };
    };
    return { text: `${gone.length} ${gone.length === 1 ? 'plan' : 'plans'} deleted.${onlyHere ? ' This device does not sync any more.' : ''}`, undo };
  };
  const restorePlan = async (binId, plan) => {
    if (plan.id === loadedId) closePlan();
    const ok = await restorePlans([binId]);
    setSavedPlans(await listPlans());
    return ok ? { text: `“${plan.trailName || plan.fileName}” is in Saved again.` } : { error: 'The plan could not be stored. The storage of this browser may be full.' };
  };
  const showPlansWithout = async (gone) => {
    const rest = await listPlans();
    setSavedPlans(rest);
    if (!gone.length) return;
    const keep = await Promise.all(rest.map(planPoints));
    for (const plan of gone) {
      await deleteTrailTiles(await planPoints(plan), keep).catch(() => 0);
      // A plan made from this one, by changing its route on the trail, still needs the paths around it
      if (offline.areas[plan.id]) await offline.drop(plan.id, keep.flatMap((pts) => areaCells(pts)));
    }
  };
  // Plans came from another device, or were deleted there
  const receive = useEffectEvent(({ removed }) => showPlansWithout(removed));
  useEffect(() => onPlansReceived((x) => receive(x)), []);
  // The open plan was changed on another device: takes that version and opens it. Changes made here as well are kept
  // as a plan of their own (see sync.js)
  const openNewer = async () => {
    const id = loadedId;
    setOpenPlan(null);
    const failed = await syncNow();
    const plans = await listPlans();
    setSavedPlans(plans);
    if (failed) { setOpenPlan(id); return; }
    const plan = plans.find((p) => p.id === id);
    if (plan) { await openSavedPlan(plan); setOpenPlan(id); return; }
    closePlan();
    setBackupNote({ text: `“${trailName}” was deleted on another device.` });
  };
  // "Make available offline"
  const offlineLayer = TILE_LAYERS[baseLayer] ? baseLayer : 'OpenStreetMap';
  const offline = useOfflinePlans({
    readPoints: planPoints,
    readItem: (plan) => planItem(plan, { defaults: PLAN_DEFAULTS, bodyWeightOf, fresh: freshPoints, way: null }),
    layer: { name: offlineLayer, ...TILE_LAYERS[offlineLayer] }, canKeepMap: swReady,
    onPlans: async () => { setSavedPlans(await listPlans()); askToProtect(); },
  });
  const dropOffline = async (plan) => {
    await offline.drop(plan.id);
    const rest = savedPlans.filter((p) => p.id !== plan.id);
    await deleteTrailTiles(await planPoints(plan), await Promise.all(rest.map(planPoints))).catch(() => 0);
  };

  // Moves a plan between Saved, which is never deleted automatically, and Recent
  const keepPlan = async (id, saved) => {
    const ok = await setPlanSaved(id, saved);
    setSavedPlans(await listPlans());
    if (ok && saved) askToProtect();
    setBackupNote(ok ? null : { error: 'This plan could not be moved. The storage of this browser may be full.' });
  };
  const data = analysis?.points ?? [];
  const s = analysis?.stats;
  const [measured, setMeasured] = useState(null); // [{ km, elevation }]: the ends of the measuring tape that lie on the trail
  const trailToMeasure = useMemo(() => (analysis ? { points: analysis.points, heights: hasHeights(analysis) } : null), [analysis]);
  const hoverPoint = hover && data[hover.index] ? data[hover.index] : null;

  const handleMapHover = useCallback((index) => {
    setHover((prev) => {
      if (index === null) return prev?.source === 'map' ? null : prev;
      return prev?.index === index && prev.source === 'map' ? prev : { index, source: 'map' };
    });
  }, []);

  const handleChartHover = (state) => {
    const index = Number(state?.activeTooltipIndex ?? NaN);
    if (!state?.isTooltipActive || !Number.isInteger(index)) return;
    if (hover?.index !== index || hover.source !== 'chart') setHover({ index, source: 'chart' });
  };

  // Zoom of the elevation profile (#103): [fromKm, toKm], or null for the whole trail; reset by a new trail.
  // Mouse: drag across the graph to zoom to that part, Ctrl + scroll (or a touchpad pinch) zooms, Shift + scroll
  // moves along. Phone: pinch with two fingers, and move them to go along.
  // The map and the profile show the same part, see KeepTogether. by: 'graph', 'map' or 'focus', what asked for it.
  const [profZoomState, setProfZoomState] = useState({ for: null, range: null });
  const zoomNow = profZoomState.for === analysis ? profZoomState : null;
  const profZoom = zoomNow?.range ?? null;
  const zoomRef = useRef(null);
  useEffect(() => { zoomRef.current = { range: profZoom, total: s?.totalDistance ?? 0, analysis }; });
  // Compared with the latest range, not the one last drawn: a plan that opens moves the map twice before the next drawing
  const setProfZoom = useCallback((range, by = 'graph') => {
    const { analysis: shown } = zoomRef.current;
    setProfZoomState((old) => (by === 'map' && old.for === shown && sameRange(old.range, range) ? old : { for: shown, range, by }));
  }, []);
  const [profileEl, setProfileEl] = useState(null);
  useProfileRelease(profileEl, analysis);
  const [dragSel, setDragSel] = useState(null);
  const suppressClickRef = useRef(false);
  const kmAtRef = useRef(null); // the km under a screen point of the profile, for a click
  useEffect(() => {
    const el = profileEl;
    if (!el) return undefined;
    // The km under a screen point. The app can be turned a quarter turn (iPhone landscape), then the graph runs down the screen.
    const at = (clientX, clientY) => {
      const r = (el.querySelector('.recharts-cartesian-grid') ?? el).getBoundingClientRect();
      const turned = !!el.closest('.force-landscape');
      const width = turned ? r.height : r.width;
      const frac = width > 0 ? (turned ? clientY - r.top : clientX - r.left) / width : 0;
      const { range, total } = zoomRef.current;
      const [a, b] = range ?? [0, total];
      const f = Math.min(1, Math.max(0, frac));
      return { frac, f, km: a + f * (b - a), rawKm: a + frac * (b - a), width };
    };
    kmAtRef.current = (x, y) => at(x, y).km;
    let raf = 0;
    let pending;
    const schedule = (range) => {
      pending = range;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; setProfZoom(pending); });
    };
    const onWheel = (e) => {
      const { range, total } = zoomRef.current;
      const scale = e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const { f, km } = at(e.clientX, e.clientY);
        const step = Math.max(-1, Math.min(1, e.deltaY * scale * 0.005));
        schedule(zoomAround(pending !== undefined && raf ? pending : range, total, km, f, Math.exp(step)));
        return;
      }
      const dx = (e.shiftKey ? e.deltaY || e.deltaX : e.deltaX) * scale;
      if (range && (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY))) {
        e.preventDefault();
        const cur = raf ? pending : range;
        schedule(panRange(cur, total, (dx / at(e.clientX, e.clientY).width) * (cur[1] - cur[0])));
      }
    };
    // Pinch: the km under each finger stays under that finger
    let pinch = null;
    const two = (e) => [at(e.touches[0].clientX, e.touches[0].clientY), at(e.touches[1].clientX, e.touches[1].clientY)];
    const onTouchStart = (e) => {
      if (e.touches.length !== 2) { pinch = null; return; }
      e.preventDefault();
      const [p1, p2] = two(e);
      pinch = Math.abs(p2.rawKm - p1.rawKm) > 1e-6 ? { km1: p1.rawKm, km2: p2.rawKm } : null;
    };
    const onTouchMove = (e) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      const [p1, p2] = two(e);
      if (Math.abs(p2.frac - p1.frac) < 0.02) return;
      const span = (pinch.km2 - pinch.km1) / (p2.frac - p1.frac);
      if (!(span > 0)) return;
      const from = pinch.km1 - p1.frac * span;
      schedule(clampRange(from, from + span, zoomRef.current.total));
    };
    const onTouchEnd = (e) => { if (e.touches.length < 2) pinch = null; };
    // Mouse drag: zoom to the part dragged across
    let drag = null;
    const onMouseDown = (e) => {
      suppressClickRef.current = false;
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, km: at(e.clientX, e.clientY).km, moved: false };
    };
    const onMouseMove = (e) => {
      if (!drag) return;
      const turned = !!el.closest('.force-landscape');
      if (Math.abs(turned ? e.clientY - drag.y : e.clientX - drag.x) > 6) drag.moved = true;
      if (drag.moved) setDragSel([drag.km, at(e.clientX, e.clientY).km]);
    };
    const onMouseUp = (e) => {
      if (!drag) return;
      const d = drag;
      drag = null;
      if (!d.moved) return;
      setDragSel(null);
      suppressClickRef.current = true;
      const km = at(e.clientX, e.clientY).km;
      if (Math.abs(km - d.km) > 0) setProfZoom(clampRange(d.km, km, zoomRef.current.total));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    el.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      cancelAnimationFrame(raf);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      el.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [profileEl, setProfZoom]);
  const profYDomain = useMemo(() => (profZoom ? elevationDomain(analysis?.points ?? [], profZoom[0], profZoom[1]) : null), [analysis, profZoom]);
  // Day bands and climb areas are cut to the zoomed part, so their labels stay in view
  const inZoom = (x1, x2) => (profZoom ? [Math.max(x1, profZoom[0]), Math.min(x2, profZoom[1])] : [x1, x2]);
  const coarsePointer = typeof window !== 'undefined' && !!window.matchMedia?.('(pointer: coarse)').matches;

  // Everything that depends on speed, breaks or start time is derived, so it updates on any trail.
  const pace = useMemo(() => ({ movingSpeed, packWeight, bodyWeight, packSlowdown, packBreakRate, breakPerKm, breakPer100m, startDateTime, waySpeeds }),
    [movingSpeed, packWeight, bodyWeight, packSlowdown, packBreakRate, breakPerKm, breakPer100m, startDateTime, waySpeeds]);
  const timing = useMemo(() => (timed ? planTiming(timed, pace) : null), [timed, pace]);
  const recorded = recordedMinutes(s);

  // Day ends the user typed (#20, km; null = automatic) and the selected day. Both are kept with the file
  // and the plan mode they belong to, so a new file or a new plan mode or limit starts again.
  // Longest hiking day (#66): from "Next days start at" to sunset minus "Stop hiking before sunset", on the day
  // after the planned start at the trail's start, in 15-minute steps. Max hours cannot be longer.
  const dayWindow = useMemo(() => {
    const p = analysis?.points?.[0];
    const start = timing?.start;
    if (!p || !start) return null;
    const day = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 1, 12);
    const { sunrise, sunset } = sunTimes(day, p.lat, p.lon);
    if (!sunset || !sunrise) return null;
    const [h, m] = morningStart === 'sunrise' ? [0, 0] : morningStart.split(':').map(Number);
    const from = morningStart === 'sunrise' ? sunrise : new Date(day.getFullYear(), day.getMonth(), day.getDate(), h || 0, m || 0);
    const until = new Date(sunset.getTime() - stopBeforeSunset * 60000);
    const hours = Math.floor(((until - from) / 3600000) * 4) / 4;
    return { hours: Math.max(0, Math.min(MAX_DAY_HOURS_MAX, hours)), from, until, sunset };
  }, [analysis, timing, morningStart, stopBeforeSunset]);
  // Max hours and max km per day are set freely (#72); they only shorten the day. A longer value than
  // daylight allows ends the day at "Stop hiking before sunset" in the calculation. The fields show the
  // daylight window and about how far the planned pace gets in it.
  const hoursCap = dayWindow?.hours ?? MAX_DAY_HOURS_MAX;
  const dayHours = maxDayHours;
  const dayKm = maxDayKm;
  const kmInDay = s && timing?.hours > 0 ? Math.floor((s.totalDistance / timing.hours) * hoursCap * 2) / 2 : null;
  const planLimit = planMode === 'hours' ? maxDayHours : planMode === 'km' ? maxDayKm : '';
  const splitKey = analysis ? `${planMode}${planLimit}|${reversed ? 'R' : ''}|${analysis.points.length}|${s?.totalDistance}` : null;
  const dayEnds = dayEndsState.for === splitKey ? dayEndsState.ends : NO_DAY_ENDS;
  const selectedDay = selectedDayState.for === splitKey ? selectedDayState.day : null;
  const setSelectedDay = (day) => setSelectedDayState({ for: splitKey, day });
  const dayRules = useMemo(() => ({ planMode, maxDayHours, maxDayKm, stopBeforeSunset, morningStart }), [planMode, maxDayHours, maxDayKm, stopBeforeSunset, morningStart]);
  const dayPlan = useMemo(() => (timing ? planDays(analysis, timing, dayRules, dayEnds) : NO_PLAN), [analysis, timing, dayRules, dayEnds]);
  const weatherDays = dayPlan.legs;
  // Number of days in use, from the plan
  const effectiveDays = Math.max(1, weatherDays.length);
  const selectedLeg = effectiveDays > 1 && selectedDay ? weatherDays.find((d) => d.day === selectedDay) : null;

  // Key climbs and descents (#21); clicking one highlights it on the profile and map
  // of each hiking day. They change only when the trail or a day's end does, not with every new plan.
  const dayBounds = weatherDays.map((d) => `${d.day}:${d.fromIndex}-${d.toIndex}`).join(' ');
  const keySections = useMemo(() => {
    if (!analysis) return { climbs: [], descents: [] };
    const days = dayBounds.split(' ').filter(Boolean).map((x) => x.split(/[:-]/).map(Number)).map(([day, fromIndex, toIndex]) => ({ day, fromIndex, toIndex }));
    return findKeySections(analysis.points, analysis.slopes, days.filter((d) => d.toIndex < analysis.points.length));
  }, [analysis, dayBounds]);
  const [selectedSectionState, setSelectedSectionState] = useState({ for: null, id: null });
  // Water point picked in the table on Elevation & Map (#46); cleared when another trail loads
  const [selectedWaterState, setSelectedWaterState] = useState({ for: null, id: null });
  const selectedSectionId = selectedSectionState.for === keySections ? selectedSectionState.id : null;
  // Selecting a key climb or descent also selects its hiking day and clears a picked water point (#51)
  const selectSection = (id) => {
    const next = selectedSectionId === id ? null : id;
    setSelectedSectionState({ for: keySections, id: next });
    setSelectedWaterState({ for: analysis, id: null });
    const sec = [...keySections.climbs, ...keySections.descents].find((x) => x.id === next);
    if (sec && weatherDays.length > 1) setSelectedDay(sec.day);
  };
  const selectedSection = [...keySections.climbs, ...keySections.descents].find((x) => x.id === selectedSectionId) ?? null;
  // From the Key Climbs and Descents list: select it, then bring the map (zoomed to it) into view (#49)
  const openSectionOnMap = (id) => {
    selectSection(id);
  };
  const arrows = useMemo(() => directionArrows(analysis?.points ?? []), [analysis]);
  // The selected key section is highlighted on the profile and map; days have their own bands (#30)
  const highlight = selectedSection ? { ...selectedSection, label: selectedSection.id, color: SECTION_COLOR[selectedSection.kind] } : null;
  const multiDay = effectiveDays > 1 && weatherDays.length > 1;
  // The chosen day stands out on the map: its part of the route gets a white line with a dark edge, all else fades.
  // Not while the route is edited, where every part matters the same.
  const shownLeg = editRoute ? null : selectedLeg;
  const legLine = useMemo(() => {
    if (!shownLeg || !analysis) return null;
    const pts = analysis.points.slice(shownLeg.fromIndex, shownLeg.toIndex + 1);
    return pts.length < 2 ? null : { positions: pts.map((p) => [p.lat, p.lon]), lines: buildTrailLines(pts, analysis.slopes.slice(shownLeg.fromIndex, shownLeg.toIndex)) };
  }, [shownLeg, analysis]);
  const faded = (km) => (legLine && (km < shownLeg.fromKm || km > shownLeg.toKm) ? FADED : 1);
  const isLoop = isLoopTrail(data);
  // A click on the elevation profile (#51): a water point within 250 m of it, else the key climb or
  // descent under it, else the hiking day under it. Selected everywhere on the screen.
  // What the elevation profile and the map show (#70): climbs, descents, water and resupply points can be hidden
  // in the map's legend; remembered on this device. The two kinds of points are also layers in the map's layer menu.
  const [profileHidden, setProfileHidden] = useState(() => {
    try { return JSON.parse(localStorage.getItem('profileHidden') || '[]'); } catch { return []; }
  });
  const toggleProfile = (key, show) => setProfileHidden((cur) => {
    const next = show ? cur.filter((k) => k !== key) : [...new Set([...cur, key])];
    try { localStorage.setItem('profileHidden', JSON.stringify(next)); } catch { /* no storage */ }
    return next;
  });
  const isHidden = (key) => (OVERLAY_OF[key] ? hiddenOverlays.includes(OVERLAY_OF[key]) : profileHidden.includes(key));
  const showOverlay = (name, show) => {
    if (Object.values(EXTRA).includes(name)) changeFilter('shownExtras', [...shownExtras.filter((x) => x !== name), ...(show ? [name] : [])]);
    else changeFilter('hiddenOverlays', show ? hiddenOverlays.filter((x) => x !== name) : [...new Set([...hiddenOverlays, name])]);
  };
  // Hiding also lets go of a selected climb, descent or point, so its highlight goes too (#83)
  const showOnProfile = (key, show) => {
    if (OVERLAY_OF[key]) {
      showOverlay(OVERLAY_OF[key], show);
      if (!show) setSelectedWaterState({ for: analysis, id: null });
      return;
    }
    toggleProfile(key, show);
    if (!show && selectedSection?.kind === key) setSelectedSectionState({ for: keySections, id: null });
  };
  const handleChartClick = (_, event) => {
    if (event?.detail > 1) return; // the second click of a double-click, see resetZoom
    if (suppressClickRef.current) { suppressClickRef.current = false; return; }
    // From the click itself: after a quick tap the chart does not know its point yet
    const km = event && kmAtRef.current ? kmAtRef.current(event.clientX, event.clientY) : null;
    if (!Number.isFinite(km)) return;
    if (playing) { jumpToKm(player, playing, km); return; }
    const near = [...profWater, ...profResupply]
      .map((wp) => ({ wp, d: Math.abs(wp.atKm - km) }))
      .filter((x) => x.d <= 0.25)
      .sort((a, b) => a.d - b.d)[0];
    if (near) { pickWater(near.wp.id); return; }
    const sec = profSections.find((x) => km >= x.fromKm && km <= x.toKm);
    if (sec) { selectSection(sec.id); return; }
    // Where two days meet, the chosen one counts
    const under = weatherDays.length > 1 ? weatherDays.filter((d) => km >= d.fromKm && km <= d.toKm) : [];
    const day = under.find((d) => d.day === selectedLeg?.day) ?? under[0];
    if (day) showDay(day.day);
  };
  // Picking a day selects it on the profile, the map and the day chips, and zooms the map and the profile to it (#51).
  // On the graph and the map a click on the chosen day keeps it. The screen stays where it is (#89)
  const showDay = (day) => {
    setSelectedDay(day);
    setSelectedSectionState({ for: keySections, id: null });
    setSelectedWaterState({ for: analysis, id: null });
  };
  // Only the day's own button lets go of it, which shows the whole trail; from a climb, first its whole day
  const toggleDay = (day) => showDay(selectedDay === day && !selectedSection ? null : day);
  const showWhole = () => {
    setSelectedDay(null);
    setSelectedSectionState({ for: keySections, id: null });
    setSelectedWaterState({ for: analysis, id: null });
    setProfZoom(null);
  };
  // Double-click on the graph: back to the chosen day, or to the whole trail when no day is chosen
  const resetZoom = () => {
    if (!selectedLeg) { showWhole(); return; }
    showDay(selectedLeg.day);
    setProfZoom([selectedLeg.fromKm, selectedLeg.toKm]);
  };
  // What the map zooms to: the selected climb or descent, else the selected day (#51)
  const mapFocus = selectedSection
    ? { key: `s-${selectedSection.id}`, fromIndex: selectedSection.fromIndex, toIndex: selectedSection.toIndex, around: 0.3 }
    : selectedLeg ? { key: `d-${selectedLeg.day}-${selectedLeg.fromIndex}-${selectedLeg.toIndex}`, fromIndex: selectedLeg.fromIndex, toIndex: selectedLeg.toIndex, around: 0 } : null;
  const daylight = useMemo(() => planDaylight(weatherDays, stopBeforeSunset), [weatherDays, stopBeforeSunset]);
  const finishAt = planFinish(daylight, timing);
  const [dayWeather, setDayWeather] = useState({ status: 'idle', days: [] });
  const weatherRetry = useRetryKey(dayWeather.status === 'error' || (!dayWeather.renewing && dayWeather.days.some((d) => d.error || d.old)), fileAnalysis);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (weatherDays.length === 0) { setDayWeather({ status: 'idle', days: [] }); return; }
      // The saved weather shows until the latest is there
      const saved = savedPlanWeather(weatherDays, netCacheRef);
      setDayWeather((w) => (saved ? { status: 'ok', days: saved, renewing: true } : { ...w, status: 'loading' }));
      loadPlanWeather(weatherDays, netCacheRef, weatherSince, controller.signal)
        .then((list) => setDayWeather({ status: 'ok', days: list }))
        .catch((e) => { if (e.name !== 'AbortError') setDayWeather({ status: 'error', days: [] }); });
    }, 800);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [weatherDays, weatherSince, weatherRetry]);
  // An app that stays open: old weather is renewed when it comes back into view
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === 'visible' && isOnline() && dayWeather.days.some((d) => !d.error && weatherIsOld(d.weather, d.start, d.hours))) setWeatherSince(Date.now() - 1);
    };
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, [dayWeather]);
  const weatherAt = dayWeather.days.map((d) => d.weather?.at ?? 0).join();

  const { knownTemps, dayLphFromTemp, lphFromTemp, litresPerHour, dayWater, water } = planWater(analysis, timing, weatherDays, dayWeather, { lphOverride, overnightLitres, ascentMl });
  const tempText = !knownTemps.length ? null
    : Math.max(...knownTemps) - Math.min(...knownTemps) < 0.1 ? `${knownTemps[0].toFixed(1)} °C`
      : `${Math.min(...knownTemps).toFixed(1)} to ${Math.max(...knownTemps).toFixed(1)} °C`;
  const ratesDiffer = lphOverride === null && new Set(dayLphFromTemp).size > 1;

  // Map geometry is computed once per file
  const map = useMemo(() => {
    const pts = analysis?.points;
    if (!pts || pts.length < 2) return null;
    const lats = pts.map((p) => p.lat);
    const lons = pts.map((p) => p.lon);
    return {
      lines: buildTrailLines(pts, analysis.slopes),
      gradientStops: buildSlopeGradientStops(pts, analysis.slopes),
      bounds: [[Math.min(...lats), Math.min(...lons)], [Math.max(...lats), Math.max(...lons)]],
    };
  }, [analysis]);

  // Springs follow the "Hide springs" setting (#29); the other types their tick boxes (#25)
  const isTypeShown = (type) => (type === SPRING ? !hideSprings : !wpHiddenTypes.includes(type));
  const waterShown = (points) => points.filter((wp) => wp.offTrailM <= wpMaxM && isTypeShown(wp.type) && !wpHiddenConfidence.includes(waterKind(wp)) && !wpHiddenQuality.includes(waterKind(wp)));
  const shownWaterPoints = waterShown(waterPoints.points);
  const countOfType = (label) => waterPoints.points.filter((wp) => wp.type === label).length;
  // Only the types near this trail are listed
  const waterTypeLabels = WATER_TYPES.filter((t) => countOfType(t) > 0);
  // Points come with a confidence, except in lists saved with older plans, which say whether the water is drinkable
  const gradedWater = waterPoints.points.length === 0 || waterPoints.points.some((wp) => wp.confidence);
  const gradedResupply = resupply.points.some((r) => r.confidence);
  // Resupply points shown (#57): same shape as water points (type = kind), with their group colour
  const resupplyShown = (points) => points.filter((r) => !rsHiddenGroups.includes(r.group) && !(r.confidence && rsHiddenConfidence.includes(r.confidence)) && nearEnough(r));
  const shownResupply = resupplyShown(resupply.points).map((r) => ({ ...r, id: `r:${r.id}`, type: r.kind, color: RESUPPLY_COLOR[r.group] }));
  // The lines of the legend for water and resupply points, each with its checkbox: the legend and the Water panel share them
  const switchIn = (filter, hidden, key) => ({ shown: !hidden.includes(key), show: (on) => changeFilter(filter, on ? hidden.filter((x) => x !== key) : [...new Set([...hidden, key])]) });
  const confidenceKind = ([key, label]) => ({ key, label, shape: 'h-3 w-3 rounded-full', color: CONFIDENCE_COLOR[key], ...switchIn('wpHiddenConfidence', wpHiddenConfidence, key) });
  const drinkableKind = ([key, label, short]) => ({ key, label, short, shape: 'h-3 w-3 rounded-full', color: WATER_POINT_COLOR[key], ...switchIn('wpHiddenQuality', wpHiddenQuality, key) });
  const waterKinds = gradedWater ? [...CONFIDENCE.map(confidenceKind), drinkableKind(['false', 'Not drinking water'])]
    : [['true', 'Drinking water', 'Yes'], ['null', 'Drinkable: unknown', 'Unknown'], ['false', 'Not drinking water', 'No']].map(drinkableKind);
  const resupplyKinds = RESUPPLY_GROUPS.map(([key, color]) => ({ key, label: key, shape: 'mx-0.5 h-2.5 w-2.5 rotate-45', color, ...switchIn('rsHiddenGroups', rsHiddenGroups, key) }));
  const profWater = isHidden('water') ? [] : shownWaterPoints;
  const profResupply = isHidden('resupply') ? [] : shownResupply;
  const profSections = [...keySections.climbs, ...keySections.descents].filter((x) => !isHidden(x.kind));
  // Their part of the zoomed graph, and the names that fit in it (about 28 px each); a selected one always has its name
  const profParts = profSections.map((x) => [x, inZoom(x.fromKm, x.toKm)]).filter(([, [a, b]]) => b > a);
  const profKm = profZoom ? profZoom[1] - profZoom[0] : s?.totalDistance ?? 0;
  const profNamed = namedSections(profParts.map(([x, [from, to]]) => ({ id: x.id, heightM: x.id === selectedSectionId ? Infinity : x.heightM, from, to })), profKm * (wide ? 0.03 : 0.08));
  // The point picked in a table, on the map or the graph: a water point or a resupply point
  const selectedWater = selectedWaterState.for === analysis
    ? [...shownWaterPoints, ...shownResupply].find((wp) => wp.id === selectedWaterState.id) ?? null : null;
  // A water point picked in the table, on the map or on the profile is shown in all three (#46, #51)
  const pickWater = (id) => {
    setSelectedWaterState({ for: analysis, id: selectedWater?.id === id ? null : id });
  };
  // Resupply points on each hiking day (#57)
  const resupplyOnDay = (d, i) => shownResupply.filter((wp) => wp.atKm >= d.fromKm && (i === weatherDays.length - 1 ? wp.atKm <= d.toKm + 1e-9 : wp.atKm < d.toKm));
  // Water points on each hiking day (#46): by the km where they meet the trail
  const waterPointsOnDay = (d, i) => shownWaterPoints.filter((wp) => wp.atKm >= d.fromKm && (i === weatherDays.length - 1 ? wp.atKm <= d.toKm + 1e-9 : wp.atKm < d.toKm));


  // The lists that failed are loaded once the connection is back, or after a while when the servers were busy
  const failedList = (list) => list.status === 'error' || Boolean(list.refreshFailed);
  const waterRetry = useRetryKey(failedList(waterPoints), fileAnalysis);
  const resupplyRetry = useRetryKey(failedList(resupply), fileAnalysis);
  const countriesRetry = useRetryKey(countries.status === 'error', fileAnalysis);

  // The kinds of way along the trail (footpath, dirt road, paved) are looked up once and saved with the plan. A route of
  // the planner brings its own
  const waysFailed = foundWays?.for === fileAnalysis && Boolean(foundWays) && !foundWays.parts;
  const waysRetry = useRetryKey(waysFailed, fileAnalysis);
  const wantsWays = Boolean(fileAnalysis) && !fileWays && usesKinds(waySpeeds);
  useEffect(() => {
    if (!wantsWays) return undefined;
    let gone = false;
    const timer = setTimeout(() => {
      findWays(fileAnalysis.points).then((parts) => { if (!gone) setFoundWays({ for: fileAnalysis, parts }); });
    }, onlineDelay.current);
    return () => { gone = true; clearTimeout(timer); };
  }, [wantsWays, fileAnalysis, waysRetry]);

  // Water points are loaded once per trail, or taken from the saved plan (#59)
  useEffect(() => {
    if (!map) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const show = (cache, extra = {}) => setWaterPoints({ status: 'ok', points: waterPointsAlongTrail(cache.points, analysis.points), cachedAt: cache.restored ? cache.fetchedAt : null, ...extra });
      if (waterCache && (waterCache.gen ?? 0) >= refreshKey) { show(waterCache); return; }
      // A list of the older, shorter search stays until the new one is there
      if (waterCache?.gen < 0) show(waterCache); else setWaterPoints({ status: 'loading', points: [] });
      fetchWaterPoints(analysis.points, controller.signal)
        .then((wps) => { waterAlong.current = waterLine(analysis.points); setWaterCache({ fetchedAt: Date.now(), version: WATER_LIST_VERSION, points: wps, gen: refreshKey }); })
        .catch(() => {
          if (controller.signal.aborted) return;
          if (waterCache) show({ ...waterCache, restored: true }, { refreshFailed: true });
          else setWaterPoints({ status: 'error', points: [] });
        });
    }, waterCache ? 0 : onlineDelay.current);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [map, analysis, waterPointsTry, waterRetry, waterCache, refreshKey]);

  // Resupply points (#57): loaded once per trail along the trail line, or taken from the saved plan
  useEffect(() => {
    if (!fileAnalysis) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const show = (cache, extra = {}) => setResupply({ status: 'ok', points: waterPointsAlongTrail(cache.points, analysis.points, PLACE_MAX_M).filter(nearEnough), cachedAt: cache.restored ? cache.fetchedAt : null, ...extra });
      if (resupplyCache && (resupplyCache.gen ?? 0) >= refreshKey) { show(resupplyCache); return; }
      if (resupplyCache?.gen < 0) show(resupplyCache); else setResupply({ status: 'loading', points: [] });
      fetchResupply(fileAnalysis.points, controller.signal)
        .then((pts) => { resupplyAlong.current = waterLine(fileAnalysis.points); setResupplyCache({ fetchedAt: Date.now(), version: RESUPPLY_LIST_VERSION, points: pts, gen: refreshKey }); })
        .catch(() => {
          if (controller.signal.aborted) return;
          if (resupplyCache) show({ ...resupplyCache, restored: true }, { refreshFailed: true });
          else setResupply({ status: 'error', points: [] });
        });
    }, resupplyCache ? 0 : onlineDelay.current);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [fileAnalysis, analysis, resupplyTry, resupplyRetry, resupplyCache, refreshKey]);

  // Countries along the trail (#49), in walking order
  useEffect(() => {
    if (!analysis) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      const first = analysis.points[0];
      const last = analysis.points[analysis.points.length - 1];
      const key = netKey(first.lat, first.lon, last.lat, last.lon, analysis.points.length);
      const cached = netCacheRef.current.countries?.[key];
      if (cached?.list && (cached.gen ?? 0) >= refreshKey) { setCountries({ status: 'ok', list: cached.list }); return; }
      setCountries({ status: 'loading', list: [] });
      fetchCountries(analysis.points, controller.signal)
        .then((list) => {
          netCacheRef.current.countries = pruneCache({ ...netCacheRef.current.countries, [key]: { list, gen: refreshKey } }, 4);
          setCountries({ status: 'ok', list });
        })
        .catch((e) => { if (e.name !== 'AbortError') setCountries(cached?.list ? { status: 'ok', list: cached.list } : { status: 'error', list: [] }); });
    }, onlineDelay.current);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [analysis, refreshKey, countriesRetry]);

  // ---------- Parameter sets (#63) ----------
  const currentParams = {
    movingSpeed, breakPerKm, breakPer100m, waySpeeds, packBreakRate, morningStart, stopBeforeSunset, maxDayHours, maxDayKm,
    packWeight, bodyWeightText, overnightLitres, lphOverride, ascentMl, hideSprings,
  };
  const PARAM_SETTERS = {
    movingSpeed: setMovingSpeed, waySpeeds: setWaySpeeds, breakPerKm: setBreakPerKm, breakPer100m: setBreakPer100m, packBreakRate: setPackBreakRate,
    morningStart: setMorningStart, stopBeforeSunset: setStopBeforeSunset, maxDayHours: setMaxDayHours, maxDayKm: setMaxDayKm,
    packWeight: setPackWeight, bodyWeightText: setBodyWeightText, overnightLitres: setOvernightLitres,
    lphOverride: setLphOverride, ascentMl: setAscentMl, hideSprings: (v) => changeFilter('hideSprings', v),
  };
  // Only what the app still knows: older sets also hold a number of people
  const setValues = (name) => Object.fromEntries(Object.entries({ ...FACTORY_PARAMS, ...paramSets[name] }).filter(([k]) => k in FACTORY_PARAMS));
  const paramsChanged = JSON.stringify(currentParams) !== JSON.stringify(setValues(activeSet));
  const applyParamSet = (name) => {
    const values = setValues(name);
    Object.entries(PARAM_SETTERS).forEach(([k, fn]) => fn(values[k]));
    setActiveSet(name);
  };
  const writeSets = (next) => { setParamSets(next); storeParamSets(next); };
  const saveToSet = (name) => { writeSets({ ...paramSets, [name]: currentParams }); setActiveSet(name); };
  const deleteSet = (name) => {
    if (name === DEFAULT_SET) return;
    const next = { ...paramSets };
    delete next[name];
    writeSets(next);
    if (activeSet === name) setActiveSet(DEFAULT_SET);
  };
  const restoreDefaultSet = () => {
    writeSets({ ...paramSets, [DEFAULT_SET]: { ...FACTORY_PARAMS } });
    Object.entries(PARAM_SETTERS).forEach(([k, fn]) => fn(FACTORY_PARAMS[k]));
    setActiveSet(DEFAULT_SET);
  };
  // "Your data": deletes all own sets; the values in use stay as they are
  const deleteSets = () => {
    const [sets, active] = [paramSets, activeSet];
    writeSets({ [DEFAULT_SET]: { ...FACTORY_PARAMS } });
    setActiveSet(DEFAULT_SET);
    const undo = () => { writeSets(sets); setActiveSet(active); return { text: 'The parameter sets are back.' }; };
    return { text: 'The parameter sets are deleted.', undo };
  };
  const [setDraft, setSetDraft] = useState(null); // name being typed for a new set, or null

  // ---------- Start from the current location (#63) ----------
  const locateStart = () => {
    if (!navigator.geolocation) { setLocating({ error: 'This device cannot tell its location.' }); return; }
    setLocating('busy');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const near = nearestOnTrail(directed.points, pos.coords.latitude, pos.coords.longitude);
        const acc = pos.coords.accuracy;
        // Same rules as On trail (#100): a rough position, or one far from the trail, does not move the start
        const usable = acc <= ROUGH_ACC_M && near.offM <= FAR_OFF_M;
        setStartKm(usable && near.index > 0 && near.index < directed.points.length - 1 ? near.km : 0);
        setLocating({ offM: near.offM, km: near.km, acc, usable });
      },
      (err) => setLocating({ error: err.code === 1 ? 'Location permission was refused.' : 'The location could not be found.' }),
      { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 },
    );
  };
  const startFromBeginning = () => { setStartKm(0); setLocating(null); };
  // A distance in metres as "350 m" or "1.2 km"
  const distText = (m) => (m < 1000 ? `${Math.round(m)} m` : `${(m / 1000).toFixed(1)} km`);

  // ---------- Load the online data again, after "Update" of a plan available offline (#63) ----------
  // If that fails, the saved data stays
  const refreshData = () => {
    setRefreshKey((k) => k + 1);
    setWeatherSince(Date.now());
  };

  // Closing the Hike Plan Parameters sheet applies a changed hiking direction (#49)
  const closeParams = () => {
    if (reverseDraft !== null && reverseDraft !== reversed) {
      setReversed(reverseDraft); setStartKm(0); setLocating(null);
      openSession(reverseDraft ? reverseAnalysis(fileAnalysis) : fileAnalysis, trailName, null);
    }
    setReverseDraft(null);
    setShowParams(false);
  };
  // Escape closes the Hike Plan Parameters sheet
  const closeParamsRef = useRef(closeParams);
  useEffect(() => { closeParamsRef.current = closeParams; });
  useEffect(() => {
    if (!showParams) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') closeParamsRef.current(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showParams]);

  const canCalculate = Boolean(analysis && parseDateTimeLocal(startDateTime));
  const routeReadyFor = (route) => Boolean(analysis) && current?.id === session.id && route === current.route;
  // ready: the results are those of the route on the map. While a changed route is read, the old ones stay, a little paler
  const ready = Boolean(shownRoute) && routeReadyFor(shownRoute) && Boolean(s && timing);
  const has = ready || Boolean(shownRoute && s && timing);
  const canCompare = canGoOn && Boolean(parseDateTimeLocal(startDateTime));
  // The hardest day rates the trip
  const rating = useMemo(() => (analysis ? rateTrip(analysis, weatherDays) : null), [analysis, weatherDays]);
  const effortNote = rating && (rating.split ? `Hardest is day ${rating.hardestDay}: ${effortText(rating.hardest)}` : effortText(rating.hardest));

  // ---------- Start: load a file, plan a new hike, or open a recent plan ----------
  // Saves the plan whenever a route or a setting changes (#43), one and a half seconds after the last change
  const openPlan = (file, settings, ends) => ({
    id: planId(file.name, file.size), fileName: file.name, trailName: settings.trailName, savedAt: Date.now(),
    distanceKm: analysis.stats.totalDistance, days: effectiveDays, settings, dayEnds: ends, file, water: waterCache, resupply: resupplyCache,
    net: { ...netCacheRef.current, savedAt: Date.now() }, planner: current?.planner ?? null, heights: foundHeights, ways: fileWays,
    readOnly,
  });
  // "Save for later" in the Route step (#107): a route goes on the list without opening it, and stays there
  // until the person deletes it. Returns whether it worked
  const saveRoute = async ({ file, startAt, route, name, planner }) => {
    let plan;
    if (loadedFile && analysis && routeReadyFor(route)) plan = openPlan(loadedFile, { ...planSettings, trailName: name }, dayEnds);
    else {
      try {
        const { analysis: read } = await readTrailFile(file, file.name);
        const start = startAt ?? startDateTime;
        const mode = startAt ? 'daylight' : planMode;
        const days = planDays(read, planTiming({ ...read, ways: route.ways }, { ...pace, startDateTime: start }), { ...dayRules, planMode: mode }).legs.length;
        plan = {
          id: planId(file.name, file.size), fileName: file.name, trailName: name, savedAt: Date.now(), distanceKm: read.stats.totalDistance, days: Math.max(1, days),
          settings: { ...planSettings, trailName: name, startDateTime: start, planMode: mode, reversed: false, startKm: 0 },
          dayEnds: [], file, water: null, resupply: null, net: null, planner, heights: null, ways: route.ways ?? null, readOnly: false,
        };
      } catch { return false; }
    }
    const ok = await savePlan({ ...plan, saved: true });
    if (ok) { setSavedPlans(await listPlans()); askToProtect(); }
    return ok;
  };
  const planKey = ready && canCalculate && loadedFile ? JSON.stringify([planSettings, dayEnds]) : null;
  const autoSaved = useRef(null); // { id, search }: the plan of a planned route put in Recent last
  useEffect(() => {
    if (!planKey) return undefined;
    const file = loadedFile;
    const [settings, ends] = JSON.parse(planKey);
    const timer = setTimeout(async () => {
      const id = planId(file.name, file.size);
      const old = autoSaved.current;
      const known = savedPlans.some((p) => p.id === id);
      const ok = await savePlan(openPlan(file, settings, ends));
      if (!ok) return;
      let list = await listPlans();
      // Every change of a planned route makes a new file: only the last one of a search stays in Recent
      const search = current.planner?.result?.req ?? session.id;
      if (old && old.id !== id && old.search === search && !offline.areas[old.id] && list.some((p) => p.id === old.id && !p.saved)) {
        await deletePlans([old.id]);
        list = await listPlans();
      }
      if (plannedRoutes.current.has(current.route) && !known) autoSaved.current = { id, search };
      else if (old?.id !== id) autoSaved.current = null;
      setSavedPlans(list);
      askToProtect();
    }, 1500);
    return () => clearTimeout(timer);
  }, [planKey, analysis, effectiveDays, loadedFile, waterCache, resupplyCache, dayWeather.status, weatherAt, countries.status, readOnly, current, foundHeights, fileWays]); // eslint-disable-line react-hooks/exhaustive-deps -- openPlan reads only these

  const [testPlans, setTestPlans] = useState([]); // plans that exist only in the test version of this layout
  useEffect(() => { listPlans().then(testPlansMissing).then(setTestPlans); }, []);
  const addTestPlans = async () => {
    setBackupNote(null);
    try {
      const { added } = await addPlans(testPlans);
      answerTestPlans();
      setTestPlans([]);
      setSavedPlans(await listPlans());
      setBackupNote({ text: `${added} ${added === 1 ? 'plan' : 'plans'} added from the test version.` });
    } catch {
      setBackupNote({ error: 'The plans could not be stored. The storage of this browser may be full.' });
    }
  };
  const plansPanel = (
    <div>
      <div className="grid grid-cols-2 gap-2">
        <button type="button" onClick={() => { if (session.id !== 'new') setSession(NEW_HIKE); openTile('route'); }} data-help="plan-new"
          className="flex flex-col items-center rounded-2xl border-2 border-slate-300 bg-white px-2 py-3 text-center hover:border-emerald-400 hover:bg-emerald-50/40">
          <svg viewBox="0 0 24 24" className="h-7 w-7 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="6" cy="19" r="2.5" /><circle cx="18" cy="5" r="2.5" /><path d="M8.5 19H16a3.5 3.5 0 0 0 0-7H8a3.5 3.5 0 0 1 0-7h7.5" />
          </svg>
          <span className="mt-1 font-medium">Plan a new hike</span>
          <span className="text-xs text-slate-500">Loop, A to B, or out and back</span>
        </button>
        <label data-help="plan-file" className={`flex cursor-pointer flex-col items-center rounded-2xl border-2 border-dashed px-2 py-3 text-center focus-within:ring-2 focus-within:ring-emerald-500 ${dragOver ? 'border-emerald-500 bg-emerald-50' : 'border-slate-300 bg-white hover:border-emerald-400 hover:bg-emerald-50/40'}`}>
          <svg viewBox="0 0 24 24" className="h-7 w-7 text-emerald-600" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 16V4M7 9l5-5 5 5M4 16v4h16v-4" /></svg>
          <span className="mt-1 font-medium">Open a file</span>
          <span className="text-xs text-slate-500">GPX or FIT. Recorded ones show Planned vs Actual</span>
          <input type="file" className="sr-only" accept=".gpx,.fit,.json" onChange={handleFileUpload} />
        </label>
      </div>
      {testPlans.length > 0 && (
        <div className="mt-3 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          <p>{testPlans.length === 1 ? 'One plan exists' : `${testPlans.length} plans exist`} only in the test version of this app: {testPlans.slice(0, 3).map((p) => p.trailName || p.fileName).join(', ')}{testPlans.length > 3 ? ' and more' : ''}.</p>
          <div className="mt-1 flex gap-4">
            <button type="button" className="font-semibold underline disabled:opacity-50" disabled={loading} onClick={addTestPlans}>Add {testPlans.length === 1 ? 'it' : 'them'} here</button>
            <button type="button" className="underline" onClick={() => { answerTestPlans(); setTestPlans([]); }}>No, thank you</button>
          </div>
        </div>
      )}
      <PlanLists plans={savedPlans} busy={loading} note={showData ? null : backupNote}
        onOpen={openSavedPlan} onKeep={keepPlan} onDelete={removeSavedPlan} offline={offline} online={online} onDropOffline={dropOffline}
        ticked={ticked.map((p) => p.id)} onTick={toggleTick} onClearTicks={() => setTicks([])}
        paired={Boolean(sync.code)} onSync={SYNC_ADDRESS ? () => openData(true) : null} onRestore={restoreBackup} />
    </div>
  );

  // A plan from someone else becomes a plan of one's own, in the Saved list; theirs stays as it is
  const makeOwnCopy = async () => {
    const plan = { ...openPlan(loadedFile, planSettings, dayEnds), readOnly: false, saved: true };
    if (!await savePlan(plan)) { setError('The copy could not be stored. The storage of this browser may be full.'); return; }
    setReadOnly(false);
    setSavedPlans(await listPlans());
    askToProtect();
  };
  const ownCopyButton = readOnly && analysis && loadedFile && (
    <button type="button" className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-sm font-medium hover:bg-emerald-700" onClick={makeOwnCopy}>Make my own copy</button>
  );

  // ---------- Details: main planning parameters ----------
  const planModes = [
    ['km', 'By max km per day', 'Each day ends at this distance, or earlier before sunset.'],
    ['hours', 'By max hiking hours per day', 'Each day ends at this hiking time (breaks included), or earlier before sunset.'],
    ['daylight', 'Hike from morning to evening', 'Day 1 starts at the planned start, the next days at "Next days start at". Every day ends before sunset.'],
  ];
  // Max hours and max km per day, held to the longest day daylight allows (#66)
  const clockText = (d) => d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const hoursCapText = dayWindow
    ? `Daylight allows about ${hm(Math.round(hoursCap * 60))} a day: ${morningStart === 'sunrise' ? 'sunrise' : 'start'} ${clockText(dayWindow.from)} to ${clockText(dayWindow.until)} (sunset ${clockText(dayWindow.sunset)} − ${stopBeforeSunset} min). With more hours, each day ends at that time.`
    : '';
  const kmCapText = dayWindow && kmInDay !== null
    ? `At your planned pace about ${kmInDay} km fit in that ${hm(Math.round(hoursCap * 60))} on average. With more km, each day ends at the stop before sunset.`
    : '';
  const maxHoursInput = ({ hint = '', ...props }) => (
    <NumberField id="maxHours" label="Max hiking hours per day" min={MAX_DAY_HOURS_MIN} max={MAX_DAY_HOURS_MAX} step={0.25}
      hint={[hint, hoursCapText].filter(Boolean).join(' ')}
      value={maxDayHours} onChange={(v) => setMaxDayHours(clampNumber(v, MAX_DAY_HOURS_MIN, MAX_DAY_HOURS_MAX))} {...props} />
  );
  const maxKmInput = ({ hint = '', ...props }) => (
    <NumberField id="maxKm" label="Max km per day" min={MAX_DAY_KM_MIN} max={MAX_DAY_KM_MAX} step={0.5}
      hint={[hint, kmCapText].filter(Boolean).join(' ')}
      value={maxDayKm} onChange={(v) => setMaxDayKm(clampNumber(v, MAX_DAY_KM_MIN, MAX_DAY_KM_MAX))} {...props} />
  );
  // ---------- Calibrate pace (#56) ----------
  const addCalFiles = async (files) => {
    setCalBusy(true);
    const added = [];
    const skipped = [];
    for (const file of files) {
      try {
        const { analysis: a } = await readTrailFile(file, file.name);
        const h = hikeFromAnalysis(a, file.name.replace(/\.[^/.]+$/, ''));
        if (h) added.push(h); else skipped.push(file.name);
      } catch {
        skipped.push(file.name);
      }
    }
    const known = new Set(calHikes.map((h) => h.id));
    writeHikes([...calHikes, ...added.filter((h) => !known.has(h.id))]
      .sort((x, y) => String(y.date).localeCompare(String(x.date))));
    setCalMsg(skipped.length ? `Not used (no times, or under 15 minutes moving): ${skipped.join(', ')}.` : '');
    setCalBusy(false);
  };
  const calResult = calibrate(calHikes, { bodyKg: bodyWeight, packBreakRate, breakPerKm, breakPer100m });
  const applyCalibration = () => {
    if (!calResult) return;
    setMovingSpeed(calResult.movingSpeed);
    setBreakPerKm(calResult.breakPerKm);
    setBreakPer100m(calResult.breakPer100m);
    setCalibration({
      at: new Date().toISOString(), hikes: usableHikes(calHikes).length,
      movingSpeed: calResult.movingSpeed, breakPerKm: calResult.breakPerKm, breakPer100m: calResult.breakPer100m,
    });
    setShowCal(false);
  };
  const calDialog = showCal && (
    <div className="fixed inset-0 z-[3100] bg-black/40 flex items-end sm:items-center justify-center" onClick={() => setShowCal(false)}>
      <div role="dialog" aria-modal="true" aria-labelledby="calTitle"
        className="bg-white w-full sm:max-w-3xl max-h-[92%] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b">
          <h2 id="calTitle" className="text-lg font-semibold">Calibrate from my hikes</h2>
          <button type="button" className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-3xl leading-none text-slate-700" aria-label="Close" onClick={() => setShowCal(false)}>×</button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-4 space-y-4 text-sm">
          <p className="text-slate-600">
            Add hikes you recorded (Garmin FIT, or GPX with times). Your moving speed and break minutes are worked out from them.
            Set the pack you carried on each hike: the pack's effect is taken out, so the planner can put it back for the pack you plan with.
          </p>
          <label className={BTN_SECONDARY + ' !py-2 inline-flex items-center gap-2 cursor-pointer'}>
            <input type="file" className="hidden" accept=".gpx,.fit" multiple disabled={calBusy}
              onChange={(e) => { const f = [...e.target.files]; e.target.value = ''; if (f.length) addCalFiles(f); }} />
            {calBusy ? 'Reading…' : 'Add recorded hikes'}
          </label>
          {calMsg && <p className="text-amber-800">{calMsg}</p>}
          {calHikes.length === 0 && oldHikeCount() > 0 && (
            <p className="text-amber-800">Breaks are now measured differently (standing still, not slow walking). Please add your hikes again.</p>
          )}
          {calHikes.some((h) => h.use && !Number.isFinite(h.packKg)) && (
            <p className="text-amber-800">Enter the pack weight of each hike (0 if you carried none). A hike counts once its pack weight is filled in.</p>
          )}
          {calHikes.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full whitespace-nowrap [&_td]:px-2 [&_th]:px-2 [&_td]:py-1">
                <thead>
                  <tr className="text-left text-slate-500 text-xs">
                    <th className="font-medium">Use</th><th className="font-medium">Hike</th><th className="font-medium text-right">km</th>
                    <th className="font-medium text-right">Ascent</th><th className="font-medium text-right">Moving</th>
                    <th className="font-medium text-right">Breaks</th><th className="font-medium text-right">Total</th>
                    <th className="font-medium">Pack (kg)</th><th className="font-medium text-right">Planned with result</th><th />
                  </tr>
                </thead>
                <tbody>
                  {calHikes.map((h) => {
                    const f = hikeFigures(h, bodyWeight, packBreakRate);
                    const chk = calResult?.check.find((c) => c.id === h.id);
                    const diff = chk ? Math.round((chk.plannedH - chk.recordedH) * 60) : null;
                    return (
                      <tr key={h.id} className={`border-t ${h.use ? '' : 'text-slate-400'}`}>
                        <td><input type="checkbox" className="accent-emerald-600" checked={h.use} aria-label={`Use ${h.name}`}
                          onChange={(e) => writeHikes(calHikes.map((x) => (x.id === h.id ? { ...x, use: e.target.checked } : x)))} /></td>
                        <td className="max-w-[14rem] truncate" title={h.name}>
                          {h.date && <span className="text-slate-500 mr-1">{new Date(h.date).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</span>}
                          {h.name}
                        </td>
                        <td className="text-right">{h.km.toFixed(1)}</td>
                        <td className="text-right">{Math.round(h.ascent)} m</td>
                        <td className="text-right">{f.recordedKmh.toFixed(1)} km/h</td>
                        <td className="text-right">{hm(Math.round(f.recordedBreakMin))}</td>
                        <td className="text-right">{hm(Math.round(h.totalH * 60))}</td>
                        <td>
                          <input type="number" min={0} max={PACK_WEIGHT_MAX} step={0.5} className={`w-16 border rounded px-1 py-0.5 ${Number.isFinite(h.packKg) ? '' : 'border-amber-500 bg-amber-50'}`} value={h.packKg ?? ''} placeholder="kg" aria-label={`Pack on ${h.name}`}
                            onChange={(e) => { const n = parseFloat(e.target.value); writeHikes(calHikes.map((x) => (x.id === h.id ? { ...x, packKg: Number.isFinite(n) ? Math.min(PACK_WEIGHT_MAX, Math.max(0, n)) : null } : x))); }} />
                        </td>
                        <td className="text-right">{chk ? `${hm(Math.round(chk.plannedH * 60))} (${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${hm(Math.abs(diff))})` : '–'}</td>
                        <td><button type="button" className="text-slate-400 hover:text-red-600 px-1" aria-label={`Remove ${h.name}`} onClick={() => writeHikes(calHikes.filter((x) => x.id !== h.id))}>×</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <p className="text-xs text-slate-500 mt-1">Moving: the speed while walking, also when slow. Breaks: standing still or a paused watch. Stops over 3 hours and nights are left out. Hikes are kept in this browser.</p>
            </div>
          )}
          {calResult && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <div className="font-semibold mb-2">Your values from {usableHikes(calHikes).length} {usableHikes(calHikes).length === 1 ? 'hike' : 'hikes'}</div>
              <table className="[&_td]:pr-4 [&_td]:py-0.5">
                <tbody>
                  <tr><td>Moving speed (flat, without pack)</td><td className="font-semibold">{calResult.movingSpeed.toFixed(1)} km/h</td><td className="text-slate-500">now {movingSpeed.toFixed(1)}</td></tr>
                  <tr><td>Break minutes per km</td><td className="font-semibold">{calResult.breakPerKm}</td><td className="text-slate-500">now {breakPerKm}</td></tr>
                  <tr><td>Break minutes per 100 m ascent</td><td className="font-semibold">{calResult.breakPer100m}</td><td className="text-slate-500">now {breakPer100m}</td></tr>
                </tbody>
              </table>
              {calResult.proportional && (
                <p className="text-xs text-slate-600 mt-2">
                  {usableHikes(calHikes).length === 1 ? 'With one hike' : 'With these hikes (too alike in climbing per km)'} the break time cannot be split into per km and per climb, so both keep their current ratio. Add hikes with more and with less climbing to split them.
                </p>
              )}
            </div>
          )}
        </div>
        <div className="px-4 sm:px-6 py-3 border-t flex justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={() => setShowCal(false)}>Close</button>
          <button type="button" className={BTN_PRIMARY} disabled={!calResult || readOnly} onClick={applyCalibration}>Use these values</button>
        </div>
      </div>
    </div>
  );

  // What the plan knows of the path types
  const waysNote = (() => {
    if (!usesKinds(waySpeeds)) return null;
    if (!timed?.ways) return waysFailed ? 'The path types could not be loaded, so the average speed is used' : 'Looking up the path types…';
    const km = kmByKind(timed.ways);
    return ['Footpath', 'dirt road', 'paved', 'unknown'].map((name, k) => [name, km[k]]).filter(([, v]) => v >= 0.05).map(([name, v]) => `${name} ${v.toFixed(1)} km`).join(', ');
  })();

  // ---------- Hike Plan Parameters: the groups are in the sheet, and in the panel they matter for ----------
  const speedGroup = (
          <ParamGroup title="Speed & Time">
            <div className="@lg:col-span-2">
              <label className={LABEL} htmlFor="movingSpeed">Moving speed: <span className="text-emerald-700">{movingSpeed.toFixed(1)} km/h</span></label>
              <input
                type="range"
                id="movingSpeed"
                min={MOVING_SPEED_MIN}
                max={MOVING_SPEED_MAX}
                step="0.1"
                className="w-full accent-emerald-600"
                value={movingSpeed}
                onChange={(e) => setMovingSpeed(parseFloat(e.target.value))}
              />
              <div className="flex justify-between text-xs text-slate-500"><span>{MOVING_SPEED_MIN} km/h</span><span>On flat ground, without breaks. Slopes slow it</span><span>{MOVING_SPEED_MAX} km/h</span></div>
            </div>
            <fieldset className="@lg:col-span-2 min-w-0">
              <legend className={LABEL}>Speed by path type, in % of the moving speed</legend>
              <div className="grid grid-cols-3 gap-3">
                {['Footpath', 'Dirt road', 'Paved'].map((label, k) => (
                  <NumberField key={label} id={`waySpeed${k}`} label={label} hint={`${((movingSpeed * waySpeeds[k]) / 100).toFixed(1)} km/h`} min={WAY_SPEED_MIN} max={WAY_SPEED_MAX} step={1}
                    value={waySpeeds[k]} onChange={(v) => setWaySpeeds(waySpeeds.map((x, i) => (i === k ? clampNumber(v, WAY_SPEED_MIN, WAY_SPEED_MAX) : x)))} />
                ))}
              </div>
              <p className={HINT}>Default {WAY_SPEEDS_DEFAULT.join(', ')}, measured on 58 recorded hikes. 100 in all three switches this off.</p>
              {!usesKinds(waySpeeds) && (
                <button type="button" className="text-xs text-emerald-700 underline" onClick={() => setWaySpeeds(WAY_SPEEDS_DEFAULT)}>Use the measured speeds</button>
              )}
            </fieldset>
            <NumberField id="breakPerKm" label="Break minutes per km" hint={`Default ${BREAK_MIN_PER_KM_DEFAULT}. Shorter breaks on hikes under ${BREAK_FULL_HOURS} moving hours`} min={0} max={BREAK_INPUT_MAX} step={0.1}
              value={breakPerKm} onChange={(v) => setBreakPerKm(clampNumber(v, 0, BREAK_INPUT_MAX))} />
            <NumberField id="breakPer100m" label="Break minutes per 100 m ascent" hint={`Default ${BREAK_MIN_PER_100M_DEFAULT}. Shorter breaks on hikes under ${BREAK_FULL_HOURS} moving hours`} min={0} max={BREAK_INPUT_MAX} step={1}
              value={breakPer100m} onChange={(v) => setBreakPer100m(clampNumber(v, 0, BREAK_INPUT_MAX))} />
            <NumberField id="packBreakRate" label="Pack break minutes per moving hour per kg" hint={`Default ${PACK_BREAK_MIN_PER_KG_HOUR_DEFAULT}: your Garmin hikes show no extra breaks with a heavier pack`} min={0} max={PACK_BREAK_INPUT_MAX} step={0.05}
              value={packBreakRate} onChange={(v) => setPackBreakRate(clampNumber(v, 0, PACK_BREAK_INPUT_MAX))} />
            <div className="@lg:col-span-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <button type="button" className={BTN_SECONDARY + ' !py-2 !px-3 text-sm'} onClick={() => setShowCal(true)}>Calibrate from my hikes…</button>
              <span className="text-xs text-slate-500">
                {calibration
                  ? `Calibrated ${new Date(calibration.at).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })} from ${calibration.hikes} ${calibration.hikes === 1 ? 'hike' : 'hikes'}: ${calibration.movingSpeed} km/h, ${calibration.breakPerKm} min/km, ${calibration.breakPer100m} min/100 m.${calibration.movingSpeed === movingSpeed && calibration.breakPerKm === breakPerKm && calibration.breakPer100m === breakPer100m ? '' : ' The values have been changed since.'}`
                  : 'Work out moving speed and breaks from hikes you recorded.'}
              </span>
            </div>
          </ParamGroup>
  );
  const weightGroup = (
          <ParamGroup title="Weight">
            <NumberField id="packWeight" label="Pack weight (kg)" hint={`Default ${PACK_WEIGHT_DEFAULT_KG}. Slows moving speed, most on steep climbs and descents`} min={0} max={PACK_WEIGHT_MAX} step={0.5}
              value={packWeight} onChange={(v) => setPackWeight(clampNumber(v, 0, PACK_WEIGHT_MAX))} />
            <NumberField id="bodyWeight" label="Body weight (kg)" hint={packSlowdown ? `Not shared by the sender. ${slowdownUsed ? "The times use the sender's slowdown by the pack until you enter your own weight." : `Enter your own weight. Until then ${BODY_WEIGHT_DEFAULT_KG} kg is used, because the pack or the speed was changed.`}` : `Default ${BODY_WEIGHT_DEFAULT_KG} (Garmin Index S2), ${BODY_WEIGHT_MIN} to ${BODY_WEIGHT_MAX}`} min={BODY_WEIGHT_MIN} max={BODY_WEIGHT_MAX} step={0.1}
              value={bodyWeightText} onChange={setBodyWeightText} />
          </ParamGroup>
  );
  const waterGroup = (
          <ParamGroup title="Water">
            <NumberField id="overnightLitres" label="Overnight water per night (litres)" hint="Dinner, drinking during the night and breakfast" min={0} max={10} step={0.1}
              value={overnightLitres} onChange={(v) => { const n = parseFloat(v); setOvernightLitres(Number.isFinite(n) ? Math.min(10, Math.max(0, n)) : 0); }} />
            <div>
              <NumberField id="litresPerHour" label="Water per hour (L/h)" min={0.1} max={3} step={0.05}
                value={litresPerHour} onChange={(v) => { const n = parseFloat(v); setLphOverride(Number.isFinite(n) && n > 0 ? n : null); }}
                hint={lphOverride !== null ? null : (tempText
                  ? `${ratesDiffer ? 'Average; each day uses its own temperature' : 'From the temperature'} (${tempText}): ${LPH_MIN} L/h at ${LPH_COOL_TEMP} °C up to ${LPH_MAX} L/h at ${LPH_HOT_TEMP} °C.`
                  : `Default ${LPH_FALLBACK} L/h until a temperature is available.`)} />
              {lphOverride !== null && (
                <button type="button" className="text-xs text-emerald-700 underline" onClick={() => setLphOverride(null)}>
                  Reset to {lphFromTemp.toFixed(2)} L/h from temperature
                </button>
              )}
            </div>
            <NumberField id="ascentMl" label="Extra water per 100 m ascent (ml)" hint="Descent adds none. 0 switches it off." min={0} max={ASCENT_ML_MAX} step={10}
              value={ascentMl} onChange={(v) => { const n = parseFloat(v); setAscentMl(Number.isFinite(n) ? Math.min(ASCENT_ML_MAX, Math.max(0, n)) : 0); }} />
            <label className="flex items-center gap-2 text-sm @lg:col-span-2">
              <input type="checkbox" className="accent-emerald-600" checked={hideSprings} onChange={(e) => changeFilter('hideSprings', e.target.checked)} />
              Hide springs from the water points along the trail (default on)
            </label>
          </ParamGroup>
  );
  const paramsSheet = (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={closeParams}>
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="paramsTitle"
        className="bg-white w-full sm:max-w-2xl max-h-[92%] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b">
          <h2 id="paramsTitle" className="text-lg font-semibold">Hike Plan Parameters</h2>
          <button type="button" className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-3xl leading-none text-slate-700" aria-label="Close" onClick={closeParams}>×</button>
        </div>
        {/* The fields scroll inside the sheet (#72); the fieldset inside locks them for a shared plan */}
        <div className="@container flex-1 min-h-0 overflow-y-auto overscroll-contain">
        <fieldset disabled={readOnly} className="min-w-0 px-4 sm:px-6 py-4 space-y-5">
          {readOnly && <p className="rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-sm px-3 py-2"><strong>Shared plan, read only.</strong> These are the settings the plan was made with.</p>}
          {/* Parameter sets (#63) */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3">
            <div className="flex flex-wrap items-end gap-2">
              <div className="flex-1 min-w-[10rem]">
                <label className={LABEL} htmlFor="paramSet">Parameter set</label>
                <select id="paramSet" className={INPUT} value={activeSet} onChange={(e) => applyParamSet(e.target.value)}>
                  {setNames(paramSets).map((n) => <option key={n} value={n}>{n}</option>)}
                </select>
              </div>
              <button type="button" className={BTN_SECONDARY + ' !py-2 !px-3'} disabled={!paramsChanged} onClick={() => saveToSet(activeSet)}
                title={`Save the values below into "${activeSet}"`}>Save</button>
              <button type="button" className={BTN_SECONDARY + ' !py-2 !px-3'} onClick={() => setSetDraft('')}>Save as new…</button>
              {activeSet !== DEFAULT_SET
                ? <button type="button" className={BTN_SECONDARY + ' !py-2 !px-3 text-red-700'} onClick={() => { deleteSet(activeSet); applyParamSet(DEFAULT_SET); }}>Delete</button>
                : <button type="button" className={BTN_SECONDARY + ' !py-2 !px-3'} onClick={restoreDefaultSet} title="Put the Default set back to the app's original values">Original values</button>}
            </div>
            {setDraft !== null && (
              <form className="flex gap-2 mt-2" onSubmit={(e) => {
                e.preventDefault();
                const name = setDraft.trim();
                if (name) { saveToSet(name); setSetDraft(null); }
              }}>
                <input autoFocus className={INPUT + ' flex-1'} placeholder="Name, e.g. Summer with full pack" value={setDraft} maxLength={40}
                  onChange={(e) => setSetDraft(e.target.value)} aria-label="New parameter set name" />
                <button type="submit" className={BTN_PRIMARY + ' !py-2 !px-3'} disabled={!setDraft.trim()}>Save</button>
                <button type="button" className={BTN_SECONDARY + ' !py-2 !px-3'} onClick={() => setSetDraft(null)}>Cancel</button>
              </form>
            )}
            <p className={HINT}>
              {paramsChanged ? `The values below differ from "${activeSet}": Save keeps them in this set, Save as new makes a new set.` : `The values below are the "${activeSet}" set.`}
              {setDraft !== null && paramSets[setDraft.trim()] && ` "${setDraft.trim()}" exists and will be replaced.`}
              {' '}Sets are kept in this browser. Default can be changed but not deleted.
            </p>
          </div>

          {speedGroup}

          <ParamGroup title="Plan Hiking Days">
            <div className="@lg:col-span-2 text-sm text-slate-600">
              Plan mode: <strong>{planModes.find(([id]) => id === planMode)?.[1]}</strong> (change it under Days).
            </div>
            <div className="@lg:col-span-2">
              <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                <input
                  type="checkbox"
                  className="accent-emerald-600"
                  checked={reverseDraft ?? reversed}
                  onChange={(e) => setReverseDraft(e.target.checked)}
                  disabled={!fileAnalysis}
                />
                Switch hiking direction
              </label>
              <p className={HINT}>
                Walk the trail from its end to its start{isLoop ? ' (the loop the other way round)' : ''}. Everything is recalculated when you close this screen.
                {fileAnalysis?.stats.recorded && ' Planned vs Actual is not shown for a reversed recording.'}
              </p>
            </div>
            <div>
              <label className={LABEL} htmlFor="morningStart">Next days start at</label>
              <label className="flex items-center gap-2 text-sm mb-1">
                <input
                  type="checkbox"
                  className="accent-emerald-600"
                  checked={morningStart === 'sunrise'}
                  onChange={(e) => setMorningStart(e.target.checked ? 'sunrise' : MORNING_START_DEFAULT)}
                />
                Sunrise
              </label>
              {morningStart !== 'sunrise' && (
                <select id="morningStart" className={INPUT} value={morningStart} onChange={(e) => setMorningStart(e.target.value)}>
                  {!QUARTER_TIMES.includes(morningStart) && <option value={morningStart}>{morningStart}</option>}
                  {QUARTER_TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
                </select>
              )}
              <p className={HINT}>When the next days start: default {MORNING_START_DEFAULT}, or Sunrise. Day 1 starts at the planned start.</p>
            </div>
            <div>
              <label className={LABEL} htmlFor="stopBeforeSunset">Stop hiking before sunset</label>
              <select id="stopBeforeSunset" className={INPUT} value={stopBeforeSunset} onChange={(e) => setStopBeforeSunset(Number(e.target.value))}>
                {![...Array(13).keys()].map((i) => i * 15).includes(stopBeforeSunset) && <option value={stopBeforeSunset}>{stopBeforeSunset} min</option>}
                {[...Array(13).keys()].map((i) => i * 15).map((m) => <option key={m} value={m}>{m === 0 ? 'At sunset' : `${hm(m)} before`}</option>)}
              </select>
              <p className={HINT}>Default {STOP_BEFORE_SUNSET_MIN_DEFAULT} min. The latest a day ends: every day ends at least this long before sunset.</p>
            </div>
            {maxHoursInput({ hint: `Default ${MAX_DAY_HOURS_DEFAULT}. Used when planning by max hours.` })}
            {maxKmInput({ hint: `Default ${MAX_DAY_KM_DEFAULT}. Used when planning by max km.` })}
          </ParamGroup>

          {weightGroup}

          {waterGroup}
        </fieldset>
        </div>
        <div className="px-4 sm:px-6 py-3 border-t flex justify-end">
          <button type="button" className={BTN_PRIMARY} onClick={closeParams}>Done</button>
        </div>
      </div>
    </div>
  );

  // ---------- Results ----------
  // Overview (#81): difficulty, the trip at a glance, duration, then the climb data
  const DIFFICULTY_TEXT = { Hard: 'text-red-700', Moderate: 'text-amber-700', Easy: 'text-emerald-700' };
  // Heat and sun risk per hiking day (#45): sun feel along the hike, hot climbs, and a better start time
  const timeProfile = useMemo(() => {
    if (!analysis || !timing) return null;
    return trailProfile(analysis.points, timing.hours, timing.timeAt);
  }, [analysis, timing]);
  // Sun and shade along the route at the planned time (shade.js), only worked out while it is switched on
  const lightOn = extraOn('light');
  const [light, setLight] = useState({ for: null, status: 'none' });
  const lightRetry = useRetryKey(lightOn && light.status === 'error', analysis);
  useEffect(() => {
    if (!lightOn || !timeProfile || !weatherDays.length) return undefined;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      routeLight(analysis.points, timeProfile.t, weatherDays, controller.signal)
        .then(({ parts, near }) => { if (!controller.signal.aborted) setLight({ for: analysis, status: 'ok', parts, near }); })
        .catch(() => { if (!controller.signal.aborted) setLight({ for: analysis, status: 'error' }); });
    }, 300);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [lightOn, analysis, timeProfile, weatherDays, lightRetry]);
  const lightNow = !timeProfile || !weatherDays.length ? { status: 'none' } : light.for === analysis ? light : { status: 'loading' };
  const lightParts = lightOn && lightNow.status === 'ok' ? lightNow.parts : [];
  const extraSwitches = (
    <ExtraSwitches on={extraOn} show={(key, on) => showOverlay(EXTRA[key], on)}
      light={<LightNote online={online} light={lightNow.status === 'ok' ? { ...lightNow, hours: Object.fromEntries(['sun', 'shade', 'dark'].map((k) => [k, hoursIn(lightNow.parts, k)])) } : lightNow} />} />
  );
  const heatDays = useMemo(() => planHeat({ dayWeather, t: timeProfile?.t, keySections, legs: weatherDays, daylight, stopBeforeSunset }),
    [dayWeather, timeProfile, keySections, weatherDays, daylight, stopBeforeSunset]);
  // ---------- Compare: the open trail (A) and the second one (B), planned with the same settings; or two or three routes found ----------
  const secondRules = { pace, dayRules, refreshKey, weatherSince };
  // Of the routes found, one that was removed (here or on the map) is left out, and comes back with Undo
  const isGone = (i) => Boolean(!found.ownSettings && mapRoutes && !mapRoutes.includes(found.list[i].route));
  const picks = found && picksLeft(found, found.list.length, isGone);
  const foundLeft = found ? found.list.filter((_, i) => !isGone(i)).length : 0;
  const [foundA, foundB, foundC] = ['a', 'b', 'c'].map((side) => (picks && picks[side] !== null ? found.list[picks[side]] : null));
  const firstRoute = useSecondRoute(foundA, secondRules);
  const secondRoute = useSecondRoute(foundB ?? second, secondRules);
  const thirdRoute = useSecondRoute(foundC, secondRules);
  const compareRoute = (r, way, own = null) => ({
    ...r,
    ...way,
    recorded: recordedMinutes(r.analysis.stats),
    heat: planHeat({ dayWeather: r.dayWeather, t: r.t, keySections: r.keySections, legs: r.dayPlan.legs, daylight: r.daylight, stopBeforeSunset: own ? own.dayRules.stopBeforeSunset : stopBeforeSunset }),
    ...planWater(r.analysis, r.timing, r.dayPlan.legs, r.dayWeather, own?.waterRules ?? { lphOverride, overnightLitres, ascentMl }),
    waterPoints: { status: r.waterPoints.status, points: waterShown(r.waterPoints.points), source: 'osm' },
    resupply: { status: r.resupply.status, points: resupplyShown(r.resupply.points), source: 'osm' },
  });
  const nameFound = (x) => `${x.label}${x.reversed ? ' (other direction)' : ''}`;
  const foundWay = (x) => x.way ?? wayOf(x.route);
  const nothingLeft = comparing && Boolean(found) && !picks;
  useEffect(() => { if (nothingLeft) openTile('route'); }, [nothingLeft]); // eslint-disable-line react-hooks/exhaustive-deps -- only when the last pair is gone
  const compareRoutes = comparing && !nothingLeft && (found || (analysis && timing)) ? {
    a: compareRoute(found ? firstRoute : { analysis: timed, timing, dayPlan, daylight, finishAt, dayWeather, keySections, countries, waterPoints, resupply, t: timeProfile.t },
      foundA ? foundWay(foundA) : wayOf(startKm > 0 ? null : current?.route), foundA?.rules),
    b: secondRoute && compareRoute(secondRoute, foundB ? foundWay(foundB) : second?.way, foundB?.rules),
    ...(thirdRoute && { c: compareRoute(thirdRoute, foundWay(foundC), foundC.rules) }),
  } : null;
  // Goes on with one of the routes found: it becomes the chosen one on the map
  const planFound = (i) => {
    plannerRef.current?.choose(found.list[i].route);
    openTile('route');
  };
  const keepFound = (i) => {
    plannerRef.current?.keep(found.list[i].route);
    openTile('route');
  };
  // Goes on with one of the plans ticked in Start, as it stands here
  const planTicked = ({ plan, settings, reversed: turned }) => openSavedPlan(turned ? { ...plan, settings: { ...settings, reversed: !settings.reversed }, dayEnds: [] } : plan);
  const foundOf = { a: foundA, b: foundB, c: foundC };
  const compareNames = { a: foundA ? nameFound(foundA) : trailName, b: (foundB ? nameFound(foundB) : second?.name) || '', c: foundC && nameFound(foundC) };
  const turnSecond = () => setSecond((x) => ({ ...x, reversed: !x.reversed }));
  // Which routes can be turned round on this page: the second file, and plans ticked in Start
  const canTurn = (side) => (found?.ownSettings ? foundOf[side].canReverse : side === 'b' && !foundB);
  const turn = (side) => (found?.ownSettings
    ? setFound((x) => ({ ...x, list: x.list.map((r, i) => (i === picks[side] ? { ...r, reversed: !r.reversed } : r)) }))
    : turnSecond());
  const sharedRules = useMemo(() => ({ pace, dayRules }), [pace, dayRules]);
  const compareTab = compareRoutes && (
    <CompareTab
      routes={compareRoutes}
      names={compareNames}
      tiles={SHOWN_LAYERS[baseLayer] ?? TILE_LAYERS.OpenStreetMap}
      plans={savedPlans.filter((p) => !loadedFile || p.id !== planId(loadedFile.name, loadedFile.size))}
      busy={secondBusy}
      error={secondError}
      reversed={Boolean(second?.reversed)}
      onFile={(file) => loadSecond(file)}
      onPlan={(p) => loadSecond(new File([p.file], p.fileName), p)}
      rulesOf={(side) => foundOf[side]?.rules ?? sharedRules}
      waterMaxM={wpMaxM}
      canReverse={canTurn}
      pdf={comparePdf && { made: comparePdf, settingsDiffer: Boolean(found?.ownSettings) && settingRows([foundA, foundB, foundC].filter(Boolean)).some((r) => r.differ), layer: PDF_LAYERS[baseLayer] ?? PDF_NO_SATELLITE, onClose: () => setComparePdf(null) }}
      onReverse={turn}
      onOpenMix={async (file, side) => {
        // Planned with the settings of that plan when each has its own
        const own = found?.ownSettings ? { ...foundOf[side].settings, trailName: undefined, reversed: false, startKm: 0 } : null;
        await loadFile(file, own && { settings: own });
      }}
      settings={found?.ownSettings && <PlanSettings sides={['a', 'b', 'c'].filter((side) => foundOf[side]).map((side) => ({ side, name: compareNames[side], item: foundOf[side] }))} />}
      onRemove={() => { setSecond(null); setSecondError(''); }}
      onOpenSecond={async () => {
        await (second.plan ? openSavedPlan({ ...second.plan, shownAtOnce: true }) : loadFile(second.file));
      }}
      foot={found && (
        <FoundChoice names={compareNames} plans={['a', 'b', 'c'].filter((side) => foundOf[side]).map((side) => [side, () => (found.ownSettings ? planTicked(foundOf[side]) : planFound(picks[side]))])}
          keeps={found.ownSettings || foundLeft < 2 ? [] : ['a', 'b', 'c'].filter((side) => foundOf[side]).map((side) => [side, () => keepFound(picks[side])])}
          onOpenB={foundB ? null : () => (second.plan ? openSavedPlan(second.plan) : loadFile(second.file))} />
      )}
    />
  );
  const stepCompare = compareTab && (
    <section>
      <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
        <div>
          <h2 className="text-2xl font-semibold">Compare {found?.ownSettings ? `${found.list.length} plans` : `${foundLeft > 2 ? 'two or three' : 'two'} routes`}</h2>
          <p className="text-sm text-slate-600">{found?.ownSettings ? 'Each plan keeps its own date, pack and speed.' : compareRoutes.b ? `${compareRoutes.c ? 'All' : 'Both'} get the same start time, speed, breaks and pack.` : 'Optional: see which of two routes suits you better.'}</p>
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {compareRoutes.b && <button type="button" data-help="compare-pdf" className={`${BTN_SECONDARY} !px-3 !py-1.5 text-sm`} onClick={() => setComparePdf(new Date())}>Share as PDF</button>}
          <button type="button" data-help="compare-back" className="text-sm text-slate-600 underline" onClick={() => openTile(found?.ownSettings ? 'plans' : found ? 'route' : tile)}>← Back to the map</button>
        </div>
      </div>
      {found && !found.ownSettings && (
        <FoundPicker list={found.list} isGone={isGone} a={picks.a} b={picks.b} c={picks.c}
          onRemove={foundLeft > 1 ? (i) => plannerRef.current?.remove(found.list[i].route) : null} other={second?.name ?? ''} reversed={Boolean(second?.reversed)}
          onPick={(pick) => { if (pick.b === null) { setSecond(null); setSecondError(''); } setFound((x) => ({ ...x, ...picks, ...pick })); }}
          onReverse={turnSecond} />
      )}
      {compareTab}
    </section>
  );
  const applyHeatStart = (h) => {
    if (h.day === 1) setStartDateTime(toDateTimeLocalValue(h.suggestion.start));
    else setMorningStart(clock24(h.suggestion.start));
  };

  // Days without a shop or water near the route, whatever the filters of the lists hide
  const dayLacks = (list, keep) => (list.status === 'ok' ? weatherDays.filter((d, i) => !list.points.some((p) => keep(p) && p.atKm >= d.fromKm && (i === weatherDays.length - 1 ? p.atKm <= d.toKm + 1e-9 : p.atKm < d.toKm))).map((d) => d.day) : []);
  const supplyTexts = supplyWarnings({ noFood: dayLacks(resupply, () => true), noWater: dayLacks(waterPoints, (p) => p.drinkable !== false), days: weatherDays.length });
  const supplyNote = supplyTexts.length > 0 && (
    <div role="status" className="grid gap-1 rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">{supplyTexts.map((text) => <p key={text}>{text}</p>)}</div>
  );

  const daysTab = weatherDays.length > 0 && s && (
    <DaySplit
      legs={weatherDays}
      water={dayWater}
      totalKm={s.totalDistance}
      selected={selectedDay}
      onSelect={toggleDay}
      onEndKm={readOnly ? null : (i, km) => {
        const next = Array.from({ length: Math.max(dayEnds.length, i + 1) }, (_, k) => dayEnds[k] ?? null);
        next[i] = km;
        // Later fixed ends that this day already passes make no sense any more
        if (km !== null) for (let k = i + 1; k < next.length; k++) if (next[k] !== null && next[k] <= km) next[k] = null;
        setDayEndsState({ for: splitKey, ends: next });
      }}
      onReset={readOnly || !dayEnds.some((x) => Number.isFinite(x)) ? null : () => setDayEndsState({ for: splitKey, ends: [] })}
      fixedEnds={dayEnds}
      daylight={daylight}
      difficulty={rating.days}
      heat={heatDays.map((h) => ({ day: h.day, level: h.heat.level, peak: h.heat.peak }))}
      resupply={resupply.status === 'ok' ? weatherDays.map((d, i) => resupplyOnDay(d, i)) : []}
      waterPoints={waterPoints.status === 'ok' ? weatherDays.map((d, i) => waterPointsOnDay(d, i)) : []}
      weatherDays={dayWeather.status === 'ok' ? dayWeather.days : []}
      sections={[...keySections.climbs, ...keySections.descents]}
      onOpenSection={(id) => {
        setSelectedSectionState({ for: keySections, id });
      }}
    />
  );

  // ---------- On-trail mode (#55) ----------
  useEffect(() => { trackPointsRef.current = analysis?.points ?? []; }, [analysis]);
  const stopOnTrail = () => {
    if (watchIdRef.current !== null) navigator.geolocation.clearWatch(watchIdRef.current);
    watchIdRef.current = null;
    setGps(null);
  };
  const startOnTrail = () => {
    setSectionOpen('On trail', true); // shown open, also for someone whose sections start collapsed (#103)
    if (!navigator.geolocation) { setGps({ status: 'error', error: 'This device cannot tell its location.' }); return; }
    setGps({ status: 'waiting' });
    let first = true;
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const pts = trackPointsRef.current;
        if (!pts.length) return;
        const { latitude: lat, longitude: lon, accuracy: acc } = pos.coords;
        setGps((prev) => ({
          status: 'ok', lat, lon, acc, time: pos.timestamp || Date.now(),
          ...trackOnTrail(pts, lat, lon, prev?.km ?? null),
        }));
        if (first) { first = false; setFollowTick((k) => k + 1); }
      },
      (err) => setGps((prev) => (prev?.status === 'ok' ? prev : {
        status: 'error',
        error: err.code === 1 ? 'Location permission was refused. Allow it for this site in the browser settings.' : 'Your position could not be found yet. Try again in the open.',
      })),
      { enableHighAccuracy: true, maximumAge: 10000, timeout: 60000 },
    );
  };
  const showMeOnMap = () => {
    setFollowTick((k) => k + 1);
  };
  const saveMapTiles = async () => {
    const layer = TILE_LAYERS[offlineLayer];
    const tiles = tilesAlongTrail(data, 12, layer.maxZoom, 1500);
    tileAbortRef.current?.abort();
    const controller = new AbortController();
    tileAbortRef.current = controller;
    setTileDl({ status: 'busy', done: 0, total: tiles.length, failed: 0, layer: offlineLayer });
    const r = await downloadTiles(tiles, layer.url, (done, total, failed) => setTileDl((d) => ({ ...d, done, total, failed })), controller.signal);
    setTileDl((d) => ({ ...d, status: r.stopped ? 'stopped' : 'done', offline: r.offline }));
  };
  const stopTiles = () => tileAbortRef.current?.abort();
  const onTrailInfo = gps?.status === 'ok' && comparable(gps) && timeProfile && weatherDays.length
    ? compareWithPlan({ legs: weatherDays, t: timeProfile.t, index: gps.index, km: gps.km, now: gps.time, water: shownWaterPoints })
    : null;
  // Water points on a day: their number, with the km of the first four
  const dayWaterPoints = (d, i) => {
    if (waterPoints.status !== 'ok') return waterPoints.status === 'loading' ? '…' : '–';
    const pts = waterPointsOnDay(d, i);
    if (pts.length === 0) return <span className="text-red-700">0</span>;
    return (
      <span title={pts.map((wp) => `km ${wp.atKm.toFixed(1)} ${wp.type}`).join(', ')}>{pts.length}<span className="text-xs text-slate-500"> (km {pts.slice(0, 4).map((wp) => wp.atKm.toFixed(1)).join(', ')}{pts.length > 4 ? ', …' : ''})</span></span>
    );
  };
  const dayTemp = (w) => (w.temp === null ? '–' : `${w.temp.toFixed(1)} °C`);
  const daysWater = dayWater.reduce((t, w) => t + w.perPerson, 0);
  // grid-cols-1 keeps the cards as wide as the screen; without it they grow with their widest table
  const waterTab = s && water && (
    <div className="grid grid-cols-1 gap-4">
      <Card title="Water Needed">
        <dl className="grid grid-cols-2 @lg:grid-cols-4 gap-3">
          <Stat label="Water per person" value={`${waterL(water.perPerson)}`} note={`${effectiveDays} ${effectiveDays === 1 ? 'day' : 'days'}, ${water.nights} ${water.nights === 1 ? 'night' : 'nights'}`} />
          <Stat label="Water per hour" value={`${litresPerHour.toFixed(2)} L/h`} note={lphOverride !== null ? 'Set below' : tempText ? `${ratesDiffer ? 'Average, at' : 'At'} ${tempText} while hiking` : 'Default until a temperature is loaded'} />
        </dl>
        <div className="overflow-x-auto mt-4">
          <table className="w-full text-sm [&_td]:px-2 [&_th]:px-2 [&_td]:py-1">
            <thead>
              <tr className="text-left text-slate-500">
                <th className="font-medium">What</th>
                <th className="font-medium text-right">Water</th>
              </tr>
            </thead>
            <tbody>
              {[
                ['Hiking', `${formatDuration(timing.minutes)} at ${litresPerHour.toFixed(2)} L/h${ratesDiffer ? ' on average' : ''}`, water.hiking],
                ['Ascent', `${Math.round(s.totalAscent)} m at ${ascentMl} ml per 100 m`, water.ascent],
                ['Overnight', `${water.nights} ${water.nights === 1 ? 'night' : 'nights'} at ${overnightLitres} L`, water.overnight],
              ].map(([what, how, v]) => (
                <tr key={what} className="border-t">
                  <td className="whitespace-normal">{what} <span className="text-xs text-slate-500">{how}</span></td>
                  <td className="text-right whitespace-nowrap">{waterL(v)}</td>
                </tr>
              ))}
              <tr className="border-t font-semibold">
                <td>Total</td>
                <td className="text-right whitespace-nowrap">{waterL(water.perPerson)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </Card>

      {/* Water per day (#32) */}
      {dayWater.length > 0 && (
        <Card title="Water per Day">
          {/* Wide screens: one table */}
          <div className="hidden @3xl:block overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap [&_td]:px-2 [&_th]:px-2 [&_td]:py-1">
              <thead>
                <tr className="text-left text-slate-500">
                  <th className="font-medium">Day</th>
                  <th className="font-medium">Date</th>
                  <th className="font-medium text-right">Water pts</th>
                  <th className="font-medium text-right">Temperature</th>
                  <th className="font-medium text-right">Water per hour</th>
                  <th className="font-medium text-right">Water</th>
                </tr>
              </thead>
              <tbody>
                {weatherDays.map((d, i) => dayWater[i] && (
                  <tr key={d.day} className="border-t">
                    <td>{d.start.toLocaleDateString(undefined, { weekday: 'long' })} <span className="text-slate-500">(day {d.day})</span></td>
                    <td>{d.start.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
                    <td className="text-right">{dayWaterPoints(d, i)}</td>
                    <td className="text-right">{dayTemp(dayWater[i])}</td>
                    <td className="text-right">{dayWater[i].lph.toFixed(2)} L/h</td>
                    <td className="text-right">{waterL(dayWater[i].perPerson)}</td>
                  </tr>
                ))}
                <tr className="border-t font-semibold">
                  <td colSpan={2}>Total</td>
                  <td className="text-right">{waterPoints.status === 'ok' ? shownWaterPoints.length : '–'}</td>
                  <td colSpan={2} />
                  <td className="text-right">{waterL(daysWater)}</td>
                </tr>
              </tbody>
            </table>
          </div>
          {/* Phones: a block per day, so nothing is wider than the screen */}
          <div className="@3xl:hidden text-sm">
            {weatherDays.map((d, i) => dayWater[i] && (
              <div key={d.day} className="border-t py-1.5 first:border-t-0 first:pt-0">
                <p className="font-medium">Day {d.day} <span className="font-normal text-slate-500">{d.start.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short', year: 'numeric' })}</span></p>
                <p className="flex flex-wrap gap-x-3 text-slate-700">
                  <strong className="text-slate-900">{waterL(dayWater[i].perPerson)}</strong>
                  <span>{dayWaterPoints(d, i)} water points</span>
                  <span>{dayWater[i].lph.toFixed(2)} L/h at {dayTemp(dayWater[i])}</span>
                </p>
              </div>
            ))}
            <p className="border-t pt-3 font-semibold">
              Total: {waterL(daysWater)}{waterPoints.status === 'ok' && ` · ${shownWaterPoints.length} water ${shownWaterPoints.length === 1 ? 'point' : 'points'}`}
            </p>
          </div>
          <Note>Each day: hiking + ascent that day + the night after it (not after the last day). Temperature: the average of that day&apos;s hiking hours, which sets its water per hour. Water points: those shown under Water Points Along the Trail (same filters), by the km where they meet the trail.</Note>
        </Card>
      )}
    </div>
  );

  const heatCard = dayWeather.status === 'ok' && heatDays.length > 0 && (
    <Card title="Heat & Sun" className="mb-4">
      {heatDays.every((h) => !h.heat.level) ? (
        <p className="text-sm text-slate-600">No heat risk: in the sun it feels under 24 °C on every hiking day.</p>
      ) : (
        <ul className="divide-y">
          {heatDays.map((h) => {
            const hotClimbs = h.heat.climbs.filter((c) => c.level);
            return (
              <li key={h.day} className="py-2 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{heatDays.length > 1 ? `Day ${h.day}, ` : ''}{h.start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span>
                  {h.heat.level ? <HeatBadge level={h.heat.level} /> : <span className="text-xs text-emerald-700">No heat risk</span>}
                  {h.heat.peak !== null && <span className="text-slate-600">up to {Math.round(h.heat.peak)} °C in the sun at {clock(h.heat.peakAt)}</span>}
                </div>
                {hotClimbs.length > 0 && (
                  <p className="mt-1 text-slate-700">
                    Hot climbs: {hotClimbs.map((c) => `${c.id} at ${clock(c.at)} (${Math.round(c.feel)} °C)`).join(', ')}
                  </p>
                )}
                {h.suggestion && (
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-amber-900">
                    <span>
                      Start at <strong>{clock(h.suggestion.start)}</strong> instead of {clock(h.start)}: about {h.suggestion.less} % less heat
                      {h.suggestion.start < daylight[weatherDays.findIndex((w) => w.day === h.day)]?.sunrise ? ' (in the twilight before sunrise)' : ''}.
                    </span>
                    {!readOnly && (
                      <button type="button" className="text-emerald-700 underline" onClick={() => applyHeatStart(h)}>
                        {h.day === 1 ? 'Use this start' : 'Use for the next days'}
                      </button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <Note>
        An estimate: the feels-like temperature plus up to 5 °C in full sun, as most trails give little shade. Climbs count as 2 °C hotter.
        Warm from 24 °C, hot from 28 °C, very hot from 32 °C. A suggested start stays between 30 minutes before sunrise and the latest start that still ends the day before sunset.
        {weatherDays.length > 1 && ' For day 2 on, "Use for the next days" sets "Next days start at" for all following days.'}
      </Note>
    </Card>
  );

  // GPX of the plan with waypoints (#44), for Garmin, Komoot, OsmAnd and other map apps
  const planGpx = () => {
    return buildPlanGpx({
      name: `${trailName}${reversed ? ' (reversed)' : ''}`,
      points: data,
      days: weatherDays.map((d, i) => ({ ...d, finish: daylight[i]?.finish ?? null })),
      sections: [...keySections.climbs, ...keySections.descents].sort((a, b) => a.fromKm - b.fromKm),
      water: waterPoints.status === 'ok' ? shownWaterPoints : [],
      fmt: { dateTime: formatDateTime },
    });
  };
  const gpxFileName = (fileName) => `${safeFileName(fileName).replace(/\.gpx$/i, '')}.gpx`;
  const exportGpx = (fileName) => downloadText(planGpx(), gpxFileName(fileName));
  // Straight to another app, where the device can hand over such a file
  const canSendGpx = () => { try { return Boolean(navigator.canShare?.({ files: [new File(['x'], 'x.gpx', { type: 'application/gpx+xml' })] })); } catch { return false; } };
  const sendGpx = (fileName) => navigator.share({ files: [new File([planGpx()], gpxFileName(fileName), { type: 'application/gpx+xml' })], title: trailName })
    .catch((e) => { if (e.name !== 'AbortError') exportGpx(fileName); });
  // File name dialog for the exports (#63): null or { kind: 'gpx', name }
  const defaultExportName = `${safeFileName(trailName)} - plan${reversed ? ' (reversed)' : ''}`;
  const exportDialog = exportName && (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={() => setExportName(null)}>
      <form role="dialog" aria-modal="true" aria-labelledby="exportTitle" className="bg-white w-full sm:max-w-md rounded-t-2xl sm:rounded-2xl shadow-xl p-4 sm:p-6"
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => { e.preventDefault(); exportGpx(exportName.name || defaultExportName); setExportName(null); }}>
        <h2 id="exportTitle" className="text-lg font-semibold mb-3">Share as GPX</h2>
        <label className={LABEL} htmlFor="exportFileName">File name</label>
        <div className="flex items-center gap-1">
          <input id="exportFileName" autoFocus className={INPUT} value={exportName.name} onChange={(e) => setExportName({ ...exportName, name: e.target.value })} onFocus={(e) => e.target.select()} />
          <span className="text-slate-500">.gpx</span>
        </div>
        <p className={HINT}>The trail with one segment per day, and waypoints for day starts and ends, key climbs and descents, and water points.</p>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={() => setExportName(null)}>Cancel</button>
          {canSendGpx() && <button type="button" className={BTN_SECONDARY} onClick={() => { sendGpx(exportName.name || defaultExportName); setExportName(null); }}>Send</button>}
          <button type="submit" className={BTN_PRIMARY}>Download</button>
        </div>
      </form>
    </div>
  );
  // Share the plan (#58): a GPX file with the settings inside, or a link
  // The shared settings say which browser shared them and from which saved plan (#77)
  // The body weight stays here: the plan carries the slowdown that results from it
  const sharePlan = () => ({
    settings: { ...planSettings, bodyWeightText: '', packSlowdown: sharedSlowdown(movingSpeed, packWeight, bodyWeight, packSlowdown), sharedBy: browserId(), sharedFrom: loadedFile ? planId(loadedFile.name, loadedFile.size) : null, ...(fileWays && { ways: fileWays }) },
    dayEnds,
  });
  const shareFileText = () => buildPlanFile({ name: trailName, points: fileAnalysis.points, plan: { ...sharePlan(), water: waterCache, resupply: resupplyCache } });
  const openShare = () => setShare({ status: 'asking' });
  const makeShareLink = async () => {
    setShare({ status: 'building' });
    const base = window.location.origin + window.location.pathname;
    let link = null;
    try {
      link = { url: await makeShortLink({ address: SYNC_ADDRESS, send: sendShare, base, name: trailName, gpxText: shareFileText(), browserKey: browserKey() }), short: true };
    } catch {
      // The online storage cannot take it now: a long link, with the plan inside
      link = await buildPlanLink({ base, name: trailName, points: fileAnalysis.points, plan: sharePlan() }).catch(() => null);
    }
    // Not when the dialog was closed meanwhile
    setShare((v) => (v?.status === 'building' ? { status: 'ready', url: null, ...link, copied: false } : v));
  };
  const sendShareLink = () => navigator.share({ title: trailName, url: share.url }).catch(() => {});
  const copyShareLink = async () => {
    try {
      await navigator.clipboard.writeText(share.url);
      setShare((v) => ({ ...v, copied: true }));
    } catch {
      setShare((v) => ({ ...v, copied: 'failed' }));
    }
  };
  const shareFileName = () => `${safeFileName(trailName)} - plan.gpx`;
  const sendShareFile = async () => {
    const file = new File([shareFileText()], shareFileName(), { type: 'application/gpx+xml' });
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file], title: trailName }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    downloadText(shareFileText(), shareFileName());
  };
  // ---------- Share dialog (#58) ----------
  const shareDialog = share && (
    <div className="fixed inset-0 z-[3000] bg-black/40 flex items-end sm:items-center justify-center" onClick={() => setShare(null)}>
      <div role="dialog" aria-modal="true" aria-labelledby="shareTitle"
        className="bg-white w-full sm:max-w-lg max-h-[92%] flex flex-col rounded-t-2xl sm:rounded-2xl shadow-xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between px-4 sm:px-6 py-3 border-b">
          <h2 id="shareTitle" className="text-lg font-semibold">Share this plan</h2>
          <button type="button" className="-my-2 -mr-2 flex h-11 w-11 shrink-0 items-center justify-center text-3xl leading-none text-slate-700" aria-label="Close" onClick={() => setShare(null)}>×</button>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 space-y-5 text-sm">
          <p className="text-slate-600">The trail and every setting (start, days, pace, pack, water) open the same way on another device, except your body weight: only the slowdown by the pack is shared. Others can look at the plan, or make their own copy of it to change. Your plan stays as it is.</p>
          <div>
            <h3 className="font-semibold mb-1"><span data-help="share-link">Link</span></h3>
            {share.status === 'asking' && (
              <>
                <button type="button" className={BTN_PRIMARY + ' !py-2'} onClick={makeShareLink}>Make a link</button>
                <p className={HINT + ' mt-1'}>The plan as it is now is encrypted and stored online. Only people with the link can open it. It is deleted when nobody has opened it for a year.</p>
              </>
            )}
            {share.status === 'building' && <p className="text-slate-500">Making the link…</p>}
            {share.status === 'ready' && !share.url && <p className="text-red-700">This browser cannot make links. Send the plan file instead.</p>}
            {share.status === 'ready' && share.url && (
              <>
                <div className="flex gap-2">
                  <input readOnly value={share.url} onFocus={(e) => e.target.select()} aria-label="Plan link"
                    className="flex-1 min-w-0 border rounded px-2 py-1.5 text-xs text-slate-600 bg-slate-50" />
                  <button type="button" className={BTN_PRIMARY + ' !py-1.5 !px-3'} onClick={copyShareLink}>
                    {share.copied === true ? 'Copied' : 'Copy link'}
                  </button>
                  {typeof navigator !== 'undefined' && navigator.share && <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3'} onClick={sendShareLink}>Send</button>}
                </div>
                {share.copied === 'failed' && <p className="text-red-700 mt-1">Could not copy. Select the link and copy it.</p>}
                <p className={HINT + ' mt-1'}>
                  {share.short ? 'Later changes to your plan are not in this link. Make a new one to share them.'
                    : `The online storage could not be used, so the plan is inside the link itself: ${(share.url.length / 1000).toFixed(1)} thousand characters. Some messengers cut such links.`}
                  {share.thinnedM > 0 && ` To keep the link short, the track keeps points about ${share.thinnedM} m apart; the plan file keeps every point.`}
                </p>
              </>
            )}
          </div>
          <div>
            <h3 className="font-semibold mb-1"><span data-help="share-file">Plan file</span></h3>
            <button type="button" className={BTN_SECONDARY + ' !py-2'} onClick={sendShareFile}>
              {typeof navigator !== 'undefined' && navigator.canShare ? 'Send plan file' : 'Download plan file'}
            </button>
            <p className={HINT + ' mt-1'}>
              A GPX file with the plan inside{waterCache ? ' (and the water points)' : ''}. Open it in this app to see the whole plan; map apps show the trail.
              {fileAnalysis?.stats?.recorded && ' Recording times are not included.'}
            </p>
          </div>
        </div>
      </div>
    </div>
  );

  // On-trail panel (#55): position against the plan, and getting the app and the map ready for offline
  const fmtMin = (min) => (min >= 60 ? `${Math.floor(min / 60)} h ${min % 60} min` : `${min} min`);
  const fmtKm = (km) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);
  const shownPlan = loadedFile && savedPlans.find((p) => p.id === planId(loadedFile.name, loadedFile.size));
  const onTrailPanel = gps && (
    <Card title="On trail" className="mb-4 !border-blue-200">
      {gps.status === 'waiting' && <p className="text-sm text-slate-600">Finding your position…</p>}
      {gps.status === 'error' && <p className="text-sm text-red-700">{gps.error}</p>}
      {gps.status === 'ok' && (
        <div className="grid gap-3 @lg:grid-cols-2 @3xl:grid-cols-4 text-sm">
          <div>
            <div className="text-xs uppercase tracking-wide text-slate-500">Position</div>
            {gps.offM > 100 ? (
              <>
                <div className="font-semibold text-base text-amber-700">You are {fmtKm(gps.offM / 1000)} away from the trail</div>
                <div className="text-slate-600">Nearest trail point: {gps.km.toFixed(1)} of {s.totalDistance.toFixed(1)} km along the trail</div>
              </>
            ) : (
              <>
                <div className="font-semibold text-base">You are on the trail</div>
                <div className="text-slate-600">{gps.km.toFixed(1)} of {s.totalDistance.toFixed(1)} km along the trail</div>
              </>
            )}
            <div className="text-slate-500">Location accuracy ±{fmtKm(gps.acc / 1000)}</div>
          </div>
          {gps.acc > ROUGH_ACC_M ? (
            <p className="@lg:col-span-1 @3xl:col-span-3 text-amber-700">
              Your position is too rough (±{fmtKm(gps.acc / 1000)}) to compare with the plan. This device probably has no GPS and guesses from its internet connection. Use a phone outdoors.
            </p>
          ) : gps.offM > FAR_OFF_M && (
            <p className="@lg:col-span-1 @3xl:col-span-3 text-amber-700">
              You are more than {FAR_OFF_M / 1000} km from the trail, so there is no comparison with the plan. It starts when you are near the trail.
            </p>
          )}
          {onTrailInfo && (
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-500">Against the plan</div>
              {onTrailInfo.notStarted ? (
                <div className="font-semibold text-base">Hike starts {formatDateTime(onTrailInfo.hikeStart)}</div>
              ) : onTrailInfo.beforeDayStart ? (
                <div className="font-semibold text-base">Day {onTrailInfo.leg.day} starts {formatDateTime(onTrailInfo.leg.start)}</div>
              ) : (
                <div className={`font-semibold text-base ${onTrailInfo.aheadMin >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                  {Math.abs(onTrailInfo.aheadMin) < 5 ? 'On time' : `${fmtMin(Math.abs(onTrailInfo.aheadMin))} ${onTrailInfo.aheadMin > 0 ? 'ahead' : 'behind'}`}
                </div>
              )}
              <div className="text-slate-600">Planned here at {formatDateTime(new Date(onTrailInfo.planned))}</div>
            </div>
          )}
          {onTrailInfo && (
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-500">Day {onTrailInfo.leg.day} end</div>
              <div className="font-semibold text-base">{fmtKm(onTrailInfo.dayKmLeft)} · {fmtMin(Math.round(onTrailInfo.dayHoursLeft * 60))}</div>
              <div className="text-slate-600">At the planned pace about {formatDateTime(new Date(onTrailInfo.dayEta))}</div>
            </div>
          )}
          {onTrailInfo && (
            <div>
              <div className="text-xs uppercase tracking-wide text-slate-500">Next water</div>
              {onTrailInfo.next ? (
                <>
                  <div className="font-semibold text-base">{fmtKm(onTrailInfo.next.kmAway)} · {fmtMin(Math.round(onTrailInfo.next.hoursAway * 60))}</div>
                  <div className="text-slate-600">{onTrailInfo.next.name ? `${onTrailInfo.next.type} ${onTrailInfo.next.name}` : onTrailInfo.next.type} at km {onTrailInfo.next.atKm.toFixed(1)}</div>
                </>
              ) : <div className="text-slate-600">{waterPoints.status === 'ok' ? 'No more water points on the plan' : 'Water points not loaded'}</div>}
            </div>
          )}
        </div>
      )}
      <div className="mt-3 flex flex-wrap gap-2">
        {gps.status === 'ok' && <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3 text-sm'} onClick={showMeOnMap}>Show me on the map</button>}
        {gps.status === 'error' && <button type="button" className={BTN_SECONDARY + ' !py-1.5 !px-3 text-sm'} onClick={() => { stopOnTrail(); startOnTrail(); }}>Try again</button>}
      </div>
      <details className="mt-3 text-sm">
        <summary data-help="trail-ready" className="cursor-pointer font-medium text-slate-700">Get ready for no signal</summary>
        <ul className="mt-2 space-y-2 text-slate-700">
          <li>
            <span className="font-medium">App:</span>{' '}
            {swReady ? 'saved on this device, it opens without internet.' : 'open the app once with internet (the online site, not a local copy) to save it on this device.'}
            {installEvent && <button type="button" className="ml-2 underline" onClick={async () => { installEvent.prompt(); await installEvent.userChoice.catch(() => {}); setInstallEvent(null); }}>Install the app</button>}
            {!installEvent && <span className="block text-slate-500">To add it to the home screen: Android Chrome menu ⋮ → Install app; iPhone Safari Share → Add to Home Screen.</span>}
          </li>
          <li><span className="font-medium">Plan:</span> saved on this device with its weather and water points (Saved or Recent under Plans).</li>
          {shownPlan && (
            <li>
              <span className="font-medium">Route changes:</span> to change the route without signal, the paths must be saved too. A saved map is only a picture of them.
              <OfflineButton plan={shownPlan} offline={offline} online={online} onDrop={dropOffline} onUpdate={refreshData} className="mt-1" />
            </li>
          )}
          <li>
            <span className="font-medium">Map:</span> map areas you look at are kept.{' '}
            {tileDl?.status === 'busy' ? (
              <>Saving {tileDl.layer} map along the trail… {tileDl.done} / {tileDl.total}{' '}
                <button type="button" className="underline" onClick={stopTiles}>Stop</button></>
            ) : (
              <>
                <button type="button" className="underline disabled:opacity-40 disabled:cursor-not-allowed" onClick={saveMapTiles} disabled={!online || !swReady}>Save the {offlineLayer} map along the trail</button>
                {!online && ' (needs internet)'}
                {tileDl?.status === 'done' && ` · Saved ${tileDl.total - tileDl.failed} map tiles${tileDl.failed ? `, ${tileDl.failed} failed` : ''}.`}
                {tileDl?.status === 'stopped' && ` · Stopped at ${tileDl.done} / ${tileDl.total}${tileDl.offline ? ': the connection was lost. Save again to go on from there' : ''}.`}
              </>
            )}
            <span className="block text-slate-500">Zoom levels 12 to {TILE_LAYERS[offlineLayer].maxZoom} around the trail, at most 1500 tiles. Choose the map type on the map first.{baseLayer === SATELLITE && ' Satellite images may not be saved: they need a connection.'}</span>
          </li>
        </ul>
      </details>
    </Card>
  );

  // ---------- Play the hike: one hiker walks the plan, or the chosen day of it ----------
  const heightsKnown = has && hasHeights(analysis);
  const hiker = useMemo(() => (playOpen && timeProfile && dayPlan.legs.length ? plannedHiker({ analysis, dayPlan, t: timeProfile.t }) : null), [playOpen, analysis, dayPlan, timeProfile]);
  const playDay = selectedLeg ? weatherDays.indexOf(selectedLeg) : null;
  // The tooltips tell about what the map shows: a point or climb hidden in the legend has none. These lists are new at every drawing, hence the key
  const playPoints = hiker ? {
    sections: heightsKnown ? profSections : [],
    water: profWater.map((wp) => ({ id: wp.id, atKm: wp.atKm, type: wp.type, name: wp.name, hours: wp.hours, offTrailM: wp.offTrailM, color: waterColor(wp), note: wp.drinkable === false ? 'Not drinking water' : wp.confidence ? `Water ${wp.confidence}` : '' })),
    resupply: profResupply.map((r) => ({ id: r.id, atKm: r.atKm, type: r.type, name: r.name, hours: resupplyHours(r), offTrailM: r.offTrailM, color: r.color })),
  } : null;
  const playKey = JSON.stringify(playPoints);
  const playing = useMemo(() => (hiker ? playPlan({
    hiker, day: playDay,
    events: playEvents({ hiker, legs: dayPlan.legs, daylight, heights: heightsKnown, colors: SECTION_COLOR, clock: (ms) => clock(new Date(ms)), ...JSON.parse(playKey) }),
  }) : null), [hiker, playDay, dayPlan, daylight, heightsKnown, playKey]);
  // On a phone an open panel covers the profile, so the hiker waits until it is closed
  const playShown = Boolean(playing) && ready && !editRoute && !comparing && !(tile && !wide);
  const startPlay = () => {
    if (!wide || tile === 'route') openTile(null);
    setEditRoute(false);
    setHover(null);
    player.reset();
    setPlayFor(analysis);
  };
  const playBar = playShown && (
    <PlayBar player={player} plan={playing} sections={playPoints.sections} multiDay={multiDay} heights={heightsKnown}
      startKm={selectedSection ? Math.max(0, selectedSection.fromKm - 0.3) : null} zoom={zoomNow} onZoom={setProfZoom} onClose={() => setPlayFor(null)} />
  );

  // ---------- One screen: what the map shows of the results ----------
  // While the route is being changed, a tap on a point of the plan counts as a tap on the map: the route can pass a spring
  const tapThrough = editRoute ? '-under' : ''; // Leaflet sets this once, so the shape is made again
  // What is picked on the map is explained in its own panel, if a panel is open
  const follow = (id) => { if (tile && tile !== 'route') openTile(id); };
  const lightLine = (x, opacity, weight) => (
    <Polyline key={`${x.state}-${x.from}-${x.to}`} interactive={false} positions={data.slice(x.from, x.to + 1).map((p) => [p.lat, p.lon])}
      pathOptions={{ color: LIGHT_COLOR[x.state], weight, opacity, lineCap: 'butt' }} />
  );
  const mapOverlays = (
    <>
                    <TrailLayers on={extraOn} />
                    <LayersControl.Overlay checked={lightOn} name={EXTRA.light}>
                      {/* A wide band under the route: yellow in the sun, dark in the shade */}
                      <LayerGroup>
                        <Pane name="light" style={{ zIndex: 410, pointerEvents: 'none' }}>
                          {has && lightParts.map((x) => lightLine(x, legLine ? FADED : 0.9, 13))}
                        </Pane>
                      </LayerGroup>
                    </LayersControl.Overlay>
<LayersControl.Overlay checked={!isHidden('water')} name="Water pts">
                      <LayerGroup>
                        {has && shownWaterPoints.map((wp) => (
                          <CircleMarker
                            key={`${wp.id}${tapThrough}`}
                            interactive={!editRoute}
                            pane="waterPoints"
                            bubblingMouseEvents={false}
                            center={[wp.lat, wp.lon]}
                            radius={6}
                            pathOptions={{ color: '#fff', weight: 2, opacity: faded(wp.atKm), fillColor: waterColor(wp), fillOpacity: faded(wp.atKm) }}
                            eventHandlers={{ click: () => { pickWater(wp.id); follow('water'); } }}
                          >
                            {wp.id !== selectedWater?.id && <MapTooltip direction="top" offset={[0, -6]}><PointFacts point={wp} /></MapTooltip>}
                          </CircleMarker>
                        ))}
                      </LayerGroup>
                    </LayersControl.Overlay>
                    <LayersControl.Overlay checked={!isHidden('resupply')} name="Resupply pts">
                      <LayerGroup>
                        {has && shownResupply.map((r) => (
                          <Marker key={`${r.id}${tapThrough}`} interactive={!editRoute} position={[r.lat, r.lon]} icon={diamondIcon(r.color)} opacity={faded(r.atKm)} eventHandlers={{ click: () => { pickWater(r.id); follow('water'); } }}>
                            {r.id !== selectedWater?.id && <MapTooltip direction="top" offset={[0, -6]}><PointFacts point={r} /></MapTooltip>}
                          </Marker>
                        ))}
                      </LayerGroup>
                    </LayersControl.Overlay>
    </>
  );
  const mapLayers = (
    <>
      <LayerWatch
                    onBase={() => {}}
                    onOverlay={showOverlay}
                  />
      {ready && map && (
        <>
{/* Hiking days: a wide band under the trail in alternating colours (#30) */}
                  {multiDay && weatherDays.map((d) => (
                    <Polyline
                      key={`dayband-${d.day}${tapThrough}`}
                      interactive={!editRoute}
                      pane="dayBands"
                      bubblingMouseEvents={false}
                      positions={data.slice(d.fromIndex, d.toIndex + 1).map((p) => [p.lat, p.lon])}
                      pathOptions={{ color: dayColor(d.day), weight: 17, opacity: legLine ? 0.12 : 0.4 }}
                      // While the hike is played, a tap on the line is one on the map: choosing a day would start another run
                      eventHandlers={{ click: () => { if (playShown) { pauseOrGoOn(player, playing); return; } showDay(d.day); follow('days'); } }}
                    />
                  ))}
                  {/* Its own pane, over the faded rest of the route: also right where a trail goes there and back */}
                  <Pane name="chosenDay" style={{ zIndex: 422, pointerEvents: 'none' }}>
                    {legLine && (
                      <React.Fragment key={`${shownLeg.day}-${shownLeg.fromIndex}-${shownLeg.toIndex}-${lightParts.length}`}>
                        <Polyline interactive={false} positions={legLine.positions} pathOptions={{ color: CHOSEN_DAY, weight: 19, opacity: 1 }} />
                        <Polyline interactive={false} positions={legLine.positions} pathOptions={{ color: '#fff', weight: 13, opacity: 1 }} />
                        {lightParts.filter((x) => x.day === shownLeg.day).map((x) => lightLine(x, 1, 13))}
                        {highlight && <Polyline interactive={false} positions={data.slice(highlight.fromIndex, highlight.toIndex + 1).map((p) => [p.lat, p.lon])} pathOptions={{ color: highlight.color, weight: 13, opacity: 0.5 }} />}
                        {legLine.lines.map((line, i) => <Polyline key={i} interactive={false} positions={line.positions} pathOptions={{ color: line.color, weight: 6, opacity: 1 }} />)}
                      </React.Fragment>
                    )}
                  </Pane>
                  {highlight && (
                    <Polyline
                      pane="dayBands"
                      positions={data.slice(highlight.fromIndex, highlight.toIndex + 1).map((p) => [p.lat, p.lon])}
                      pathOptions={{ color: highlight.color, weight: 12, opacity: 0.35 }}
                    />
                  )}
                  {map.lines.map((line, i) => (
                    <Polyline key={i} pane="slope" interactive={false} positions={line.positions} pathOptions={{ color: line.color, weight: 5, opacity: legLine ? FADED : 1 }} />
                  ))}
                  {/* Where each day starts (numbered) and the finish (#30) */}
                  {multiDay && weatherDays.map((d) => data[d.fromIndex] && (
                    <Marker
                      key={`daystart-${d.day}${tapThrough}`}
                      interactive={!editRoute}
                      position={[data[d.fromIndex].lat, data[d.fromIndex].lon]}
                      icon={legLine && shownLeg.day === d.day ? badgeIcon(d.day, CHOSEN_DAY, 30) : badgeIcon(d.day, dayColor(d.day))}
                      zIndexOffset={legLine && shownLeg.day === d.day ? 1000 : 0}
                      opacity={legLine && d.day !== shownLeg.day && d.day !== shownLeg.day + 1 ? FADED : 1}
                      eventHandlers={{ click: () => { showDay(d.day); follow('days'); } }}
                    >
                      <MapTooltip direction="top" offset={[0, -10]}>
                        Day {d.day} starts at km {d.fromKm.toFixed(1)}, {d.distance.toFixed(1)} km that day{d.day === 1 && isLoop && ' (also the finish)'}
                      </MapTooltip>
                    </Marker>
                  ))}
                  {/* A loop finishes where day 1 starts: then the day 1 badge says so instead */}
                  {multiDay && !isLoop && (
                    <Marker position={[data[data.length - 1].lat, data[data.length - 1].lon]} icon={badgeIcon('🏁', '#0f172a')}>
                      <MapTooltip direction="top" offset={[0, -10]}>Finish, km {s.totalDistance.toFixed(1)}</MapTooltip>
                    </Marker>
                  )}
                  {/* Key climbs and descents, labelled where they start (#30). The legend's checkboxes hide them (#83),
                      except one opened from the Key Climbs and Descents list */}
                  {[...keySections.climbs, ...keySections.descents].filter((x) => !isHidden(x.kind) || x.id === selectedSectionId).map((x) => data[x.fromIndex] && (
                    <Marker
                      key={`section-${x.id}${tapThrough}`}
                      interactive={!editRoute}
                      position={[data[x.fromIndex].lat, data[x.fromIndex].lon]}
                      icon={badgeIcon(x.id, SECTION_COLOR[x.kind], 24)}
                      opacity={x.id === selectedSectionId || (legLine && x.day === shownLeg.day) ? 1 : faded(x.fromKm)}
                      eventHandlers={{ click: () => { selectSection(x.id); follow('climbs'); } }}
                    >
                      <MapTooltip direction="top" offset={[0, -10]}>
                        {x.kind === 'climb' ? 'Climb' : 'Descent'} {x.id}: km {x.fromKm.toFixed(1)}–{x.toKm.toFixed(1)}, {x.kind === 'climb' ? '+' : '−'}{Math.round(Math.abs(x.heightM))} m, average {Math.abs(x.avgSlope).toFixed(0)} %
                      </MapTooltip>
                    </Marker>
                  ))}
                  {/* Water point picked in the table (#46) */}
                  {selectedWater && (
                    <CircleMarker
                      key={`sel-${selectedWater.id}`}
                      center={[selectedWater.lat, selectedWater.lon]}
                      radius={11}
                      pathOptions={{ color: '#0f172a', weight: 3, fillColor: selectedWater.color ?? waterColor(selectedWater), fillOpacity: 1 }}
                      eventHandlers={{ click: () => pickWater(selectedWater.id) }}
                    >
                      <MapTooltip permanent rank={RANK.picked} direction="top" offset={[0, -10]}>
                        <PointFacts point={selectedWater} />
                      </MapTooltip>
                    </CircleMarker>
                  )}
                  <PanTo point={selectedWater} />
                  {/* Point hovered on the graph or the map, shown on the map */}
                  {hoverPoint && (
                    <CircleMarker
                      center={[hoverPoint.lat, hoverPoint.lon]}
                      radius={7}
                      pathOptions={{ color: '#fff', weight: 2, fillColor: '#2563eb', fillOpacity: 1 }}
                      interactive={false}
                    >
                      <MapTooltip permanent rank={RANK.route} direction="top" offset={[0, -8]}>
                        {hoverPoint.distance.toFixed(2)} km · {hoverPoint.elevation.toFixed(0)} m
                      </MapTooltip>
                    </CircleMarker>
                  )}
                  {/* The hiker's position (#55) */}
                  {gps?.status === 'ok' && (
                    <>
                      {gps.acc > 15 && <Circle center={[gps.lat, gps.lon]} radius={gps.acc} pathOptions={{ color: '#2563eb', weight: 1, fillOpacity: 0.1 }} interactive={false} />}
                      <CircleMarker center={[gps.lat, gps.lon]} radius={8} pathOptions={{ color: '#fff', weight: 3, fillColor: '#2563eb', fillOpacity: 1 }}>
                        <MapTooltip direction="top" offset={[0, -8]}>You · km {gps.km.toFixed(1)}</MapTooltip>
                      </CircleMarker>
                    </>
                  )}
                  {playShown && <PlayOnMap player={player} plan={playing} movingAt={timing.movingAt} heights={heightsKnown} />}
                  <PanToPosition pos={gps?.status === 'ok' ? gps : null} tick={followTick} />
                  <MapHover points={data} onHover={handleMapHover} />
                  <KeepTogether focus={mapFocus} zoom={zoomNow} points={data} bounds={map.bounds} onRange={setProfZoom} />
                  <MapLabels picked={selectedWater?.id ?? null} />
                  {!editRoute && arrows.map((a, k) => (
                    <Marker key={`arrow-${k}`} position={[a.lat, a.lon]} icon={arrowIcon(a.angle)} opacity={faded(a.km)} interactive={false} keyboard={false} zIndexOffset={-500} />
                  ))}
        </>
      )}
    </>
  );
  // One line of the legend within water or resupply points. It is the same filter as in the Water panel.
  const legendKind = ({ key, label, shape, color, shown, show }) => (
    <label key={key} className={`flex select-none items-center gap-1.5 py-px pointer-coarse:py-1 ${readOnly ? '' : 'cursor-pointer'} ${shown ? '' : 'text-slate-500'}`}>
      <input type="checkbox" className="h-3 w-3 accent-emerald-600 pointer-coarse:h-4.5 pointer-coarse:w-4.5" disabled={readOnly} checked={shown} onChange={(e) => show(e.target.checked)} />
      <span className={`inline-block border border-white ${shape} ${shown ? '' : 'opacity-40'}`} style={{ background: color }} />
      {label}
    </label>
  );
  // A line of the legend that switches something on or off, on the map and on the elevation profile
  // parts: the lines below it; a dash in the box tells that some of them are off
  const legendSwitch = (key, label, swatch, parts = []) => (
    <label className="flex cursor-pointer select-none items-center gap-1.5 py-0.5 pointer-coarse:py-1" title="Show on the map and the elevation profile">
      <input type="checkbox" className="h-3.5 w-3.5 accent-emerald-600 pointer-coarse:h-4.5 pointer-coarse:w-4.5" checked={!isHidden(key)} onChange={(e) => showOnProfile(key, e.target.checked)}
        ref={(el) => { if (el) el.indeterminate = !isHidden(key) && parts.some((x) => !x.shown); }} />
      {swatch}{label}
    </label>
  );
  const mapLegend = !(full ? fullLegend : legendOpen) ? (
                  <button
                    type="button"
                    data-help="map-legend"
                    onClick={() => toggleLegend(true)}
                    className="absolute bottom-6 right-2 z-[1000] bg-white/90 rounded-md shadow px-3 py-1.5 text-xs font-bold flex items-center gap-1 hover:bg-white"
                    aria-expanded="false"
                    title="Show the legend"
                  >
                    Legend <span aria-hidden="true">▴</span>
                  </button>
                ) : (
                <div className="absolute bottom-6 right-2 z-[1000] max-h-[calc(100%-2rem)] overflow-y-auto overscroll-contain bg-white/90 rounded-md shadow px-3 py-2 text-xs">
                  <button
                    type="button"
                    onClick={() => toggleLegend(false)}
                    className="float-right -mr-1 -mt-0.5 ml-2 px-1 text-slate-500 hover:text-slate-900"
                    aria-expanded="true"
                    aria-label="Hide the legend"
                    title="Hide the legend"
                  >
                    ▾
                  </button>
                  <div className="font-bold mb-1">Slope Difficulty</div>
                  {SLOPE_LEGEND.map(([color, label]) => (
                    <div key={color} className="flex items-center gap-2">
                      <span className="inline-block w-6 h-1 rounded" style={{ background: color }} />
                      {label}
                    </div>
                  ))}
                  {multiDay && (
                    <>
                      <div className="font-bold mt-2 mb-1">Hiking Days</div>
                      <div className="flex items-center gap-2">
                        {DAY_COLORS.map((c) => <span key={c} className="inline-block w-3 h-2 rounded" style={{ background: c, opacity: 0.5 }} />)}
                        Band per day, ① day start
                      </div>
                    </>
                  )}
                  <div className="mt-2 flex items-center gap-3">
                    {legendSwitch('climb', 'C climb', <span className="inline-block w-3 h-3 rounded-full" style={{ background: SECTION_COLOR.climb }} />)}
                    {legendSwitch('descent', 'D descent', <span className="inline-block w-3 h-3 rounded-full" style={{ background: SECTION_COLOR.descent }} />)}
                  </div>
                  {[['water', 'Water pts', waterKinds], ['resupply', 'Resupply pts', resupplyKinds]].map(([key, label, kinds]) => (
                    <div key={key} role="group" aria-label={label}>
                      <div className="mt-1 font-bold">{legendSwitch(key, label, null, kinds)}</div>
                      {!isHidden(key) && <div className="pl-5">{kinds.map(legendKind)}</div>}
                    </div>
                  ))}
                  {extraSwitches}
                </div>
                );

  // ---------- One screen: the elevation profile below the map ----------
  const kind = wide ? 'wide' : 'narrow';
  const usualHeight = Math.max(118, Math.min(230, Math.round(box.h * (wide ? 0.25 : 0.19))));
  const profileShown = profileOpen && heightsKnown;
  const mostProfile = box.h - (full ? 0 : wide ? 64 : 108) - LEAST_MAP;
  const profileHeight = profileShown ? Math.max(LEAST_PROFILE, Math.min(mostProfile, Math.round(profileShares[kind] ? profileShares[kind] * box.h : usualHeight))) : 36;
  const keepShare = (share) => {
    const next = { ...profileShares, [kind]: share };
    setProfileShares(next);
    try { localStorage.setItem('profileShares', JSON.stringify(next)); } catch { /* no storage */ }
  };
  // Pulled down to almost nothing it folds, pulled up from there it opens again
  const setProfileHeight = (h) => {
    if (h < LEAST_PROFILE - 24) { setProfileOpen(false); return; }
    setProfileOpen(true);
    keepShare(Math.max(LEAST_PROFILE, h) / box.h);
  };
  // Names in the graph, the most important first: where two would overlap the later one is left out
  const onGraph = hover?.source === 'chart';
  const middle = ([a, b]) => (a + b) / 2;
  const graphLabels = [
    ...(ready && measured ? measured : []).map((p, i) => ({ key: `measured-${i}`, text: `${Math.round(p.elevation)} m`, bold: true, km: p.km, elevation: p.elevation })),
    // While a point of the graph is looked at, its box tells what is there
    selectedWater && data[selectedWater.atIndex] && !onGraph
      && { key: 'picked', text: `${selectedWater.type} · ${selectedWater.atKm.toFixed(1)} km`, bold: true, km: selectedWater.atKm, elevation: data[selectedWater.atIndex].elevation },
    hover?.source === 'map' && hoverPoint
      && { key: 'hover', text: `${hoverPoint.distance.toFixed(2)} km · ${hoverPoint.elevation.toFixed(0)} m`, km: hoverPoint.distance, elevation: hoverPoint.elevation },
    gps?.status === 'ok' && data[gps.index] && { key: 'you', text: 'You', color: '#2563eb', km: gps.km, elevation: data[gps.index].elevation },
    ...profParts.filter(([x]) => profNamed.has(x.id)).map(([x, part]) => ({ key: x.id, text: x.id, plain: true, row: 'top', km: middle(part) })),
    ...(multiDay ? weatherDays : []).map((d) => [d, inZoom(d.fromKm, d.toKm)]).filter(([, [a, b]]) => b > a)
      .map(([d, [a]]) => ({ key: `day-${d.day}`, text: `Day ${d.day}`, plain: true, row: 'bottom', start: true, color: dayColor(d.day), km: a })),
  ].filter(Boolean);
  // On a phone an open panel takes the place of the graph
  const profileStrip = has && !(tile && (!wide || box.h < 520)) && (
    <section aria-label="Elevation profile" className={`relative z-[900] flex min-h-9 flex-col border-t border-slate-200 bg-white px-2 pt-1 ${profileShown ? '' : 'shrink-0'} ${ready ? '' : 'opacity-60'}`}
      style={{ height: profileShown ? profileHeight : undefined }}>
      <HeightHandle active={heightsKnown} height={profileHeight} max={mostProfile} turned={landscape === 'rotated'}
        onHeight={setProfileHeight} onReset={() => { setProfileOpen(true); keepShare(undefined); }}>
        <button type="button" data-help="profile" className="inline-flex shrink-0 items-center gap-1 font-semibold text-slate-900 hover:text-emerald-700" aria-expanded={profileOpen} onClick={() => setProfileOpen(!profileOpen)}
          title={coarsePointer ? 'Pinch with two fingers to zoom' : 'Drag across the graph to zoom · Ctrl + scroll zooms · Shift + scroll moves'}>
          Elevation
          <svg viewBox="0 0 16 16" className={`h-4 w-4 text-slate-500 ${profileOpen ? '' : 'rotate-180'}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
        </button>
        {ready && weatherDays.length > 0 && !playShown && (
          <button type="button" data-help="profile-play" onClick={startPlay} title={selectedLeg ? `Play day ${selectedLeg.day} of the hike` : 'Play the hike'}
            className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-600 px-2.5 py-0.5 font-semibold text-white hover:bg-emerald-700">
            <svg viewBox="0 0 24 24" className="h-3 w-3" fill="currentColor" aria-hidden="true"><path d="M6 3v18l15-9z" /></svg>Play
          </button>
        )}
        <div className="min-w-0 flex-1">
          {multiDay && (
            <div className={`flex gap-1 overflow-x-auto min-w-0 text-xs ${landscape === 'rotated' ? 'touch-pan-y' : 'touch-pan-x'}`} role="group" aria-label="Show a hiking day" data-help="profile-days">
                {weatherDays.map((d) => (
                  <button
                    key={d.day}
                    type="button"
                    onClick={() => toggleDay(d.day)}
                    aria-pressed={selectedLeg?.day === d.day}
                    className="shrink-0 px-2 py-0.5 rounded-full border whitespace-nowrap"
                    style={selectedLeg?.day === d.day
                      ? { background: dayColor(d.day), borderColor: dayColor(d.day), color: '#fff' }
                      : { borderColor: dayColor(d.day), color: dayColor(d.day) }}
                  >
                    Day {d.day}: {(d.toKm - d.fromKm).toFixed(1)} km
                  </button>
                ))}
              </div>
          )}
          {!multiDay && <span className="block truncate text-slate-600">↑ {Math.round(s.totalAscent)} m · ↓ {Math.round(s.totalDescent)} m · highest {Math.round(s.maxElevation)} m</span>}
        </div>
        {profileOpen && profZoom && wide && <span className="shrink-0 text-slate-500">{profZoom[0].toFixed(1)} to {profZoom[1].toFixed(1)} of {s.totalDistance.toFixed(1)} km</span>}
      </HeightHandle>
      {!heightsKnown && <p className="pb-1.5 text-sm text-slate-600">No heights are known for this route.{!online && ' Looking them up needs the internet.'}</p>}
      {profileOpen && heightsKnown && (
            <div ref={setProfileEl} style={{ touchAction: 'pan-y' }} onDoubleClick={resetZoom}
              className={`select-none min-h-0 flex-1 ${PROFILE_TOUCH}`}>
              <ResponsiveContainer width="100%" height="100%">
                <LineChart
                  data={data}
                  margin={{ top: 6, right: 14, left: 0, bottom: 0 }}
                  onMouseMove={handleChartHover}
                  onTouchMove={oneFinger(handleChartHover)}
                  onMouseLeave={() => setHover((prev) => (prev?.source === 'chart' ? null : prev))}
                  onClick={handleChartClick}
                  style={{ cursor: 'pointer' }}
                >
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis
                    dataKey="distance"
                    type="number"
                    domain={profZoom ?? [0, 'dataMax']}
                    allowDataOverflow={!!profZoom}
                    ticks={profZoom ? zoomTicks(profZoom[0], profZoom[1]) : undefined}
                    tickFormatter={(v) => v.toFixed(profZoom && profZoom[1] - profZoom[0] < 1.5 ? 2 : 1)}
                    tick={{ fontSize: 11 }}
                    height={18}
                    unit=" km"
                  />
                  <YAxis
                    tick={{ fontSize: 11 }}
                    width={52}
                    unit=" m"
                    tickCount={wide ? 5 : 3}
                    domain={profYDomain ?? [Math.floor(s.minElevation / 50) * 50, Math.ceil(s.maxElevation / 50) * 50]}
                    allowDataOverflow={!!profYDomain}
                  />
                  {/* Only while the mouse or finger is on the graph itself: a point left from before gives way to one on the map */}
                  <Tooltip cursor={onGraph} content={onGraph ? <ProfileTooltip waterPoints={profWater} resupply={profResupply} compact={!wide} /> : () => null} />
                  {map && (
                    <defs>
                      <linearGradient id="slopeGradient" x1="0" y1="0" x2="1" y2="0">
                        {map.gradientStops.map((stop, i) => (
                          <stop key={i} offset={stop.offset} stopColor={stop.color} />
                        ))}
                      </linearGradient>
                    </defs>
                  )}
                  <Line
                    type="monotone"
                    dataKey="elevation"
                    stroke={map ? 'url(#slopeGradient)' : '#8884d8'}
                    strokeWidth={3}
                    dot={false}
                    activeDot={{ r: 5, fill: '#2563eb', stroke: '#fff' }}
                    name="Elevation"
                    isAnimationActive={false}
                  />
                  {/* Hiking days: alternating bands, labelled at the bottom; the selected day is stronger (#30) */}
                  {multiDay && weatherDays.map((d) => [d, inZoom(d.fromKm, d.toKm)]).filter(([, [a, b]]) => b > a).map(([d, [a, b]]) => (
                    <ReferenceArea
                      key={`day-${d.day}`}
                      x1={a}
                      x2={b}
                      fill={dayColor(d.day)}
                      fillOpacity={selectedLeg?.day === d.day ? 0.2 : 0.07}
                    />
                  ))}
                  {/* Shade of hills, and the dark, at the time of passing */}
                  {lightParts.filter((x) => x.state !== 'sun').map((x) => [x, inZoom(x.fromKm, x.toKm)]).filter(([, [a, b]]) => b > a).map(([x, [a, b]]) => (
                    <ReferenceArea key={`light-${x.from}`} x1={a} x2={b} fill={LIGHT_COLOR[x.state]} fillOpacity={x.state === 'dark' ? 0.5 : 0.28} />
                  ))}
                  {multiDay && weatherDays.slice(1).map((d) => (
                    <ReferenceLine key={`dayline-${d.day}`} x={d.fromKm} stroke={DAY_COLORS[0]} strokeDasharray="5 3" />
                  ))}
                  {profParts.map(([x, [a, b]]) => (
                    <ReferenceArea
                      key={x.id}
                      x1={a}
                      x2={b}
                      fill={SECTION_COLOR[x.kind]}
                      fillOpacity={x.id === selectedSectionId ? 0.18 : 0.06}
                    />
                  ))}
                  {/* Part being dragged across to zoom to (#103) */}
                  {dragSel && dragSel[1] !== dragSel[0] && (
                    <ReferenceArea x1={Math.min(...dragSel)} x2={Math.max(...dragSel)} fill="#2563eb" fillOpacity={0.15} stroke="#2563eb" strokeOpacity={0.5} />
                  )}
                  {/* Water points along the trail, at the elevation of the nearest trail point (#30) */}
                  {profWater.map((wp) => data[wp.atIndex] && (
                    <ReferenceDot
                      key={`wp-${wp.id}`}
                      x={wp.atKm}
                      y={data[wp.atIndex].elevation}
                      r={5}
                      fill={waterColor(wp)}
                      stroke="#fff"
                      strokeWidth={1.5}
                    />
                  ))}
                  {/* Resupply points (#57): small diamonds in their group colour */}
                  {profResupply.map((r) => data[r.atIndex] && (
                    <ReferenceDot
                      key={`rs-${r.id}`}
                      x={r.atKm}
                      y={data[r.atIndex].elevation}
                      r={4}
                      shape={(props) => <rect x={props.cx - 4} y={props.cy - 4} width={8} height={8} fill={r.color} stroke="#fff" strokeWidth={1.2} transform={`rotate(45 ${props.cx} ${props.cy})`} />}
                    />
                  ))}
                  {/* Water point picked in the table (#46) */}
                  {selectedWater && data[selectedWater.atIndex] && <ReferenceLine x={selectedWater.atKm} stroke="currentColor" strokeDasharray="4 2" />}
                  {selectedWater && data[selectedWater.atIndex] && (
                    <ReferenceDot
                      x={selectedWater.atKm}
                      y={data[selectedWater.atIndex].elevation}
                      r={9}
                      fill={selectedWater.color ?? waterColor(selectedWater)}
                      stroke="currentColor"
                      strokeWidth={3}
                    />
                  )}
                  {/* The hiker's position (#55) */}
                  {gps?.status === 'ok' && data[gps.index] && <ReferenceLine x={gps.km} stroke="#2563eb" strokeWidth={2} />}
                  {gps?.status === 'ok' && data[gps.index] && (
                    <ReferenceDot x={gps.km} y={data[gps.index].elevation} r={6} fill="#2563eb" stroke="#fff" strokeWidth={2} />
                  )}
                  {/* Point hovered on the map, shown on the graph */}
                  {hover?.source === 'map' && hoverPoint && (
                    <ReferenceLine x={hoverPoint.distance} stroke="#2563eb" strokeDasharray="4 2" />
                  )}
                  {hover?.source === 'map' && hoverPoint && (
                    <ReferenceDot
                      x={hoverPoint.distance}
                      y={hoverPoint.elevation}
                      r={5}
                      fill="#2563eb"
                      stroke="#fff"
                    />
                  )}
                  {/* The two points measured between on the map */}
                  {ready && measured?.length === 2 && <ReferenceArea x1={Math.min(measured[0].km, measured[1].km)} x2={Math.max(measured[0].km, measured[1].km)} fill="#facc15" fillOpacity={0.25} ifOverflow="hidden" />}
                  {ready && measured?.map((p, i) => (
                    <ReferenceDot key={`measured-${i}`} x={p.km} y={p.elevation} r={6} fill="#facc15" stroke="#0f172a" strokeWidth={2} />
                  ))}
                  {playShown ? <PlayOnGraph player={player} plan={playing} items={graphLabels} /> : <GraphLabels items={graphLabels} />}
                </LineChart>
              </ResponsiveContainer>
            </div>
      )}
    </section>
  );

  // ---------- One screen: the panels. Each holds a result and the settings that change it ----------
  const noRoute = !has && (
    <div className="rounded-2xl border border-slate-200 bg-white p-3 text-sm text-slate-600">
      <p>The results appear here as soon as there is a route.</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={BTN_PRIMARY + ' !px-3 !py-1.5'} onClick={() => openTile('route')}>Plan a route</button>
        <button type="button" className={BTN_SECONDARY + ' !px-3 !py-1.5'} onClick={() => openTile('plans')}>Open a file or plan</button>
      </div>
    </div>
  );
  // Not twice in the page: the sheet with all parameters has the same fields
  const settingsBox = (title, now, group) => (
    <SettingsFold title={title} now={now}>
      {!showParams && <fieldset disabled={readOnly} className="min-w-0 space-y-4">{group}</fieldset>}
    </SettingsFold>
  );
  const box1 = 'rounded-2xl border border-slate-200 bg-white p-3 shadow-sm';
  const timePanel = (
    <div className="grid gap-3">
      <fieldset disabled={readOnly} className={`${box1} grid min-w-0 gap-3 disabled:opacity-80`}>
        <div className="">
          <label className="block font-semibold mb-1" htmlFor="startDate">Planned start date and time</label>
          {/* Date, and a time in 15-minute steps (#63) */}
          <div className="flex gap-2">
            <input
              type="date"
              id="startDate"
              className={INPUT + ' flex-1'}
              value={startDateTime.slice(0, 10)}
              onChange={(e) => e.target.value && setStartDateTime(`${e.target.value}T${startDateTime.slice(11, 16) || '08:00'}`)}
            />
            <select
              aria-label="Start time"
              className={INPUT + ' !w-28'}
              value={startDateTime.slice(11, 16)}
              onChange={(e) => setStartDateTime(`${startDateTime.slice(0, 10)}T${e.target.value}`)}
            >
              {!QUARTER_TIMES.includes(startDateTime.slice(11, 16)) && <option value={startDateTime.slice(11, 16)}>{startDateTime.slice(11, 16)}</option>}
              {QUARTER_TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
        </div>
        {analysis && <fieldset>
          <legend className="sr-only">Where the hike starts</legend>
          <div data-help="time-from" className="grid grid-cols-2 gap-2">
            <label className={`flex items-start gap-2 rounded-xl border p-2 text-sm cursor-pointer ${startKm === 0 && locating === null ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>
              <input type="radio" name="startFrom" className="mt-1 accent-emerald-600" checked={startKm === 0 && locating === null} onChange={startFromBeginning} />
              <span><span className="font-medium">Start from the beginning</span></span>
            </label>
            <label className={`flex items-start gap-2 rounded-xl border p-2 text-sm cursor-pointer ${startKm > 0 || locating !== null ? 'border-emerald-500 bg-emerald-50' : 'border-slate-200'}`}>
              <input type="radio" name="startFrom" className="mt-1 accent-emerald-600" checked={startKm > 0 || locating !== null} onChange={locateStart} />
              <span>
                <span className="font-medium">Start from current location</span>
                
                {locating === 'busy' && <span className="block text-sm text-slate-600 mt-1">Finding your location…</span>}
                {locating?.error && <span className="block text-sm text-red-700 mt-1">{locating.error}</span>}
                {locating?.offM !== undefined && (
                  <span className={`block text-sm mt-1 ${locating.usable ? 'text-emerald-800' : 'text-amber-800'}`}>
                    {locating.offM > 100 ? `You are ${distText(locating.offM)} away from the trail.` : 'You are on the trail.'}
                    {' '}Location accuracy ±{distText(locating.acc)}.
                  </span>
                )}
                {locating?.offM !== undefined && !locating.usable && (
                  <span className="block text-sm text-amber-800">
                    {locating.acc > ROUGH_ACC_M
                      ? 'Your position is too rough to choose a start point, so the plan starts at the beginning of the trail. This device probably has no GPS; use a phone outdoors.'
                      : `You are more than ${FAR_OFF_M / 1000} km from the trail, so the plan starts at the beginning of the trail.`}
                  </span>
                )}
                {startKm > 0 && (
                  <span className="block text-sm text-emerald-800">
                    The plan starts {startKm.toFixed(1)} of {directed.stats.totalDistance.toFixed(1)} km along the trail.{' '}
                    <button type="button" className="underline" onClick={(e) => { e.preventDefault(); locateStart(); }}>Update</button>
                  </span>
                )}
                {locating?.usable && startKm === 0 && <span className="block text-sm text-slate-600">You are at the start or the end of the trail, so the whole trail is planned.</span>}
                {locating?.offM !== undefined && startKm === 0 && (
                  <button type="button" className="block text-sm underline mt-1" onClick={(e) => { e.preventDefault(); locateStart(); }}>Update</button>
                )}
              </span>
            </label>
          </div>
        </fieldset>}
      </fieldset>
      {has ? <Card title="Duration">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <Stat label="Moving speed" value={`${timing.packSpeed.toFixed(1)} km/h`}
            note={`${movingSpeed.toFixed(1)} km/h on flat ground; slopes add ${Math.round((timing.gradeFactor - 1) * 100)} %${timed.ways && usesKinds(waySpeeds) ? `, path types ${percentMore(timing.wayFactor)}` : ''}${packWeight > 0 ? ` and a ${packWeight} kg pack ${Math.round((timing.packFactor - 1) * 100)} %` : ''} to the moving time`} />
          <Stat label="Moving time" value={formatDuration(timing.movingMinutes)} note={waysNote} />
          <Stat label="Break time" value={formatDuration(timing.breakMinutes)}
            note={`Distance ${formatDuration(timing.distanceBreakMinutes)}, climbing ${formatDuration(timing.climbBreakMinutes)}${timing.packBreakMinutes > 0 ? `, pack ${formatDuration(timing.packBreakMinutes)}` : ''}`} />
          <Stat label="Total time" value={formatDuration(timing.minutes)} />
        </dl>
      </Card> : noRoute}
      {settingsBox('Speed, breaks and pack', `${movingSpeed.toFixed(1)} km/h, ${packWeight} kg`, <>{speedGroup}{weightGroup}</>)}
      <SettingsFold title="Parameter set" now={`${activeSet}${paramsChanged ? ', changed' : ''}`}>
          <div className="flex items-center gap-2">
            <select aria-label="Parameter set" className={INPUT + ' flex-1'} disabled={readOnly} value={activeSet} onChange={(e) => applyParamSet(e.target.value)}>
              {setNames(paramSets).map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
            {/* Opens Hike Plan Parameters (#70) */}
            <button type="button" className="shrink-0 p-2.5 rounded-xl border border-slate-300 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-400"
              onClick={() => setShowParams(true)} aria-label={readOnly ? 'Show the parameters' : 'Edit the parameters'} title={readOnly ? 'Show the parameters (Hike Plan Parameters)' : 'Edit the parameters (Hike Plan Parameters)'}>
              <svg viewBox="0 0 24 24" className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
              </svg>
            </button>
          </div>
          <p className={HINT}>
            The Hike Plan Parameters (speed, breaks, pack, water…) used for the plan.{paramsChanged && ' Changed since the set was chosen.'}
          </p>
      </SettingsFold>
      {has && recorded && (
        <Card title="Planned vs Actual">
          <ActualVsPlanned
            analysis={analysis}
            s={s}
            timing={timing}
            recorded={recorded}
            onUseSpeed={(kmh) => setMovingSpeed(Math.min(MOVING_SPEED_MAX, Math.max(MOVING_SPEED_MIN, Math.round(kmh * 10) / 10)))}
          />
        </Card>
      )}
    </div>
  );
  const daysPanel = (
    <div className="grid gap-3">
      {has && supplyNote}
      <SettingsFold title="How long is a day?" now={{ km: `Max ${maxDayKm} km`, hours: `Max ${maxDayHours} hours`, daylight: 'All daylight' }[planMode]}>
        <fieldset disabled={readOnly} className="min-w-0 disabled:opacity-80">
          <legend className="sr-only">How long is a day?</legend>
          <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-100 p-1 text-center text-sm">
            {planModes.map(([id, label]) => (
              <label key={id} title={label} className={`flex cursor-pointer items-center justify-center rounded-lg px-1 py-2 leading-tight focus-within:ring-2 focus-within:ring-emerald-500 ${planMode === id ? 'bg-emerald-600 font-semibold text-white' : 'text-slate-700 hover:bg-white'}`}>
                <input type="radio" name="planMode" className="sr-only" aria-label={label} checked={planMode === id} onChange={() => setPlanMode(id)} />
                {{ km: 'Max km', hours: 'Max hours', daylight: 'All daylight' }[id]}
              </label>
            ))}
          </div>
          {planModes.filter(([id]) => id === planMode).map(([id, , hint]) => (
            <div key={id}>
              <p className="mt-2 text-xs text-slate-500">{hint}</p>
                {id === 'hours' && <div className="mt-2">{maxHoursInput({ id: 'maxHoursPlan' })}</div>}
                {id === 'km' && <div className="mt-2">{maxKmInput({ id: 'maxKmPlan' })}</div>}
                {id === 'daylight' && (
                  <div className="mt-2 grid grid-cols-2 gap-3">
                    <div>
                      <label className={LABEL} htmlFor="morningStartPlan">Next days start at</label>
                      <select id="morningStartPlan" className={INPUT} value={morningStart} onChange={(e) => setMorningStart(e.target.value)}>
                        <option value="sunrise">Sunrise</option>
                        {!QUARTER_TIMES.includes(morningStart) && morningStart !== 'sunrise' && <option value={morningStart}>{morningStart}</option>}
                        {QUARTER_TIMES.map((t) => <option key={t} value={t}>{t}</option>)}
                      </select>
                    </div>
                    <div>
                      <label className={LABEL} htmlFor="stopBeforeSunsetPlan">Stop hiking before sunset</label>
                      <select id="stopBeforeSunsetPlan" className={INPUT} value={stopBeforeSunset} onChange={(e) => setStopBeforeSunset(Number(e.target.value))}>
                        {![...Array(13).keys()].map((i) => i * 15).includes(stopBeforeSunset) && <option value={stopBeforeSunset}>{stopBeforeSunset} min</option>}
                        {[...Array(13).keys()].map((i) => i * 15).map((m) => <option key={m} value={m}>{m === 0 ? 'At sunset' : `${hm(m)} before`}</option>)}
                      </select>
                    </div>
                    {dayWindow && (
                      <p className={HINT + ' col-span-2'}>
                        Next days: {morningStart === 'sunrise' ? 'sunrise ' : ''}{clockText(dayWindow.from)} to {clockText(dayWindow.until)} (sunset {clockText(dayWindow.sunset)} − {stopBeforeSunset} min), about {hm(Math.round(dayWindow.hours * 60))} a day.
                      </p>
                    )}
                  </div>
                )}
            </div>
          ))}
        </fieldset>
      </SettingsFold>
      {has ? daysTab : noRoute}
    </div>
  );
  const climbsPanel = has ? (
    <div className="grid gap-3">
      <Card title="Trail Difficulty">
        <p className="text-lg">
          <strong className={DIFFICULTY_TEXT[rating.level]}>{rating.level}</strong>
          {rating.split && <span className="text-slate-600"> · {rating.split}</span>}
        </p>
        <p className="text-slate-600">{effortNote}</p>
        <Note>{rating.split && 'The hardest day decides. '}{RATING_RULE}</Note>
      </Card>
      <Card title="Key Climbs and Descents">
        <KeySections sections={keySections} multiDay={multiDay} selected={selectedSectionId} onSelect={openSectionOnMap} />
      </Card>
      <Card title="Climb Data">
        <dl className="grid grid-cols-2 @2xl:grid-cols-4 gap-x-4 gap-y-3">
          <Stat label="Total descent" value={`${Math.round(s.totalDescent)} m`} />
          <Stat label="Max ascent slope" value={`${s.maxAscentSlope.toFixed(1)} %`} />
          <Stat label="Max descent slope" value={`${s.maxDescentSlope.toFixed(1)} %`} />
          <Stat label="Average slope" value={`${s.averageSlope.toFixed(1)} %`} />
          <Stat label="Starting elevation" value={`${Math.round(data[0].elevation)} m`} />
          <Stat label="Max elevation" value={`${Math.round(s.maxElevation)} m`} />
          <Stat label="Min elevation" value={`${Math.round(s.minElevation)} m`} />
          <Stat label="Elevation range" value={`${Math.round(s.elevationRange)} m`} />
        </dl>
        <p className={HINT + ' mt-3'}>Max slopes are measured over at least {SLOPE_WINDOW_M} m.</p>
      </Card>
      <Card title="Trail">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
          <div className="col-span-2">
            <Stat
              label={countries.list.length > 1 ? 'Countries' : 'Country'}
              value={countries.status === 'ok' ? countries.list.map((c) => c.name).join(' → ') || 'Unknown'
                : countries.status === 'loading' ? 'Looking up…' : online ? 'Could not be looked up' : 'Unknown while offline'}
              note={countries.status === 'ok' && countries.list.length > 1 ? 'In the order you walk through them' : null}
            />
          </div>
          <Stat label="Total distance" value={`${s.totalDistance.toFixed(2)} km`} />
          <Stat label="Total ascent" value={`${Math.round(s.totalAscent)} m`} />
          <div className="col-span-2">
            <Stat label="Number of days" value={String(effectiveDays)} note={`${effectiveDays - 1} ${effectiveDays - 1 === 1 ? 'night' : 'nights'} on the trail`} />
          </div>
          <Stat label="Start" value={timing.start ? formatDateTime(timing.start) : 'Not set'} />
          <Stat label="Estimated finish" value={finishAt ? formatDateTime(finishAt) : 'Not set'} note={effectiveDays > 1 && finishAt ? `End of day ${effectiveDays}` : null} />
        </dl>
        {dayPlan.startMoved && <p className="mt-2 text-sm text-amber-800">The start is too close to sunset, so hiking begins the next morning.</p>}
        {dayPlan.tooLong && <p className="mt-2 text-sm text-red-700">The trail needs more than 30 days at this pace; the last day is shown as the rest.</p>}
      </Card>
    </div>
  ) : noRoute;
  const weatherPanel = has ? (
    <div className="grid gap-3">
      {heatCard}
      <Card title="Weather Forecast"><WeatherSection state={dayWeather} onAgain={() => setWeatherSince(Date.now())} /></Card>
    </div>
  ) : noRoute;
  const confidenceOfResupply = (
    <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <legend className="float-left mr-3">Confidence:</legend>
      {CONFIDENCE.map(([key, label]) => (
        <label key={key} className="flex items-center gap-1">
          <input
            type="checkbox"
            disabled={readOnly}
            checked={!rsHiddenConfidence.includes(key)}
            onChange={(e) => changeFilter('rsHiddenConfidence', e.target.checked ? rsHiddenConfidence.filter((c) => c !== key) : [...rsHiddenConfidence, key])}
          />
          {label} ({resupply.points.filter((r) => r.confidence === key).length})
        </label>
      ))}
    </fieldset>
  );
  const waterPanel = (
    <div className="grid gap-3">
      {has && supplyNote}
      {has ? waterTab : noRoute}
      {settingsBox('Water settings', `${litresPerHour.toFixed(2)} L/h`, waterGroup)}
      {has && (
        <>
      <Section title="Water Points Along the Trail" className={`${CARD} mt-4`}>
              {waterPoints.status === 'loading' && <p>Loading water points…</p>}
              {waterPoints.status === 'error' && (
                <p>
                  {online ? 'Water points could not be loaded: all OpenStreetMap servers are busy. The app tries again by itself.' : `${offlineText()} Water points are loaded when you are connected again.`}{' '}
                  {online && <button type="button" className="text-sky-700 underline" onClick={() => { setWaterCache(null); setWaterPointsTry((n) => n + 1); }}>Try again</button>}
                </p>
              )}
              {waterPoints.status === 'ok' && waterPoints.points.length > 0 && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3 text-sm">
                  {waterTypeLabels.map((label) => (
                    <label key={label} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        disabled={readOnly}
                        checked={isTypeShown(label)}
                        onChange={(e) => {
                          if (label === SPRING) changeFilter('hideSprings', !e.target.checked);
                          else changeFilter('wpHiddenTypes', e.target.checked ? wpHiddenTypes.filter((t) => t !== label) : [...wpHiddenTypes, label]);
                        }}
                      />
                      {label} ({countOfType(label)})
                    </label>
                  ))}
                  <fieldset className="flex flex-wrap items-center gap-x-3 gap-y-2">
                    <legend className="float-left mr-3">{gradedWater ? 'Confidence:' : 'Drinkable:'}</legend>
                    {waterKinds.map(({ key, label, short = label, color, shown, show }) => (
                      <label key={key} className="flex items-center gap-1">
                        <input type="checkbox" disabled={readOnly} checked={shown} onChange={(e) => show(e.target.checked)} />
                        <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: color }} />
                        {short} ({waterPoints.points.filter((wp) => waterKind(wp) === key).length})
                      </label>
                    ))}
                  </fieldset>
                  <label className="flex items-center gap-1">
                    Max. off trail:
                    <select className="border rounded px-1" disabled={readOnly} value={wpMaxM} onChange={(e) => changeFilter('wpMaxM', Number(e.target.value))}>
                      {WATER_POINT_FILTER_M.map((m) => <option key={m} value={m}>{m < 1000 ? `${m} m` : `${m / 1000} km`}</option>)}
                    </select>
                  </label>
                  <span className="text-gray-600">{shownWaterPoints.length} of {waterPoints.points.length} shown</span>
                </div>
              )}
              {waterPoints.status === 'ok' && waterPoints.cachedAt && (
                <p className="text-xs text-slate-500 mb-2">
                  Saved with this plan on {new Date(waterPoints.cachedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}, so not loaded again from OpenStreetMap.{' '}
                  <button type="button" className="text-sky-700 underline" onClick={() => { setWaterCache(null); setWaterPointsTry((n) => n + 1); }}>Load again</button>
                </p>
              )}
              {waterPoints.status === 'ok' && shownWaterPoints.length === 0 && (
                <p>
                  {waterPoints.points.length === 0
                    ? `No water points found within ${WATER_POINT_MAX_M / 1000} km of the trail.`
                    : 'No water points match the filters.'}
                </p>
              )}
              {waterPoints.status === 'ok' && shownWaterPoints.length > 0 && (
                <div className="overflow-x-auto">
                <table className="w-full text-sm whitespace-nowrap [&_td]:pr-3 [&_th]:pr-3">
                  <thead>
                    <tr className="text-left">
                      <th className="font-semibold">At km</th>
                      <th className="font-semibold">Type</th>
                      <th className="font-semibold">Name</th>
                      {gradedWater ? <><th className="font-semibold">Confidence</th><th className="font-semibold">Open</th></> : <th className="font-semibold">Drinkable</th>}
                      <th className="font-semibold text-right">Off trail</th>
                    </tr>
                  </thead>
                  <tbody>
                    {shownWaterPoints.map((wp) => (
                      <tr
                        key={wp.id}
                        className={`border-t cursor-pointer hover:bg-sky-50 ${selectedWater?.id === wp.id ? 'bg-sky-100 font-medium' : ''}`}
                        onClick={() => pickWater(wp.id)}
                        aria-selected={selectedWater?.id === wp.id}
                      >
                        <td>{wp.atKm.toFixed(1)}</td>
                        <td>{wp.type}</td>
                        <td>{wp.name || '–'}</td>
                        {gradedWater ? (
                          <>
                            <td title={wp.note}><span className="inline-block w-2.5 h-2.5 rounded-full mr-1" style={{ background: waterColor(wp) }} />{wp.drinkable === false ? 'Not drinking water' : CONFIDENCE_LABEL[wp.confidence]}</td>
                            <td className="max-w-[14rem] truncate" title={wp.hours}>{wp.hours || '–'}</td>
                          </>
                        ) : <td>{wp.drinkable === true ? 'Yes' : wp.drinkable === false ? 'No' : 'Unknown'}</td>}
                        <td className="text-right">{Math.round(wp.offTrailM)} m</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
              <Note>
                {gradedWater
                  ? `Places with water up to ${WATER_POINT_MAX_M / 1000} km off the trail, from OpenStreetMap, searched online for this route. Confirmed: a mapped drinking water point or tap. Likely: a place that usually has a tap. Possible: a tap is not certain, or a spring that may be dry. Hover a confidence for details.`
                  : `Springs, taps and drinking water up to ${WATER_POINT_MAX_M / 1000} km off the trail, from OpenStreetMap.`}{' '}
                The filters also apply to the map and the graph. Click a row to show the point on the map and the elevation graph; click again to clear. Check locally that they flow.
              </Note>
      </Section>
      <Section title="Resupply Along the Trail" className={`${CARD} mt-4`}>
        {resupply.status === 'loading' && <p>Loading shops, cafés and villages…</p>}
        {resupply.status === 'error' && (
          <p>
            {online ? 'Resupply points could not be loaded: all OpenStreetMap servers are busy. The app tries again by itself.' : `${offlineText()} Resupply points are loaded when you are connected again.`}{' '}
            {online && <button type="button" className="text-sky-700 underline" onClick={() => { setResupplyCache(null); setResupplyTry((n) => n + 1); }}>Try again</button>}
          </p>
        )}
        {resupply.status === 'ok' && resupply.points.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3 text-sm">
            {RESUPPLY_GROUPS.map(([g, c]) => (
              <label key={g} className="flex items-center gap-1">
                <input
                  type="checkbox"
                  disabled={readOnly}
                  checked={!rsHiddenGroups.includes(g)}
                  onChange={(e) => changeFilter('rsHiddenGroups', e.target.checked ? rsHiddenGroups.filter((x) => x !== g) : [...rsHiddenGroups, g])}
                />
                <span className="inline-block w-2.5 h-2.5 rotate-45" style={{ background: c }} />
                {g} ({resupply.points.filter((r) => r.group === g).length})
              </label>
            ))}
            {gradedResupply && confidenceOfResupply}
            <span className="text-gray-600">{shownResupply.length} shown</span>
          </div>
        )}
        {resupply.status === 'ok' && resupply.cachedAt && (
          <p className="text-xs text-slate-500 mb-2">
            Saved with this plan on {new Date(resupply.cachedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}.{' '}
            <button type="button" className="text-sky-700 underline" onClick={() => { setResupplyCache(null); setResupplyTry((n) => n + 1); }}>Load again</button>
          </p>
        )}
        {resupply.status === 'ok' && shownResupply.length === 0 && (
          <p>{resupply.points.length === 0 ? 'No shops, cafés, fuel stations or villages found near the trail.' : 'None match the filters.'}</p>
        )}
        {resupply.status === 'ok' && shownResupply.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm whitespace-nowrap [&_td]:pr-3 [&_th]:pr-3">
              <thead>
                <tr className="text-left">
                  <th className="font-semibold">At km</th>
                  {multiDay && <th className="font-semibold">Day</th>}
                  <th className="font-semibold">Type</th>
                  <th className="font-semibold">Name</th>
                  {gradedResupply && <th className="font-semibold">Confidence</th>}
                  <th className="font-semibold">Opening hours</th>
                  <th className="font-semibold text-right">Off trail</th>
                </tr>
              </thead>
              <tbody>
                {shownResupply.map((r) => (
                  <tr
                    key={r.id}
                    className={`border-t cursor-pointer hover:bg-orange-50 ${selectedWater?.id === r.id ? 'bg-orange-100 font-medium' : ''}`}
                    onClick={() => pickWater(r.id)}
                    aria-selected={selectedWater?.id === r.id}
                  >
                    <td>{r.atKm.toFixed(1)}</td>
                    {multiDay && <td>{weatherDays.find((d, i) => r.atKm >= d.fromKm && (i === weatherDays.length - 1 || r.atKm < d.toKm))?.day ?? '–'}</td>}
                    <td><span className="inline-block w-2 h-2 mr-1.5 rotate-45" style={{ background: r.color }} />{r.type}</td>
                    <td>{r.name || '–'}</td>
                    {gradedResupply && <td title={r.note}>{CONFIDENCE_LABEL[r.confidence]}</td>}
                    <td className="whitespace-normal min-w-[10rem] text-slate-600">{resupplyHours(r) || '–'}</td>
                    <td className="text-right">{Math.round(r.offTrailM)} m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Note>
          {`Shops, cafés, restaurants and fuel stations up to ${RESUPPLY_MAX_M / 1000} km off the trail, and villages and towns up to ${PLACE_MAX_M / 1000} km, from OpenStreetMap, searched online for this route.${gradedResupply ? ' Confirmed: a mapped food shop. Likely: usually sells food or drinks. Possible: food not certain. Hover a confidence for details.' : ''}`}{' '}
          Opening hours are as mapped; check them before relying on a shop. Click a row to show it on the map and the elevation graph.
        </Note>
      </Section>
        </>
      )}
    </div>
  );

  // ---------- Plan report for print / PDF (#34) ----------
  const reportSections = [...keySections.climbs, ...keySections.descents].sort((a, b) => a.fromKm - b.fromKm);
  const reportNamed = namedSections(reportSections.map((x) => ({ ...x, from: x.fromKm, to: x.toKm })), (s?.totalDistance ?? 0) * 0.04);
  const reportWeather = dayWeather.status === 'ok' ? dayWeather.days : [];
  const listDate = (cache) => `OpenStreetMap${cache ? `, ${new Date(cache.fetchedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}` : ''}`;
  const planModeText = planMode === 'km' ? `By max ${dayKm} km per day`
    : planMode === 'hours' ? `By max ${dayHours} hiking hours per day`
      : `From morning to evening (next days start at ${morningStart === 'sunrise' ? 'sunrise' : morningStart}, stop ${stopBeforeSunset} min before sunset)`;
  // The browser names the PDF after the page title, so the title is the chosen file name while printing (#63)
  const printReport = () => {
    const old = document.title;
    document.title = safeFileName(pdfName || defaultExportName).replace(/\.pdf$/i, '');
    const restore = () => { document.title = old; window.removeEventListener('afterprint', restore); };
    window.addEventListener('afterprint', restore);
    window.print();
    setTimeout(restore, 5000);
  };
  const reportView = s && timing && (
    <div className="bg-slate-100 print:bg-white min-h-screen">
      <div className="no-print sticky top-0 z-[1500] bg-white border-b border-slate-200">
        <div className="max-w-[210mm] mx-auto px-3 h-14 flex items-center justify-between gap-2">
          <button type="button" className={BTN_SECONDARY} onClick={() => setShowReport(null)}>← Back</button>
          <label className="flex-1 max-w-sm flex items-center gap-1 text-sm">
            <span className="hidden sm:inline text-slate-600 shrink-0">File name</span>
            <input className={INPUT + ' !py-1.5'} value={pdfName || defaultExportName} onChange={(e) => setPdfName(e.target.value)} aria-label="PDF file name" />
            <span className="text-slate-500">.pdf</span>
          </label>
          <button type="button" data-help="report" className={BTN_PRIMARY} onClick={printReport} title='Choose "Save as PDF" as the printer'>Save as PDF</button>
        </div>
      </div>
      <article id="plan-report" className="report max-w-[210mm] mx-auto bg-white shadow print:shadow-none p-[10mm] print:p-[12mm] my-4 print:my-0 text-[12px] leading-snug text-slate-800">
        <header className="flex items-start justify-between gap-4 border-b-2 border-emerald-600 pb-3">
          <div>
            <p className="text-emerald-700 font-semibold text-sm">Hike Planner · Hike plan</p>
            <h1 className="text-2xl font-bold text-slate-900">{trailName}</h1>
            <p className="text-slate-600">
              {timing.start ? formatDateTime(timing.start) : ''}{finishAt && ` → ${formatDateTime(finishAt)}`}
            </p>
          </div>
          <div className="text-right text-xs text-slate-500">
            <div>Made {formatDateTime(showReport ?? timing.start)}</div>
            <div>{fileName}</div>
          </div>
        </header>

        <section className="report-section mt-4">
          <div className="grid grid-cols-4 gap-2">
            {[
              ['Distance', `${s.totalDistance.toFixed(1)} km`],
              ['Ascent / descent', `${Math.round(s.totalAscent)} / ${Math.round(s.totalDescent)} m`],
              ['Days', `${effectiveDays} (${effectiveDays - 1} ${effectiveDays - 1 === 1 ? 'night' : 'nights'})`],
              ['Total hiking time', formatDuration(timing.minutes)],
              ['Difficulty', rating.level],
              ['Average moving speed', `${timing.packSpeed.toFixed(1)} km/h`],
              ['Water per person', waterL(water.perPerson)],
              ...(countries.status === 'ok' && countries.list.length ? [[countries.list.length > 1 ? 'Countries' : 'Country', countries.list.map((c) => c.name).join(' → ')]] : []),
            ].map(([k, v]) => (
              <div key={k} className="rounded-lg bg-slate-50 border border-slate-200 px-2 py-1.5">
                <div className="text-[10px] uppercase tracking-wide text-slate-500">{k}</div>
                <div className="font-semibold text-slate-900">{v}</div>
              </div>
            ))}
          </div>
          <p className="mt-2 text-slate-600">{rating.level}{rating.split && ` · ${rating.split}`}. {effortNote}.</p>
        </section>

        <section className="report-section mt-4">
          <h2 className="report-h2">Trail</h2>
          <table className="report-table">
            <tbody>
              <tr><td>Total distance</td><td>{s.totalDistance.toFixed(2)} km</td><td>Starting elevation</td><td>{Math.round(data[0].elevation)} m</td></tr>
              <tr><td>Total ascent</td><td>{Math.round(s.totalAscent)} m</td><td>Max elevation</td><td>{Math.round(s.maxElevation)} m</td></tr>
              <tr><td>Total descent</td><td>{Math.round(s.totalDescent)} m</td><td>Min elevation</td><td>{Math.round(s.minElevation)} m</td></tr>
              <tr><td>Max ascent slope</td><td>{s.maxAscentSlope.toFixed(1)} %</td><td>Elevation range</td><td>{Math.round(s.elevationRange)} m</td></tr>
              <tr><td>Max descent slope</td><td>{s.maxDescentSlope.toFixed(1)} %</td><td>Average slope</td><td>{s.averageSlope.toFixed(1)} %</td></tr>
              <tr><td>Moving time</td><td>{formatDuration(timing.movingMinutes)}</td><td>Break time</td><td>{formatDuration(timing.breakMinutes)}</td></tr>
            </tbody>
          </table>
        </section>

        <section className="report-section mt-4">
          <h2 className="report-h2">Elevation profile</h2>
          <LineChart width={700} height={200} data={data} margin={{ top: 10, right: 10, left: 0, bottom: 5 }}>
            <CartesianGrid strokeDasharray="3 3" />
            <XAxis dataKey="distance" type="number" domain={[0, 'dataMax']} tickFormatter={(v) => v.toFixed(0)} tick={{ fontSize: 10 }} unit=" km" />
            <YAxis tick={{ fontSize: 10 }} width={45} unit=" m" domain={[Math.floor(s.minElevation / 50) * 50, Math.ceil(s.maxElevation / 50) * 50]} />
            {map && (
              <defs>
                <linearGradient id="reportSlopeGradient" x1="0" y1="0" x2="1" y2="0">
                  {map.gradientStops.map((stop, i) => <stop key={i} offset={stop.offset} stopColor={stop.color} />)}
                </linearGradient>
              </defs>
            )}
            {multiDay && weatherDays.map((d) => (
              <ReferenceArea key={`rday-${d.day}`} x1={d.fromKm} x2={d.toKm} fill={dayColor(d.day)} fillOpacity={0.08}
                label={{ value: `Day ${d.day}`, position: 'insideBottomLeft', fontSize: 10, fill: dayColor(d.day) }} />
            ))}
            {reportSections.map((x) => (
              <ReferenceArea key={`rsec-${x.id}`} x1={x.fromKm} x2={x.toKm} fill={SECTION_COLOR[x.kind]} fillOpacity={0.1} label={reportNamed.has(x.id) ? { value: x.id, position: 'insideTop', fontSize: 10 } : undefined} />
            ))}
            <Line type="monotone" dataKey="elevation" stroke={map ? 'url(#reportSlopeGradient)' : '#475569'} strokeWidth={2} dot={false} isAnimationActive={false} />
            {shownWaterPoints.map((wp) => data[wp.atIndex] && (
              <ReferenceDot key={`rwp-${wp.id}`} x={wp.atKm} y={data[wp.atIndex].elevation} r={3.5} fill={waterColor(wp)} stroke="#fff" />
            ))}
            {shownResupply.map((rs) => data[rs.atIndex] && (
              <ReferenceDot key={`rrs-${rs.id}`} x={rs.atKm} y={data[rs.atIndex].elevation} r={3}
                shape={(pr) => <rect x={pr.cx - 3} y={pr.cy - 3} width={6} height={6} fill={rs.color} stroke="#fff" strokeWidth={1} transform={`rotate(45 ${pr.cx} ${pr.cy})`} />} />
            ))}
          </LineChart>
        </section>

        {map && (
          <section className="report-section mt-4">
            <h2 className="report-h2">Map</h2>
            <div className="h-[95mm] w-full border border-slate-300 rounded overflow-hidden isolate">
              <MapContainer bounds={map.bounds} className="h-full w-full" zoomControl={false} scrollWheelZoom={false}>
                <TileLayer
                  url="https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png"
                  maxZoom={17}
                  attribution='&copy; OpenStreetMap contributors, SRTM | &copy; OpenTopoMap (CC-BY-SA)'
                />
                {multiDay && weatherDays.map((d) => (
                  <Polyline key={`rband-${d.day}`} positions={data.slice(d.fromIndex, d.toIndex + 1).map((p) => [p.lat, p.lon])} pathOptions={{ color: dayColor(d.day), weight: 10, opacity: 0.4 }} />
                ))}
                {map.lines.map((line, i) => <Polyline key={i} positions={line.positions} pathOptions={{ color: line.color, weight: 4, opacity: 0.9 }} />)}
                {drawnRoute && <HandMarks route={drawnRoute} kinds={DRAWN_KIND} />}
                {shownWaterPoints.map((wp) => (
                  <CircleMarker key={`rmwp-${wp.id}`} center={[wp.lat, wp.lon]} radius={5} pathOptions={{ color: '#fff', weight: 2, fillColor: waterColor(wp), fillOpacity: 1 }} />
                ))}
                {shownResupply.map((rs) => (
                  <Marker key={`rmrs-${rs.id}`} position={[rs.lat, rs.lon]} icon={diamondIcon(rs.color)} />
                ))}
                {multiDay && weatherDays.map((d) => data[d.fromIndex] && (
                  <Marker key={`rds-${d.day}`} position={[data[d.fromIndex].lat, data[d.fromIndex].lon]} icon={badgeIcon(d.day, dayColor(d.day))} />
                ))}
                {reportSections.map((x) => data[x.fromIndex] && (
                  <Marker key={`rms-${x.id}`} position={[data[x.fromIndex].lat, data[x.fromIndex].lon]} icon={badgeIcon(x.id, SECTION_COLOR[x.kind], 24)} />
                ))}
                <ScaleControl position="bottomleft" metric imperial={false} />
                <FitBounds bounds={map.bounds} />
              </MapContainer>
            </div>
            <p className="text-[10px] text-slate-500 mt-1">Trail coloured by slope (green &lt; 5 %, yellow 5–15 %, orange 15–30 %, red &gt; 30 %). Numbered badges: start of each day. C/D: key climbs and descents. Dots: water points. Diamonds: resupply points.</p>
          </section>
        )}

        <section className="report-section mt-4">
          <h2 className="report-h2">Day by day</h2>
          <table className="report-table report-grid report-days">
            <thead>
              <tr><th>Day</th><th>km</th><th>Dist.</th><th>↑ / ↓ m</th><th>Time</th><th>Start–finish</th><th>Sun up / down</th><th>High / low</th><th>Rain</th><th>Climbs</th><th>Water</th><th>Water pts</th><th>Resupply pts</th></tr>
            </thead>
            <tbody>
              {weatherDays.map((d, i) => {
                const wx = reportWeather.find((x) => x.day === d.day);
                const sm = wx && !wx.error ? wx.summary : null;
                const dl = daylight[i];
                const secs = reportSections.filter((x) => x.day === d.day).map((x) => x.id).join(' ');
                const dark = darkness(dl).map((x) => x.short).join(', ');
                const heatLevel = heatDays.find((h) => h.day === d.day)?.heat.level;
                return (
                  <tr key={d.day}>
                    <td><strong>{d.day}</strong><span className="block text-slate-500">{d.start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</span></td>
                    <td>{d.fromKm.toFixed(1)}–{d.toKm.toFixed(1)}</td>
                    <td>{d.distance.toFixed(1)}</td>
                    <td>{Math.round(d.ascent)} / {Math.round(d.descent)}</td>
                    <td>{shortDuration(hoursToMinutes(d.hours))}</td>
                    <td>{clock(d.start)}–<span className="block">{clock(computeFinish(d.start, d.hours))}</span>{dark && <span className="block text-red-700">🌙 {dark}</span>}</td>
                    <td>{dl?.sunrise ? clock(dl.sunrise) : '–'}<span className="block">{dl?.sunset ? clock(dl.sunset) : '–'}</span></td>
                    <td>{sm ? `${fmt(sm.maxTemp)}° / ${fmt(sm.minTemp)}°` : '–'}{heatLevel && <span className="block text-orange-700">☀ {heatLevel.label}</span>}</td>
                    <td>{sm ? `${fmt(sm.rainChance)} % · ${fmt(sm.precip, 1)} mm` : '–'}</td>
                    <td>{secs || '–'}</td>
                    <td>{dayWater[i] ? `${waterL(dayWater[i].perPerson)}` : '–'}</td>
                    <td>{waterPoints.status === 'ok' ? waterPointsOnDay(d, i).length : '–'}</td>
                    <td>{resupply.status === 'ok' ? resupplyOnDay(d, i).length : '–'}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {dayPlan.startMoved && <p className="mt-1 text-amber-800">The start is too close to sunset, so hiking begins the next morning.</p>}
        </section>

        <section className="report-section mt-4">
          <h2 className="report-h2">Weather</h2>
          {reportWeather.length === 0 ? <p className="text-slate-500">Weather was not loaded.</p> : (
            <table className="report-table report-grid">
              <thead><tr><th>Day</th><th>Weather</th><th>Temperature</th><th>Rain</th><th>Wind / gusts</th><th>Warnings</th></tr></thead>
              <tbody>
                {reportWeather.map((d) => (
                  <tr key={d.day}>
                    <td><strong>{d.day}</strong> {d.start.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}</td>
                    {d.error ? <td colSpan={5}>Not available</td> : (
                      <>
                        <td>{describeCode(d.summary.code).symbol} {describeCode(d.summary.code).label}{d.weather.source === 'history' && ' (typical)'}</td>
                        <td>{fmt(d.summary.minTemp)} to {fmt(d.summary.maxTemp)} °C</td>
                        <td>{fmt(d.summary.rainChance)} % · {fmt(d.summary.precip, 1)} mm</td>
                        <td>{fmt(d.summary.wind)} / {fmt(d.summary.gust)} km/h</td>
                        <td className="text-red-700 whitespace-normal">{d.summary.warnings.join(' ') || '–'}</td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p className="text-[10px] text-slate-500 mt-1">For the hiking hours, from Open-Meteo{oldestWeather(reportWeather) > 0 && oldestWeather(reportWeather) < Infinity && `, loaded ${loadedText(oldestWeather(reportWeather))}`}. Warnings are worked out from the forecast, not official alerts.</p>
        </section>

        <section className="report-section mt-4">
          <h2 className="report-h2">Water</h2>
          <div className="grid grid-cols-2 gap-4">
            <table className="report-table report-grid">
              <thead><tr><th>Day</th><th>Per person</th></tr></thead>
              <tbody>
                {weatherDays.map((d, i) => dayWater[i] && (
                  <tr key={d.day}>
                    <td>{d.start.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'short' })}</td>
                    <td>{waterL(dayWater[i].perPerson)}</td>
                  </tr>
                ))}
                <tr className="font-semibold"><td>Total</td><td>{waterL(water.perPerson)}</td></tr>
              </tbody>
            </table>
            <div>
              <p className="font-semibold">Water pts along the trail</p>
              {waterPoints.status !== 'ok' ? <p className="text-slate-500">Not loaded.</p> : shownWaterPoints.length === 0 ? <p className="text-slate-500">None within the filters.</p> : (
                <ul>
                  {shownWaterPoints.slice(0, 25).map((wp) => (
                    <li key={wp.id}>km {wp.atKm.toFixed(1)}: {wp.type}{wp.name && ` (${wp.name})`}, {Math.round(wp.offTrailM)} m off trail{wp.confidence && `, ${wp.confidence}`}{wp.drinkable === false && ', not drinkable'}</li>
                  ))}
                  {shownWaterPoints.length > 25 && <li>… and {shownWaterPoints.length - 25} more</li>}
                </ul>
              )}
            </div>
          </div>
        </section>

        <section className="report-section mt-4">
          <h2 className="report-h2">Resupply pts</h2>
          {resupply.status !== 'ok' ? <p className="text-slate-500">Not loaded.</p> : shownResupply.length === 0 ? <p className="text-slate-500">None within the filters.</p> : (
            <table className="report-table report-grid">
              <thead><tr><th>km</th>{multiDay && <th>Day</th>}<th>Type</th><th>Name</th><th>Opening hours</th><th>Off trail</th></tr></thead>
              <tbody>
                {shownResupply.slice(0, 30).map((rs) => (
                  <tr key={rs.id}>
                    <td>{rs.atKm.toFixed(1)}</td>
                    {multiDay && <td>{weatherDays.find((d, i) => rs.atKm >= d.fromKm && (i === weatherDays.length - 1 || rs.atKm < d.toKm))?.day ?? '–'}</td>}
                    <td>{rs.type}{rs.confidence && ` (${rs.confidence})`}</td>
                    <td>{rs.name || '–'}</td>
                    <td className="whitespace-normal">{resupplyHours(rs) || '–'}</td>
                    <td>{Math.round(rs.offTrailM)} m</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {shownResupply.length > 30 && <p className="text-slate-500">… and {shownResupply.length - 30} more</p>}
        </section>

        {reportSections.length > 0 && (
          <section className="report-section mt-4">
            <h2 className="report-h2">Key climbs and descents</h2>
            <table className="report-table report-grid">
              <thead><tr><th></th>{multiDay && <th>Day</th>}<th>km</th><th>Length</th><th>Height</th><th>Average</th><th>Max</th></tr></thead>
              <tbody>
                {reportSections.map((x) => (
                  <tr key={x.id}>
                    <td><strong style={{ color: SECTION_COLOR[x.kind] }}>{x.id}</strong></td>
                    {multiDay && <td>{x.day}</td>}
                    <td>{x.fromKm.toFixed(1)}–{x.toKm.toFixed(1)}</td>
                    <td>{x.lengthKm.toFixed(1)} km</td>
                    <td>{x.kind === 'climb' ? '+' : '−'}{Math.round(Math.abs(x.heightM))} m</td>
                    <td>{Math.abs(x.avgSlope).toFixed(0)} %</td>
                    <td>{Math.abs(x.maxSlope).toFixed(0)} %</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        )}

        {recorded && (
          <section className="report-section mt-4">
            <h2 className="report-h2">Planned vs actual (recorded file)</h2>
            <table className="report-table report-grid">
              <thead><tr><th></th><th>Planned</th><th>Actual</th></tr></thead>
              <tbody>
                <tr><td>Moving speed</td><td>{timing.packSpeed.toFixed(1)} km/h</td><td>{recorded.movingKmh ? `${recorded.movingKmh.toFixed(1)} km/h` : '–'}</td></tr>
                <tr><td>Moving time</td><td>{formatDuration(timing.movingMinutes)}</td><td>{formatDuration(recorded.movingMinutes)}</td></tr>
                <tr><td>Break time</td><td>{formatDuration(timing.breakMinutes)}</td><td>{formatDuration(recorded.breakMinutes)}</td></tr>
                <tr><td>Total time</td><td>{formatDuration(timing.minutes)}</td><td>{formatDuration(recorded.minutes)}</td></tr>
              </tbody>
            </table>
          </section>
        )}

        <section className="report-section mt-4">
          {/* Without the body weight: the PDF is often passed on */}
          <h2 className="report-h2">Settings used</h2>
          <table className="report-table">
            <tbody>
              <tr><td>Planned start</td><td>{timing.start ? formatDateTime(timing.start) : '–'}</td><td>Plan mode</td><td>{planModeText}</td></tr>
              <tr><td>Moving speed</td><td>{movingSpeed.toFixed(1)} km/h</td><td>Next days start at</td><td>{morningStart === 'sunrise' ? 'Sunrise' : morningStart}</td></tr>
              <tr><td>On footpaths / dirt roads / paved ways</td><td>{waySpeeds.join(' / ')} %</td><td>Kinds of way</td><td>{waysNote ?? 'Not used'}</td></tr>
              <tr><td>Break minutes per km</td><td>{breakPerKm}</td><td>Stop before sunset</td><td>{stopBeforeSunset} min</td></tr>
              <tr><td>Break minutes per 100 m ascent</td><td>{breakPer100m}</td><td>Max hours / km per day</td><td>{dayHours} h / {dayKm} km</td></tr>
              <tr><td>Pack break min per moving hour per kg</td><td>{packBreakRate}</td><td>Extra water per 100 m ascent</td><td>{ascentMl} ml</td></tr>
              <tr><td>Pack weight</td><td>{packWeight} kg</td><td>Water per hour per person</td><td>{litresPerHour.toFixed(2)} L/h{ratesDiffer && ' on average, by the temperature of each day'}</td></tr>
              <tr><td>Hide springs</td><td>{hideSprings ? 'Yes' : 'No'}</td><td>Overnight water per person</td><td>{overnightLitres} L per night</td></tr>
              <tr><td>Direction</td><td>{reversed ? 'Reversed (end to start)' : 'As in the file'}</td><td>Water points from</td><td>{listDate(waterCache)}</td></tr>
              <tr><td>Plan starts at</td><td>{Number(startKm) > 0 ? `${Number(startKm).toFixed(1)} km along the trail` : 'The beginning of the trail'}</td><td>Resupply from</td><td>{listDate(resupplyCache)}</td></tr>
            </tbody>
          </table>
        </section>

        <footer className="mt-6 pt-2 border-t text-[10px] text-slate-500">
          Made with Hike Planner. Times, water and weather are estimates; check conditions and water sources locally before you go.
        </footer>
      </article>
    </div>
  );

  // ---------- One screen: the results, which are also the way to everything ----------
  const minutesText = (m) => (m < 60 ? `${Math.round(m)} min` : `${Math.floor(Math.round(m) / 60)} h ${pad2(Math.round(m) % 60)}`);
  const unitChange = (unit, digits, least) => (by) => (by >= least ? `${by.toFixed(digits)} ${unit}` : '');
  const okDays = dayWeather.status === 'ok' ? dayWeather.days.filter((d) => !d.error) : [];
  const temps = okDays.flatMap((d) => [d.summary.minTemp, d.summary.maxTemp]).filter(Number.isFinite);
  const rainChance = Math.max(-1, ...okDays.map((d) => d.summary.rainChance).filter(Number.isFinite));
  const daysWithout = (keep) => (waterPoints.status === 'ok' ? weatherDays.filter((d, i) => !waterPointsOnDay(d, i).some(keep)).map((d) => d.day) : []);
  const dryDays = daysWithout((wp) => wp.drinkable !== false);
  const unsureDays = daysWithout(SURE_WATER); // only a possible tap, such as a cemetery, or a spring
  const foodlessDays = multiDay ? dayLacks(resupply, () => true) : [];
  const where = (list) => (multiDay ? `on day ${list.join(', ')}` : 'along the trail');
  const darkDays = daylight.flatMap((dl) => darkness(dl).map((x) => x.text));
  const hotDays = heatDays.filter((h) => ['hot', 'very-hot'].includes(h.heat.level?.key));
  const weatherWarnings = [...okDays.flatMap((d) => d.summary.warnings), ...(hotDays.length ? ['Heat risk'] : [])];
  const climbCount = keySections.climbs.length;
  const tiles = [
    { id: 'route', label: 'Route', value: has ? `${s.totalDistance.toFixed(s.totalDistance < 100 ? 1 : 0)} km` : 'Plan', sub: has ? `↑ ${Math.round(s.totalAscent)} m` : 'a route',
      n: ready ? s.totalDistance : null, change: unitChange('km', 1, 0.05) },
    { id: 'time', label: 'Time', value: has ? minutesText(timing.minutes) : '–', sub: has && finishAt ? (effectiveDays > 1 ? `${wide ? '→ ' : ''}${finishAt.toLocaleDateString(undefined, { weekday: 'short' })} ${clock(finishAt)}` : `→ ${clock(finishAt)}`) : '',
      n: ready ? timing.minutes : null, change: (by) => (by >= 1 ? minutesText(by) : ''), warn: has ? (dayPlan.startMoved ? 'The start is too close to sunset, so hiking begins the next morning' : darkDays[0] ?? '') : '' },
    { id: 'days', label: 'Days', value: has ? `${effectiveDays} ${effectiveDays === 1 ? 'day' : 'days'}` : '–',
      sub: !has || !finishAt ? '' : effectiveDays > 1 ? `to ${finishAt.toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}` : daylight[0]?.sunset ? `${wide ? 'sunset' : '🌇'} ${clock(daylight[0].sunset)}` : '',
      n: ready ? effectiveDays : null, change: (by) => `${by} ${by === 1 ? 'day' : 'days'}`, warn: has && dayPlan.tooLong ? 'The trail needs more than 30 days at this pace' : '' },
    { id: 'climbs', label: 'Climbs', value: has ? rating.level : '–', sub: has ? `${climbCount} marked` : '' },
    { id: 'weather', label: 'Weather', value: !has ? '–' : temps.length ? `${Math.round(Math.min(...temps))}–${Math.round(Math.max(...temps))}°` : dayWeather.status === 'loading' ? '…' : '–',
      sub: has && okDays[0] ? `${describeCode(okDays[0].summary.code).symbol}${rainChance >= 0 ? ` ${Math.round(rainChance)} %` : ''}` : '', warn: has ? weatherWarnings[0] ?? dayOldWeather(dayWeather) : '' },
    { id: 'water', label: 'Water', value: has ? waterL(water.perPerson) : '–', sub: !has ? '' : waterPoints.status === 'ok' ? `${shownWaterPoints.length} ${shownWaterPoints.length === 1 ? 'point' : 'points'}` : waterPoints.status === 'loading' ? '…' : '',
      n: ready ? water.perPerson : null, change: unitChange('L', 1, 0.05), warn: !has ? '' : dryDays.length ? `No water points ${where(dryDays)}` : foodlessDays.length ? `No shop or village near the route ${where(foodlessDays)}` : unsureDays.length ? `Only possible water points ${where(unsureDays)}` : '' },
  ];
  const tileBar = (
    <nav data-help="results" aria-label="Results and settings" className={`flex min-w-0 flex-1 ${wide ? 'gap-1.5' : 'gap-[3px]'} ${wide ? 'justify-center' : ''}`}>
      {tiles.map(({ id, ...x }) => <Tile key={id} {...x} wide={wide} dim={has && !ready} open={tile === id && !comparing} onPress={() => pressTile(id)} />)}
    </nav>
  );
  const panels = {
    plans: ['Plans', plansPanel], route: ['Route', <div key="route" ref={setRouteSlot} />], time: ['Time and start', timePanel], days: ['Days', daysPanel],
    climbs: ['Climbs and difficulty', climbsPanel], weather: ['Weather', weatherPanel], water: ['Water and resupply', waterPanel], ontrail: ['On trail', onTrailPanel],
  };
  const [panelTitle, panelBody] = panels[tile] ?? [];
  const panel = tile && panelBody && (
    <Panel title={panelTitle} panelKey={tile} wide={wide} big={bigPanel} onBig={setBigPanel} onClose={() => openTile(null)}>
      {['time', 'days'].includes(tile) && dayPlan.startMoved && <p className="mb-2 text-sm text-amber-800">The start is too close to sunset, so hiking begins the next morning.</p>}
      {!online && has && ['weather', 'water'].includes(tile) && <p className="mb-2 text-sm text-amber-800">Offline: this is the data saved with the plan.</p>}
      {panelBody}
    </Panel>
  );
  const compareReady = ticked.length ? ticked.length > 1 && !loading : canCompare;
  // Plans ticked in Plans come first, then the routes found. Green, when two or three are chosen: press here next
  const compareCount = ticked.length || (canCompare ? picked : 0);
  const compareNow = compareReady && compareCount > 1;
  const compareText = ticked.length === 1 ? 'Tick one or two more plans to compare' : ticked.length ? `Compare the ${ticked.length} plans you ticked` : compareNow ? `Compare the ${picked} routes` : 'Compare routes';
  const headButton = 'relative flex h-10 shrink-0 items-center justify-center gap-1 rounded-lg border px-2 text-sm font-medium';
  const [headOn, headOff] = ['border-emerald-600 bg-emerald-600 text-white', 'border-slate-400 bg-white text-slate-700 hover:bg-slate-100'];
  const keptOffline = shownPlan ? offline.areas[shownPlan.id] : null;
  const offlineText = keptOffline?.done ? `Available offline${keptOffline.missing?.length ? `, except ${keptOffline.missing.join(', ')}` : ''}. ` : '';
  const help = <HelpTips tips={helpTips} screen={{ tile, has, comparing, touch: !HAS_MOUSE, byItself }} paused={loading} turned={landscape === 'rotated' && !showReport} />;
  if (showReport && has && reportView) return <>{reportView}{help}</>;
  return (
    <div ref={rootRef} className={`one-screen fixed inset-0 flex flex-col overflow-hidden bg-slate-50 text-slate-800 ${wide ? '' : 'narrow'} ${landscape === 'rotated' ? 'force-landscape' : ''}`}
      onDragOver={handleDragOver} onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }} onDrop={handleDrop}>
      <header className={`relative z-[1500] shrink-0 items-center gap-1 border-b border-slate-200 bg-white px-1.5 ${full ? 'hidden' : 'flex'} ${wide ? 'h-16' : 'h-12'}`}>
        <h1 className="sr-only">Hike Planner</h1>
        <button type="button" data-help="bar-plans" aria-pressed={tile === 'plans' && !comparing} onClick={() => pressTile('plans')} title="Your plans, open a file, or plan a new hike"
          className={`${headButton} ${tile === 'plans' && !comparing ? headOn : headOff}`}>
          <svg viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 20l6-11 4 6 3-4 5 9z" /></svg>
          Plans
        </button>
        <div className={`flex min-w-0 items-center ${wide ? 'w-44 shrink' : 'flex-1'}`}>
          {has && <button type="button" data-help="bar-name" className="min-w-0 truncate px-1 text-left text-sm font-semibold text-slate-900 hover:text-emerald-700" title={`${trailName}: show the route`} onClick={() => openTile('route')}>{trailName}</button>}
          {has && shownPlan && ready && (
            <button type="button" data-help="bar-save" className={`flex h-9 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-slate-100 ${shownPlan.saved ? 'text-emerald-600' : 'text-slate-500'}`}
              aria-pressed={shownPlan.saved} aria-label={`${offlineText}${shownPlan.saved ? 'Saved. Move back to Recent' : 'Save this plan'}`} onClick={() => keepPlan(shownPlan.id, !shownPlan.saved)}
              title={`${offlineText}${shownPlan.saved ? 'In your Saved list. Press to move it back to Recent' : 'Recent plans are replaced by newer ones. Press to keep this plan in Saved'}`}>
              <Bookmark filled={shownPlan.saved} offline={Boolean(offlineText)} />
            </button>
          )}
        </div>
        {wide && tileBar}
        <div className={`flex shrink-0 items-center ${wide ? 'gap-1' : ''}`}>
          <OfflineSign />
          <button type="button" data-help="bar-compare" disabled={!compareReady && !comparing} aria-pressed={comparing}
            onClick={() => { if (comparing) setComparing(false); else if (ticked.length) comparePlans(); else plannerRef.current?.goOn('compare'); }}
            title={compareText} aria-label={compareCount ? `Compare (${compareCount})` : 'Compare'}
            className={`${headButton} ${comparing || compareNow ? headOn : compareReady ? headOff : 'border-slate-300 text-slate-400'}`}>
            <CompareIcon />{compareCount > 0 && <span>({compareCount})</span>}
          </button>
          {has && (
            <button
                type="button"
                data-help="bar-ontrail"
                aria-pressed={gps !== null}
                onClick={() => { if (gps) { stopOnTrail(); if (tile === 'ontrail') openTile(null); } else { startOnTrail(); openTile('ontrail'); } }}
                className={`relative ${online ? 'w-10' : 'w-8 min-[410px]:w-10'} h-10 flex items-center justify-center rounded-lg ${gps ? 'bg-red-50' : 'hover:bg-slate-100'}`}
                title={gps ? 'Stop following the plan on the trail' : 'On trail: your position, ahead of or behind the plan, the day\'s end and the next water'}
                aria-label={gps ? 'Stop on trail' : 'On trail'}
              >
                {gps && <span className="absolute inset-1.5 rounded-full bg-red-400/30 animate-ping" aria-hidden="true" />}
                <svg viewBox="0 0 24 24" className="relative w-7 h-7 text-red-600" aria-hidden="true">
                  <path d="M12 1.5a7.5 7.5 0 0 0-7.5 7.5c0 5.6 7.5 13.5 7.5 13.5s7.5-7.9 7.5-13.5A7.5 7.5 0 0 0 12 1.5z"
                    fill={gps ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" />
                  <circle cx="12" cy="9" r="2.8" fill={gps ? 'var(--color-white)' : 'currentColor'} />
                </svg>
              </button>
          )}
          {/* Menu: the actions that are rarely used, landscape view and dark mode */}
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                data-help="bar-menu"
                onClick={() => setMenuOpen((o) => !o)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                aria-label={syncAlert ? 'Menu: the sync between devices needs attention' : 'Menu'}
                title={syncAlert ? 'Menu: the sync between devices needs attention' : 'Menu'}
                className={`relative ${online ? 'w-10' : 'w-8 min-[410px]:w-10'} h-10 flex items-center justify-center rounded-lg text-slate-700 ${menuOpen ? 'bg-slate-100' : 'hover:bg-slate-100'}`}
              >
                <svg viewBox="0 0 24 24" className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M4 6h16M4 12h16M4 18h16" />
                </svg>
                {syncAlert && <span className="absolute right-1 top-1 h-3 w-3 rounded-full border-2 border-white bg-amber-500" aria-hidden="true" />}
              </button>
              {menuOpen && (
                <div role="menu" className="absolute right-0 top-full mt-1 w-64 overflow-y-auto rounded-xl border border-slate-200 bg-white shadow-lg py-1 text-sm z-[1600]" style={{ maxHeight: box.h - (wide ? 76 : 60) }}>
                  <MenuItem help="menu-params" icon="params" disabled={!analysis} onClick={() => { setMenuOpen(false); setShowParams(true); }}>Hike Plan Parameters</MenuItem>
                  {!has && comparing && compareRoutes?.b && <ShareEntries choose={(go) => { setMenuOpen(false); go(); }} onCompare={() => setComparePdf(new Date())} />}
                  {has && (
                    <>
                      <ShareEntries choose={(go) => { setMenuOpen(false); go(); }} onPlan={openShare}
                        onGpx={() => setExportName({ kind: 'gpx', name: defaultExportName })} onPdf={() => setShowReport(new Date())} onGarmin={garminKey ? () => setGarminSend(true) : null}
                        onCompare={comparing && compareRoutes?.b ? () => setComparePdf(new Date()) : null} />
                      {ready && shownPlan && <div data-help="menu-offline"><OfflineButton plan={shownPlan} offline={offline} online={online} onDrop={dropOffline} onUpdate={refreshData} menuRow={MENU_ROW} icon={<MenuIcon name="offline" />} className="px-3 py-2" /></div>}
                    </>
                  )}
                  <div className="my-1 border-t border-slate-200" role="separator" />
                  <MenuItem help="menu-data" icon="data" onClick={() => { setMenuOpen(false); openData(true); }} title="Sync between devices, backup, and deleting plans or parameter sets">
                    Your data
                    <span className={`block text-xs ${syncAlert ? 'font-medium text-amber-800' : 'text-slate-500'}`}>{syncAlert ? 'The sync needs attention' : SYNC_ADDRESS ? 'Sync, backup, delete' : 'Backup, delete'}</span>
                  </MenuItem>
                  <div className="my-1 border-t border-slate-200" role="separator" />
                  <MenuItem help="menu-landscape" icon="landscape" checked={landscape !== null} onClick={() => { setMenuOpen(false); toggleLandscape(); }}
                    title="Turn the screen sideways, for the elevation profile and the map">Landscape view</MenuItem>
                  <MenuItem help="menu-dark" icon="dark" checked={dark} onClick={toggleDark}>Dark mode</MenuItem>
                  <MenuItem help="menu-help" icon="help" checked={helpTips.on} onClick={() => { setMenuOpen(false); helpTips.toggle(); }} title="Explains every part of the app once. Off and on again starts from the beginning">Show help tooltips</MenuItem>
                  <div className="my-1 border-t border-slate-200" role="separator" />
                  <MenuItem help="menu-about" icon="about" onClick={() => { setMenuOpen(false); setShowAbout(true); }}>About<span className="block text-xs text-slate-500">{VERSION_TEXT}</span></MenuItem>
                </div>
              )}
            </div>
        </div>
      </header>
      {readOnly && has && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-1.5 text-sm text-sky-900" title="You can look at everything, but not change the settings">
          <span className="flex-1"><strong>Shared plan</strong>, read only</span>
          {ownCopyButton}
        </div>
      )}
      {sync.waiting.includes(loadedId) && (
        <div role="status" className="flex shrink-0 flex-wrap items-center gap-2 border-b border-sky-200 bg-sky-50 px-3 py-2 text-sm text-sky-900">
          <span className="min-w-48 flex-1 break-words">“{trailName}” was changed on another device.</span>
          <button type="button" className="rounded-lg border border-sky-300 bg-white px-3 py-1.5 font-medium" disabled={sync.busy || loading} onClick={openNewer}>Open the newer version</button>
        </div>
      )}
      <main className={`relative flex min-h-0 flex-1 ${wide ? '' : 'flex-col'}`}>
        {wide && panel}
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          <div className="relative flex-1" style={{ minHeight: LEAST_MAP }}>
            <PlanHike
            key={session.key ?? session.id}
            session={session}
            prepared={Boolean(session.loaded && shownPlan && offline.areas[shownPlan.id]?.paths)}
            current={current?.id === session.id ? current.route : null}
            currentName={trailName}
            recorded={Boolean(session.loaded && current?.id === session.id && recorded)}
            heightsFound={Boolean(session.loaded && foundHeights)}
            note={readOnly && session.loaded && (
              <p className="mb-3 rounded-xl bg-sky-50 border border-sky-200 text-sky-900 text-sm px-3 py-2">
                <strong>Shared plan, read only.</strong> If you change the route here, it becomes a new plan of your own; the shared plan stays as it is.
                <span className="mt-2 block">{ownCopyButton}</span>
              </p>
            )}
            pace={{ movingSpeed, packWeight, bodyWeight, packSlowdown, breakPerKm, breakPer100m, packBreakRate, waySpeeds }}
            ways={fileWays}
            startDateTime={startDateTime}
            onStartDateTime={setStartDateTime}
            stopBeforeSunset={stopBeforeSunset}
            times={QUARTER_TIMES}
            baseLayer={baseLayer}
            onBaseLayer={(name) => changeFilter('baseLayer', name)}
            online={online}
            ref={plannerRef}
            onShown={onShown}
            covered={comparing}
            onRoutes={setMapRoutes}
            onShowRoutes={() => openTile('route')}
            onPlanner={(planner) => { if (!readOnly) setCurrent((c) => (c?.planner && c.planner.result.routes !== planner.result.routes && c.route === planner.result.routes[planner.chosen] ? { ...c, planner } : c)); }}
            onOpen={takeRoute}
            onRename={(name) => { if (!readOnly) setTrailName(name); }}
            slot={tile === 'route' ? routeSlot : null}
            editing={editRoute}
            onEditing={(on) => {
              // On a phone the map gets the whole screen while the route is changed
              if (full) { if (!on && openedTile === 'route') setTile(null); } else if (on) openTile(wide ? 'route' : null); else if (tile === 'route') openTile(null);
              setEditRoute(on);
            }}
            ready={ready}
            full={full}
            onFull={setFull}
            onWhole={has ? showWhole : null}
            trail={trailToMeasure}
            trailRange={profZoom}
            onMeasure={setMeasured}
            offlineButton={ready && shownPlan && <OfflineButton plan={shownPlan} offline={offline} online={online} onDrop={dropOffline} onUpdate={refreshData} />}
            overlays={mapOverlays}
            layers={mapLayers}
            legend={ready && map ? mapLegend : null}
            switches={extraSwitches}
            onSave={saveRoute}
            onCompare={compareFound}
          />
          </div>
          {playBar}
          {profileStrip}
        </div>
        {!wide && panel}
        {/* Reading a file, or why that did not work: over the map, whatever is open */}
        {(loading || error) && (
          <div role={error ? 'alert' : 'status'} className="absolute inset-x-3 top-14 z-[1300] mx-auto flex max-w-md items-center gap-3 rounded-2xl border border-slate-300 bg-white px-4 py-3 text-sm shadow-lg">
            {loading ? <><span className="inline-block h-5 w-5 shrink-0 animate-spin rounded-full border-2 border-emerald-600 border-r-transparent" />Reading the trail…</>
              : <><span className="flex-1 text-red-700">{error}</span><button type="button" className="shrink-0 underline" onClick={() => setError('')}>Close</button></>}
          </div>
        )}
        {dragOver && <div className="pointer-events-none absolute inset-2 z-[1400] flex items-center justify-center rounded-2xl border-4 border-dashed border-emerald-600 bg-white/80 text-lg font-semibold text-emerald-800">Drop the GPX or FIT file here</div>}
        {comparing && stepCompare && <div className="absolute inset-0 z-[1200] overflow-y-auto overscroll-contain bg-slate-50 px-3 py-4"><div className="mx-auto max-w-6xl">{stepCompare}</div></div>}
      </main>
      {/* On the trail with the panel closed: the one line that matters while walking */}
      {gps && tile !== 'ontrail' && (
        <button type="button" onClick={() => openTile('ontrail')} className="relative z-[1100] flex shrink-0 items-center justify-center gap-x-3 truncate border-t border-red-200 bg-red-50 px-3 py-1.5 text-sm text-red-900">
          {gps.status === 'waiting' ? 'Finding your position…' : gps.status === 'error' ? 'Your position was not found' : !onTrailInfo ? `${fmtKm(gps.offM / 1000)} from the trail` : (
            <>
              <strong>{onTrailInfo.notStarted || onTrailInfo.beforeDayStart ? 'Not started' : Math.abs(onTrailInfo.aheadMin) < 5 ? 'On time' : `${fmtMin(Math.abs(onTrailInfo.aheadMin))} ${onTrailInfo.aheadMin > 0 ? 'ahead' : 'behind'}`}</strong>
              <span>{fmtKm(onTrailInfo.dayKmLeft)} left today</span>
              {onTrailInfo.next && <span>water in {fmtKm(onTrailInfo.next.kmAway)}</span>}
            </>
          )}
        </button>
      )}
      {!wide && !full && <div className="relative z-[1150] flex h-[60px] shrink-0 items-stretch border-t border-slate-200 bg-white px-1 py-0.5">{tileBar}</div>}
      {showParams && paramsSheet}
      {calDialog}
      {shareDialog}
      {exportDialog}
      {garminSend && has && (
        <SendToGarmin trailName={`${trailName}${reversed ? ' (reversed)' : ''}`} points={data} days={weatherDays} water={profWater} resupply={profResupply}
          loading={[waterPoints, resupply].some((x) => x.status === 'loading')} onClose={() => setGarminSend(false)}
          onGpx={() => { setGarminSend(false); setExportName({ kind: 'gpx', name: defaultExportName }); }} />
      )}
      {garminText && <ConnectGarmin key={garminText} text={garminText} onClose={() => setGarminText(null)} />}
      {showAbout && <About onClose={() => setShowAbout(false)} />}
      {showData && (
        <YourData plans={savedPlans} busy={loading} note={backupNote} setNote={setBackupNote} onRestore={restoreBackup}
          ownSets={setNames(paramSets).filter((n) => n !== DEFAULT_SET)} actions={{ deletePlans: clearPlans, deleteSets, restorePlan }}
          pairText={pairText} onPairDone={() => setPairText(null)} onGarmin={(text) => { openData(false); setGarminText(text); }} onClose={() => openData(false)} />
      )}
      {help}
    </div>
  );
}


// The ruler on the map needs a mouse; without one, two fingers measure (as in PlanHike.jsx)
const HAS_MOUSE = typeof window !== 'undefined' && !!window.matchMedia?.('(any-pointer: fine)').matches;

const MENU_ICONS = {
  params: <><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12" /><circle cx="16" cy="6" r="2" /><circle cx="10" cy="12" r="2" /><circle cx="18" cy="18" r="2" /></>,
  share: <><circle cx="18" cy="5" r="3" /><circle cx="6" cy="12" r="3" /><circle cx="18" cy="19" r="3" /><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4" /></>,
  gpx: <><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z" /><circle cx="12" cy="9.5" r="2.5" /></>,
  garmin: <><circle cx="12" cy="12" r="6" /><path d="M9 6.5 9.5 2h5l.5 4.5M9 17.5l.5 4.5h5l.5-4.5M12 9.5V12l1.8 1.2" /></>,
  pdf: <><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6M12 12v6M9 15l3 3 3-3" /></>,
  user: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20a6.5 6.5 0 0 1 13 0M19 8v6M16 11h6" /></>,
  offline: <path d="M12 3v11M7.5 10l4.5 4.5 4.5-4.5M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" />,
  data: <><ellipse cx="12" cy="5.5" rx="8" ry="3" /><path d="M4 5.5v13c0 1.7 3.6 3 8 3s8-1.3 8-3v-13M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3" /></>,
  landscape: <><rect x="2" y="6" width="20" height="12" rx="2" /><path d="M18 10v4" /></>,
  help: <><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8M12 16.8v.1" /></>,
  dark: <path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" />,
  about: <><circle cx="12" cy="12" r="9" /><path d="M12 11v5M12 8h.01" /></>,
};

const MENU_ROW = 'w-full flex items-center gap-3 px-3 py-2.5 text-left text-slate-800 hover:bg-slate-100 disabled:opacity-40 disabled:hover:bg-transparent';
function MenuIcon({ name }) {
  return (
    <svg viewBox="0 0 24 24" className="w-5 h-5 shrink-0 text-slate-500" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {MENU_ICONS[name]}
    </svg>
  );
}

// "Share" in the menu: opens its ways below it, folded again each time the menu opens. onGarmin: null on a device that
// is not connected to Garmin; onCompare: only on the Compare screen; the others are missing without an open plan
function ShareEntries({ choose, onPlan, onGpx, onPdf, onGarmin, onCompare }) {
  const [open, setOpen] = useState(false);
  const ways = [
    ['pdf', 'Comparison as PDF', 'All compared routes, for other hikers', onCompare],
    ['user', 'With another hiker', 'Link or file that opens the whole plan in this app', onPlan],
    ['gpx', 'As GPX', 'The trail for a watch or another map app', onGpx],
    ['garmin', 'Send to my Garmin', 'A course for your watch', onGarmin],
    ['pdf', 'As PDF', 'The plan to read or print', onPdf],
  ].filter(([, , , go]) => go);
  return (
    <>
      <button type="button" data-help="menu-share" role="menuitem" aria-haspopup="true" aria-expanded={open} className={MENU_ROW} onClick={() => setOpen(!open)}>
        <MenuIcon name="share" />
        <span className="flex-1">Share</span>
        <svg viewBox="0 0 16 16" className={`h-4 w-4 text-slate-500 transition-transform ${open ? '' : '-rotate-90'}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m4 6 4 4 4-4" /></svg>
      </button>
      {open && (
        <div role="group" aria-label="Share" className="mb-1 ml-5 border-l-2 border-slate-200">
          {ways.map(([icon, label, hint, go]) => (
            <MenuItem key={label} icon={icon} onClick={() => choose(go)}>{label}<span className="block text-xs text-slate-500">{hint}</span></MenuItem>
          ))}
        </div>
      )}
    </>
  );
}

// One line of the menu at the top right; `checked` (true or false) shows a switch for a setting
function MenuItem({ help, icon, checked, disabled = false, title, onClick, children }) {
  const isSwitch = checked !== undefined;
  return (
    <button type="button" data-help={help} role={isSwitch ? 'menuitemcheckbox' : 'menuitem'} aria-checked={isSwitch ? checked : undefined}
      disabled={disabled} onClick={onClick} title={title}
      className={MENU_ROW}>
      <MenuIcon name={icon} />
      <span className="flex-1">{children}</span>
      {isSwitch && (
        <span className={`w-9 h-5 rounded-full p-0.5 transition-colors ${checked ? 'bg-emerald-600' : 'bg-slate-300'}`} aria-hidden="true">
          <span className={`block w-4 h-4 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-4' : ''}`} />
        </span>
      )}
    </button>
  );
}



function ParamGroup({ title, children }) {
  return (
    <fieldset>
      <legend className="font-semibold text-emerald-800 mb-2">{title}</legend>
      <div className="grid gap-4 @lg:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function NumberField({ id, label, hint, value, onChange, min, max, step, disabled = false }) {
  // What is being typed (#72): a number in range applies at once, one above the maximum applies as the maximum;
  // a number below the minimum is applied (raised to it) on leaving the field, an empty field keeps the old value
  const [draft, setDraft] = useState(null);
  const inRange = (t) => t !== '' && Number.isFinite(Number(t)) && (min === undefined || Number(t) >= min) && (max === undefined || Number(t) <= max);
  return (
    <div>
      <label className={LABEL} htmlFor={id}>{label}</label>
      <input
        type="number"
        id={id}
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        className={INPUT}
        value={draft ?? value}
        onChange={(e) => {
          const t = e.target.value;
          setDraft(t);
          if (inRange(t) || (t !== '' && max !== undefined && Number(t) > max)) onChange(t);
        }}
        onBlur={() => { if (draft !== null && draft !== '' && !inRange(draft)) onChange(draft); setDraft(null); }}
      />
      {hint && <p className={HINT}>{hint}</p>}
    </div>
  );
}
