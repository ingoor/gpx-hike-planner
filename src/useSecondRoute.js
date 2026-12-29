// The second trail on the Compare tab: its whole plan, worked out like the open trail with the same settings
// (routePlan.js), and its online data (weather, water, resupply, countries).
import { useEffect, useMemo, useRef, useState } from 'react';
import { reverseAnalysis, waterPointsAlongTrail } from './trail.js';
import { loadPlanWeather, planRoute } from './routePlan.js';
import { fetchWaterPoints } from './water.js';
import { fetchResupply, PLACE_MAX_M } from './resupply.js';
import { fetchCountries } from './countries.js';
import { useRetryKey } from './useConnection.js';

const IDLE = { status: 'idle', points: [] };
const NO_WEATHER = { status: 'idle', days: [] };

// Points near a trail: those saved with its plan, else from the online search. A list of an older kind (gen -1) is
// used only when the search fails.
async function loadPoints({ points, saved, online, maxM, signal }) {
  const near = (list) => ({ status: 'ok', points: waterPointsAlongTrail(list, points, maxM) });
  if (saved && !(saved.gen < 0)) return near(saved.points);
  try {
    return near(await online(signal));
  } catch (e) {
    if (signal.aborted || !saved) throw e;
    return near(saved.points);
  }
}

// second: { analysis (as in the file), reversed, water, resupply (points saved with its plan, or null) } or null.
// A plan with its own settings (planItems.js) also has rules, used instead of those of the open trail, dayEnds (typed
// day ends) and netRef (its saved weather).
export function useSecondRoute(second, shared) {
  const { refreshKey, weatherSince } = shared;
  const { pace, dayRules } = second?.rules ?? shared;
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
      loadPlanWeather(dayPlan.legs, netRef, weatherSince, controller.signal)
        .then((days) => setDayWeather({ status: 'ok', days }))
        .catch((e) => { if (e.name !== 'AbortError') setDayWeather({ status: 'error', days: [] }); });
    }, 800);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [dayPlan, weatherSince, netRef, weatherRetry]);

  const [waterPoints, setWaterPoints] = useState(IDLE);
  const [resupply, setResupply] = useState(IDLE);
  const [countries, setCountries] = useState({ status: 'idle', list: [] });
  // Loaded again when the connection is back or after a while, if anything failed
  const listsRetry = useRetryKey([waterPoints, resupply, countries].some((x) => x.status === 'error'), file);
  const savedWater = second?.water ?? null;
  const savedResupply = second?.resupply ?? null;
  useEffect(() => {
    if (!file) return undefined;
    const controller = new AbortController();
    const { signal } = controller;
    const load = (set, args) => {
      set({ for: file, status: 'loading', points: [] });
      loadPoints({ points: file.points, signal, ...args })
        .then((r) => { if (!signal.aborted) set({ for: file, ...r }); })
        .catch(() => { if (!signal.aborted) set({ for: file, status: 'error', points: [] }); });
    };
    const timer = setTimeout(() => {
      const fresh = (saved) => (refreshKey === 0 ? saved : null);
      load(setWaterPoints, { saved: fresh(savedWater), online: (s) => fetchWaterPoints(file.points, s) });
      load(setResupply, { saved: fresh(savedResupply), maxM: PLACE_MAX_M, online: (s) => fetchResupply(file.points, s) });
      setCountries({ for: file, status: 'loading', list: [] });
      fetchCountries(file.points, signal)
        .then((list) => { if (!signal.aborted) setCountries({ for: file, status: 'ok', list }); })
        .catch(() => { if (!signal.aborted) setCountries({ for: file, status: 'error', list: [] }); });
    }, 0);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [file, savedWater, savedResupply, refreshKey, listsRetry]);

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
