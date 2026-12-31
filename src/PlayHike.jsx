// "Play the hike" on the screen: the bar with its controls, and the hiker on the map and on the elevation profile.
// The clock runs 25 times a second, so it lives in a small store that only these parts listen to, not in the app's state.
// What happens when: playHike.js
import { useEffect, useEffectEvent, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { Marker, Tooltip as MapTooltip, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { ZIndexLayer, usePlotArea, useXAxisScale, useYAxisScale } from 'recharts';
import { HIKER_STATE, hikerAt } from './compare.js';
import { SPEEDS, advance, jumpTo, msAtKm, paceAt, sectionNow } from './playHike.js';
import { panRange } from './profileZoom.js';
import { GraphLabels, RANK } from './Labels.jsx';

const COLOR = '#7c3aed'; // violet: no climb, water point or day has it
const STEP_MS = 40;
const SPEED_KEY = 'playSpeed';
const FACTS_KEY = 'playFacts'; // 'off': no bubble with km, time, speed and slope

const NOT_STARTED = { ms: null, playing: false, tips: [] };

function createPlayer() {
  let state = NOT_STARTED;
  let follow = true; // whether map and profile go along; not after the person moved them elsewhere
  let leaving;
  let facts = true;
  try { facts = localStorage.getItem(FACTS_KEY) !== 'off'; } catch { /* no storage */ }
  const listeners = new Set();
  return {
    facts: () => facts,
    setFacts: (on) => {
      facts = on;
      try { localStorage.setItem(FACTS_KEY, on ? 'on' : 'off'); } catch { /* no storage */ }
      listeners.forEach((f) => f());
    },
    follows: () => follow,
    setFollow: (on) => { follow = on; },
    enter: () => clearTimeout(leaving),
    leave: () => { leaving = setTimeout(() => { state = { ...state, playing: false }; }, 0); },
    reset: () => { state = NOT_STARTED; follow = true; },
    get: () => state,
    set: (next) => { state = next; listeners.forEach((f) => f()); },
    listen: (f) => { listeners.add(f); return () => listeners.delete(f); },
  };
}
export const usePlayer = () => useState(createPlayer)[0];

// { state, pos, tips: the open ones with their events } for a plan of playHike.js
function usePlay(player, plan) {
  const raw = useSyncExternalStore(player.listen, player.get);
  // Another plan may be there one drawing before the bar has moved the hiker into it
  const ms = Math.min(plan.end, Math.max(plan.start, raw.ms ?? plan.start));
  const pos = useMemo(() => hikerAt(plan.hiker, ms), [plan, ms]);
  const tips = raw.tips.map((t) => plan.events.find((e) => e.id === t.id)).filter(Boolean).sort((a, b) => a.km - b.km);
  return { state: raw, ms, pos, tips };
}

export function jumpToKm(player, plan, km) {
  player.setFollow(true);
  const next = jumpTo(plan, msAtKm(plan.hiker, km), player.get().playing);
  player.set({ ...next, playing: next.playing && next.ms < plan.end });
}

// A tap or click on the map: pause, and the next one goes on. At the end nothing: only the button plays again
export function pauseOrGoOn(player, plan) {
  const now = player.get();
  if (now.ms === null || now.ms >= plan.end) return;
  if (!now.playing) player.setFollow(true);
  player.set({ ...now, playing: !now.playing });
}

const when = (ms, multiDay) => new Date(ms).toLocaleString(undefined, { ...(multiDay && { weekday: 'short', day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' });

// startKm: where to begin (a chosen climb), or null. zoom: { range } of the profile or null; onZoom(range) moves both along
export function PlayBar({ player, plan, sections, multiDay, heights, startKm, zoom, onZoom, onClose }) {
  const { state, ms, pos, tips } = usePlay(player, plan);
  const [speed, setSpeed] = useState(() => { try { const v = Number(localStorage.getItem(SPEED_KEY)); return SPEEDS.includes(v) ? v : 1; } catch { return 1; } });
  const changeSpeed = (v) => { setSpeed(v); try { localStorage.setItem(SPEED_KEY, String(v)); } catch { /* no storage */ } };
  const facts = useSyncExternalStore(player.listen, player.facts);
  const ended = ms >= plan.end;

  // Opened with Play: starts at once. Another plan (new speed, other day, changed route): the hiker stays at the same km where that is possible
  const lastPlan = useRef(null);
  const takePlan = useEffectEvent(() => {
    const old = lastPlan.current;
    lastPlan.current = plan;
    const now = player.get();
    if (now.ms === null) { player.set(jumpTo(plan, startKm === null ? plan.start : msAtKm(plan.hiker, startKm), true)); return; }
    if (!old) { player.set(jumpTo(plan, now.ms, now.playing)); return; } // back from an open panel
    if (old.hiker === plan.hiker && now.ms >= plan.start && now.ms <= plan.end) return; // only other points or tooltips
    const at = msAtKm(plan.hiker, hikerAt(old.hiker, now.ms).km);
    player.set(jumpTo(plan, at >= plan.start && at < plan.end ? at : plan.start, now.playing));
  });
  useEffect(() => { takePlan(); }, [plan]);
  // Off the screen (an open panel on a phone): paused. A moment later, as React may take the bar away and put it back at once
  useEffect(() => {
    player.enter();
    return () => player.leave();
  }, [player]);

  // The zoomed part of the profile, and with it the map, turns like a page when the hiker leaves it
  const paged = useRef(null);
  const range = zoom?.range ?? null;
  const isAway = (km) => range !== null && (km < range[0] - 0.02 || km > range[1] + 0.02);
  const zoomChanged = useEffectEvent(() => {
    if (range !== paged.current && isAway(hikerAt(plan.hiker, player.get().ms ?? plan.start).km)) player.setFollow(false); // the person looks elsewhere
  });
  useEffect(() => { zoomChanged(); }, [range]);
  const tick = useEffectEvent((dt) => {
    const next = advance(plan, player.get(), dt, speed);
    player.set(next);
    const { km } = hikerAt(plan.hiker, next.ms);
    if (!player.follows() || !isAway(km)) return;
    const { points } = plan.hiker;
    const page = panRange(range, points[points.length - 1].distance, km - range[0] - 0.05 * (range[1] - range[0]));
    paged.current = page;
    onZoom(page);
  });
  useEffect(() => {
    if (!state.playing) return undefined;
    let frame;
    let last = null;
    const run = (now) => {
      last ??= now;
      if (now - last >= STEP_MS) { tick(Math.min(200, now - last) / 1000); last = now; }
      frame = requestAnimationFrame(run);
    };
    frame = requestAnimationFrame(run);
    return () => cancelAnimationFrame(frame);
  }, [state.playing]);

  const press = () => {
    player.setFollow(true);
    player.set(ended ? jumpTo(plan, plan.start, true) : { ...player.get(), playing: !state.playing });
  };
  const label = state.playing ? 'Pause' : ended ? 'Play again' : 'Continue';
  return (
    <section aria-label="Play the hike" data-help="play-bar" className="relative z-[950] flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-slate-200 bg-white px-2 py-1 text-xs text-slate-700">
      <button type="button" onClick={press} aria-label={label} title={label} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-emerald-600 text-white hover:bg-emerald-700">
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="currentColor" aria-hidden="true">
          {state.playing ? <path d="M6 4h4v16H6zM14 4h4v16h-4z" /> : ended ? <path d="M12 5V1L6 6l6 5V7a5 5 0 1 1-5 5H5a7 7 0 1 0 7-7z" /> : <path d="M7 4v16l13-8z" />}
        </svg>
      </button>
      <div className="min-w-0 flex-1 basis-40 leading-tight tabular-nums">
        <p className="truncate"><strong className="text-sm text-slate-900">{when(ms, multiDay)}</strong> · km {pos.km.toFixed(1)}{heights && ` · ${Math.round(pos.elevation)} m`}</p>
        <p className="truncate text-slate-600">{sectionNow(sections, plan.hiker.points, pos) ?? (ended && pos.state === 'night' ? 'End of the day' : pos.state === 'level' ? 'On gentle ground' : HIKER_STATE[pos.state])}</p>
      </div>
      <button type="button" onClick={onClose} aria-label="Close the player" title="Close the player" className="order-1 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100 sm:order-2">
        <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
      </button>
      <div className="order-2 flex w-full items-center gap-1 sm:order-1 sm:w-72">
      <label className="flex min-w-0 flex-1 items-center gap-2">Speed
        <input type="range" className="h-7 min-w-0 flex-1 accent-emerald-600" min={0} max={SPEEDS.length - 1} step={1} value={SPEEDS.indexOf(speed)} aria-valuetext={`${speed} times`}
          onChange={(e) => changeSpeed(SPEEDS[Number(e.target.value)])} />
        <span className="w-9 text-right font-semibold tabular-nums text-slate-900">{speed}×</span>
      </label>
      {/* A speech bubble, crossed out while it is off */}
      <button type="button" data-help="play-facts" aria-pressed={facts} onClick={() => player.setFacts(!facts)} aria-label="Km, time, speed and slope at the hiker" title={facts ? 'Hide km, time, speed and slope at the hiker' : 'Show km, time, speed and slope at the hiker'}
        className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg hover:bg-slate-100 ${facts ? 'text-emerald-700' : 'text-slate-500'}`}>
        <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 4h16v12h-6l-3 4-2-4H4zM8 8.500h8M8 12h5" />{!facts && <path d="M3 21 21 2" stroke="#dc2626" />}
        </svg>
      </button>
      </div>
      <span className="sr-only" role="status">{tips.map((t) => t.title).join('. ')}</span>
    </section>
  );
}

const hikerIcon = L.divIcon({
  className: '', iconSize: [30, 30], iconAnchor: [15, 15],
  html: `<div style="width:30px;height:30px;border-radius:9999px;background:${COLOR};color:#fff;border:3px solid #fff;box-shadow:0 1px 5px rgba(0,0,0,.6);display:flex;align-items:center;justify-content:center"><svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><circle cx="13" cy="4" r="1.8" fill="currentColor" stroke="none"/><path d="M12.5 8.5 11 14l3 3 .8 4.5M11 14l-1.5 4-2.5 3.500M12.500 8.500 9 11v2.500M12.500 8.500l2 3 3 1"/></svg></div>`,
});

// How far it still is: "in 150 m", or nothing when the hiker is there
const ahead = (tip, km) => { const m = Math.round(((tip.km - km) * 1000) / 50) * 50; return tip.lead && m > 0 ? ` in ${m < 1000 ? `${m} m` : `${(m / 1000).toFixed(1)} km`}` : ''; };

const noIcon = L.divIcon({ className: '', iconSize: [0, 0], html: '' });

// The hiker with two boxes: above it, closest to it, km, clock time, speed and slope (can be switched off in the bar), and
// below it what the tooltips tell. Near the edge of the map both are on one side, the numbers still closest: see
// placeMapLabels. movingAt: planned moving hours at each point
export function PlayOnMap({ player, plan, movingAt, heights }) {
  const map = useMap();
  const { ms, pos, tips } = usePlay(player, plan);
  // Leaflet tells no click after moving or zooming the map; a point on the map keeps its own click
  useMapEvents({ click: () => pauseOrGoOn(player, plan) });
  const facts = useSyncExternalStore(player.listen, player.facts);
  const { kmh, slope } = paceAt(plan.hiker, movingAt, pos);
  const percent = slope === null ? null : Math.round(slope);
  const label = useRef(null);
  const text = tips.map((t) => t.title + ahead(t, pos.km)).join('|');
  // Leaflet measures a label only when told to; then the labels of the map make room again
  useEffect(() => { label.current?.update(); }, [text]);
  useEffect(() => { map.fire('labelsmoved'); }, [map, text, pos, facts]);
  const at = [pos.lat, pos.lon];
  return (
    <>
      <Marker position={at} icon={hikerIcon} interactive={false} keyboard={false} zIndexOffset={3000}>
        {facts && (
          <MapTooltip permanent rank={RANK.play} stack="play" direction="top" offset={[0, -14]}>
            {/* A fixed width, so the box keeps still while the numbers change */}
            <span className="play-facts grid w-36 grid-cols-2 gap-x-2 whitespace-nowrap text-[13px] font-semibold leading-snug tabular-nums">
              <span>{pos.km.toFixed(1)} km</span>
              <span className="text-right">{when(ms, false)}</span>
              <span>{kmh === null ? '–' : `${kmh.toFixed(1)} km/h`}</span>
              {heights && <span className="text-right">{percent === null ? '–' : `${percent > 0 ? '↗ +' : percent < 0 ? '↘ −' : '→ '}${Math.abs(percent)} %`}</span>}
            </span>
          </MapTooltip>
        )}
      </Marker>
      {tips.length > 0 && (
        <Marker position={at} icon={noIcon} interactive={false} keyboard={false}>
          <MapTooltip ref={label} permanent rank={RANK.playTips} stack="play" under direction="top" offset={[0, -14]}>
            {tips.map((t, i) => (
              <span key={t.id} className={`play-tip block ${i ? 'mt-1 border-t border-slate-200 pt-1' : ''}`}>
                <span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-full" style={{ background: t.color }} />
                <strong>{t.title}</strong>{ahead(t, pos.km)}
                {t.text && <span className="block">{t.text}</span>}
              </span>
            ))}
          </MapTooltip>
        </Marker>
      )}
    </>
  );
}

// Inside the Recharts chart, in place of its GraphLabels: the hiker, and first of all labels the newest tooltip.
// items: the other labels
export function PlayOnGraph({ player, plan, items }) {
  const { pos, tips } = usePlay(player, plan);
  const plot = usePlotArea();
  const toX = useXAxisScale();
  const toY = useYAxisScale();
  if (!plot || !toX || !toY) return null;
  const x = toX(pos.km);
  const y = toY(pos.elevation);
  const tip = tips[tips.length - 1];
  const inside = x >= plot.x - 1 && x <= plot.x + plot.width + 1;
  return (
    <>
      <GraphLabels items={[...(tip ? [{ key: 'play', text: tip.title, bold: true, km: pos.km, elevation: pos.elevation }] : []), ...items]} />
      {/* Its line lies under the labels (2100), the hiker over them */}
      {inside && (
        <ZIndexLayer zIndex={2050}>
          <line pointerEvents="none" x1={x} x2={x} y1={plot.y} y2={plot.y + plot.height} stroke={COLOR} strokeWidth={1.5} />
        </ZIndexLayer>
      )}
      {inside && (
        <ZIndexLayer zIndex={2200}>
          <g pointerEvents="none" className="play-hiker">
            <circle cx={x} cy={y} r={7} fill={COLOR} stroke="#fff" strokeWidth={2.5} />
          </g>
        </ZIndexLayer>
      )}
    </>
  );
}
