// The second trail on the Compare tab: its whole plan, worked out like the open trail with the same settings
// (routePlan.js), and its online data (weather, water, resupply, countries).
import { useEffect, useMemo, useRef, useState } from 'react';
import { reverseAnalysis, waterPointsAlongTrail } from './trail.js';
import { loadPlanWeather, planRoute } from './routePlan.js';
import { fetchWaterPoints } from './water.js';
import { fetchResupply, PLACE_MAX_M, RESUPPLY_MAX_M } from './resupply.js';
import { loadIsraelWater, trailInIsrael } from './israelWater.js';
import { loadIsraelResupply, trailBounds } from './israelResupply.js';
import { fetchCountries } from './countries.js';
import { useRetryKey } from './useConnection.js';

const IDLE = { status: 'idle', points: [] };
const NO_WEATHER = { status: 'idle', days: [] };

// Points near a trail: the offline Israel list when chosen, else the points saved with its plan, else the
// online search; in Israel the offline list stands in when that fails. Same rules as for the open trail.
async function loadPoints({ points, offline, saved, online, israel, limitMs, maxM, signal }) {
  const inIsrael = trailInIsrael(points);
  const fixed = async () => ({ status: 'ok', points: waterPointsAlongTrail((await israel()).points, points, maxM.israel), fixedDate: true });
  if (offline && inIsrael) return fixed();
  const kept = () => ({ status: 'ok', points: waterPointsAlongTrail(saved.points, points, maxM.online) });
  if (saved && !(saved.gen < 0)) return kept();
  try {
    const found = await online(inIsrael ? AbortSignal.any([signal, AbortSignal.timeout(limitMs)]) : signal);
    return { status: 'ok', points: waterPointsAlongTrail(found, points, maxM.online) };
  } catch (e) {
    if (!signal.aborted && saved) return kept();
    if (signal.aborted || !inIsrael) throw e;
    return fixed();
  }
}

// second: { analysis (as in the file), reversed, water, resupply (points saved with its plan, or null) } or null.
// A plan with its own settings (planItems.js) also has rules, used instead of those of the open trail, dayEnds (typed
// day ends) and netRef (its saved weather).
export function useSecondRoute(second, shared) {
  const { refreshKey, limitMs } = shared;
  const { pace, dayRules, waterOffline, resupplyOffline } = second?.rules ?? shared;
  const file = second?.analysis ?? null;
  const reversed = Boolean(second?.reversed);
  const analysis = useMemo(() => (file && reversed ? reverseAnalysis(file) : file), [file, reversed]);
  const dayEnds = reversed ? undefined : second?.dayEnds;
  const plan = useMemo(() => (analysis ? planRoute(analysis, { pace, dayRules, dayEnds }) : null), [analysis, pace, dayRules, dayEnds]);
  const dayPlan = plan?.dayPlan;

  const sharedNet = useRef({ weather: {} });
  const netRef = second?.netRef ?? sharedNet;
  const [dayWeather, setDayWeather] = useState(NO_WEATHER);
  const weatherRetry = useRetryKey(dayWeather.status === 'error' || dayWeather.days.some((d) => d.error));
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
  }, [dayPlan, refreshKey, netRef, weatherRetry]);

  const [waterPoints, setWaterPoints] = useState(IDLE);
  const [resupply, setResupply] = useState(IDLE);
  const [countries, setCountries] = useState({ status: 'idle', list: [] });
  // Loaded again when the connection is back, if anything failed or came from the offline list without being chosen
  const listsRetry = useRetryKey([waterPoints, resupply, countries].some((x) => x.status === 'error') || Boolean((waterPoints.fixedDate && !waterOffline) || (resupply.fixedDate && !resupplyOffline)));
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
        online: (s) => fetchWaterPoints(file.points, s), israel: () => loadIsraelWater(bounds),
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
  }, [file, savedWater, savedResupply, refreshKey, waterOffline, resupplyOffline, limitMs, listsRetry]);

  if (!analysis) return null;
  // Points and countries are loaded along the file's own direction; a reversed trail reads them backwards
  const total = analysis.stats.totalDistance;
  const flip = (r) => (reversed ? { ...r, points: r.points.map((p) => ({ ...p, atKm: total - p.atKm })).reverse() } : r);
  // Answers for the trail compared before this one are not shown
  const own = (r, none) => (r.for === file ? r : none);
  const lands = own(countries, { status: 'loading', list: [] });
  return {
    ...plan, dayWeather,
    waterPoints: flip(own(waterPoints, IDLE)), resupply: flip(own(resupply, IDLE)),
    countries: reversed ? { ...lands, list: [...lands.list].reverse() } : lands,
  };
}
