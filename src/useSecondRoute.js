// The second trail on the Compare tab: its whole plan, worked out like the open trail with the same settings
// (routePlan.js), and its online data (weather, water, resupply, countries).
import { useEffect, useMemo, useRef, useState } from 'react';
import { reverseAnalysis, waterPointsAlongTrail } from './trail.js';
import { loadPlanWeather, planDaylight, planDays, planFinish, planTiming } from './routePlan.js';
import { findKeySections } from './climbs.js';
import { trailProfile } from './weather.js';
import { fetchWaterPoints } from './water.js';
import { fetchResupply, PLACE_MAX_M, RESUPPLY_MAX_M } from './resupply.js';
import { loadIsraelWater, trailInIsrael } from './israelWater.js';
import { loadIsraelResupply, trailBounds } from './israelResupply.js';
import { fetchCountries } from './countries.js';

const IDLE = { status: 'idle', points: [] };
const NO_WEATHER = { status: 'idle', days: [] };

// Points near a trail: the offline Israel list when chosen, else the points saved with its plan, else the
// online search; in Israel the offline list stands in when that fails. Same rules as for the open trail.
async function loadPoints({ points, offline, saved, online, israel, limitMs, maxM, signal }) {
  const inIsrael = trailInIsrael(points);
  const fixed = async () => ({ status: 'ok', points: waterPointsAlongTrail((await israel()).points, points, maxM.israel), fixedDate: true });
  if (offline && inIsrael) return fixed();
  if (saved) return { status: 'ok', points: waterPointsAlongTrail(saved.points, points, maxM.online) };
  try {
    const found = await online(inIsrael ? AbortSignal.any([signal, AbortSignal.timeout(limitMs)]) : signal);
    return { status: 'ok', points: waterPointsAlongTrail(found, points, maxM.online) };
  } catch (e) {
    if (signal.aborted || !inIsrael) throw e;
    return fixed();
  }
}

// second: { analysis (as in the file), reversed, water, resupply (points saved with its plan, or null) } or null
export function useSecondRoute(second, { pace, dayRules, refreshKey, waterOffline, resupplyOffline, limitMs }) {
  const file = second?.analysis ?? null;
  const reversed = Boolean(second?.reversed);
  const analysis = useMemo(() => (file && reversed ? reverseAnalysis(file) : file), [file, reversed]);
  const timing = useMemo(() => (analysis ? planTiming(analysis, pace) : null), [analysis, pace]);
  const dayPlan = useMemo(() => (timing ? planDays(analysis, timing, dayRules) : null), [analysis, timing, dayRules]);
  const daylight = useMemo(() => (dayPlan ? planDaylight(dayPlan.legs, dayRules.stopBeforeSunset) : []), [dayPlan, dayRules]);
  const keySections = useMemo(() => (analysis ? findKeySections(analysis.points, analysis.slopes) : null), [analysis]);
  const t = useMemo(() => (timing ? trailProfile(analysis.points, timing.hours, timing.timeAt).t : null), [analysis, timing]);

  const netRef = useRef({ weather: {} });
  const [dayWeather, setDayWeather] = useState(NO_WEATHER);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      if (!dayPlan?.legs.length) { setDayWeather(NO_WEATHER); return; }
      setDayWeather((w) => ({ ...w, status: 'loading' }));
      loadPlanWeather(dayPlan.legs, netRef, refreshKey, controller.signal)
        .then((days) => setDayWeather({ status: 'ok', days }))
        .catch((e) => { if (e.name !== 'AbortError') setDayWeather({ status: 'error', days: [] }); });
    }, 800);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [dayPlan, refreshKey]);

  const [waterPoints, setWaterPoints] = useState(IDLE);
  const [resupply, setResupply] = useState(IDLE);
  const [countries, setCountries] = useState({ status: 'idle', list: [] });
  const savedWater = second?.water ?? null;
  const savedResupply = second?.resupply ?? null;
  useEffect(() => {
    if (!file) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const load = (set, args) => {
      set({ for: file, status: 'loading', points: [] });
      loadPoints({ points: file.points, limitMs, signal, ...args })
        .then((r) => { if (!signal.aborted) set({ for: file, ...r }); })
        .catch(() => { if (!signal.aborted) set({ for: file, status: 'error', points: [] }); });
    };
    const timer = setTimeout(() => {
      const bounds = trailBounds(file.points);
      const fresh = (saved) => (refreshKey === 0 ? saved : null);
      load(setWaterPoints, {
        offline: waterOffline, saved: fresh(savedWater), maxM: {},
        online: (s) => fetchWaterPoints(bounds, s), israel: () => loadIsraelWater(bounds),
      });
      load(setResupply, {
        offline: resupplyOffline, saved: fresh(savedResupply), maxM: { online: PLACE_MAX_M, israel: RESUPPLY_MAX_M },
        online: (s) => fetchResupply(file.points, s), israel: () => loadIsraelResupply(file.points),
      });
      setCountries({ for: file, status: 'loading', list: [] });
      fetchCountries(file.points, signal)
        .then((list) => { if (!signal.aborted) setCountries({ for: file, status: 'ok', list }); })
        .catch(() => { if (!signal.aborted) setCountries({ for: file, status: 'error', list: [] }); });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [file, savedWater, savedResupply, refreshKey, waterOffline, resupplyOffline, limitMs]);

  if (!analysis) return null;
  // Points and countries are loaded along the file's own direction; a reversed trail reads them backwards
  const total = analysis.stats.totalDistance;
  const flip = (r) => (reversed ? { ...r, points: r.points.map((p) => ({ ...p, atKm: total - p.atKm })).reverse() } : r);
  // Answers for the trail compared before this one are not shown
  const own = (r, none) => (r.for === file ? r : none);
  const lands = own(countries, { status: 'loading', list: [] });
  return {
    analysis, timing, dayPlan, daylight, keySections, t, dayWeather,
    finishAt: planFinish(daylight, timing),
    waterPoints: flip(own(waterPoints, IDLE)), resupply: flip(own(resupply, IDLE)),
    countries: reversed ? { ...lands, list: [...lands.list].reverse() } : lands,
  };
}
