// Small elevation preview of a route in the Route step, coloured by slope like the map in the analysis.
// onHover gets the point under the mouse or finger, or null.
import { useMemo, useState } from 'react';
import { useConnection } from './useConnection.js';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { PROFILE_TOUCH, oneFinger, useProfileRelease } from './profileTouch.js';
import { buildSlopeGradientStops, computeSegmentSlopes } from './trail.js';

const POINTS_MAX = 400; // more cannot be told apart at this size

function ProfileLabel({ active, payload }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return <div className="rounded bg-white border border-slate-300 px-2 py-1 text-xs text-slate-800">km {p.distance.toFixed(1)} · {Math.round(p.elevation)} m</div>;
}

// up, down: metres; up is null when the heights are not known. slopes: of each stretch, null in a gap
export function RouteProfile({ points, slopes = null, up, down, title, onHover, className = '' }) {
  const online = useConnection() === 'online';
  const { data, stops, low, high, ticks } = useMemo(() => {
    const step = Math.max(1, points.length / POINTS_MAX);
    const picked = Array.from({ length: Math.ceil(points.length / step) }, (_, i) => points[Math.floor(i * step)]);
    if (picked[picked.length - 1] !== points[points.length - 1]) picked.push(points[points.length - 1]);
    const heights = points.map((p) => p.elevation);
    const low = heights.reduce((a, b) => Math.min(a, b));
    const high = heights.reduce((a, b) => Math.max(a, b));
    const gap = [20, 50, 100, 200, 500, 1000, 2000].find((g) => (high - low) / g <= 3) ?? 4000;
    const first = Math.floor(low / gap);
    const ticks = Array.from({ length: Math.floor(high / gap) + 2 - first }, (_, i) => (first + i) * gap);
    return {
      data: picked, stops: buildSlopeGradientStops(points, slopes ?? computeSegmentSlopes(points)),
      low, high, ticks,
    };
  }, [points, slopes]);
  const [chartEl, setChartEl] = useState(null);
  useProfileRelease(chartEl, points);
  const showPoint = (e) => onHover(e?.isTooltipActive ? data[Number(e.activeTooltipIndex)] ?? null : null);
  if (up === null) return <p className="mt-2 text-sm text-slate-600">No heights are known for this route, so there is no elevation preview.{!online && ' Looking them up needs the internet.'}</p>;
  return (
    <div className={`flex flex-col ${className}`}>
      <p className="text-xs text-slate-600 mb-1"><strong className="text-slate-900">{title}</strong> · ↑ {Math.round(up)} m · ↓ {Math.round(down)} m · lowest {Math.round(low)} m · highest {Math.round(high)} m</p>
      <div ref={setChartEl} className={`flex-1 min-h-0 select-none ${PROFILE_TOUCH}`} style={{ touchAction: 'pan-y' }}>
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
            onMouseMove={showPoint} onTouchMove={oneFinger(showPoint)} onMouseLeave={() => onHover(null)}>
            <defs>
              <linearGradient id="plannedSlopes" x1="0" y1="0" x2="1" y2="0">
                {stops.map((s, i) => <stop key={i} offset={s.offset} stopColor={s.color} />)}
              </linearGradient>
            </defs>
            <CartesianGrid strokeDasharray="3 3" vertical={false} />
            <XAxis dataKey="distance" type="number" domain={[0, 'dataMax']} tick={{ fontSize: 11 }} height={18} tickFormatter={(v) => `${Number(v.toFixed(1))}\u00a0km`} />
            <YAxis domain={[ticks[0], ticks[ticks.length - 1]]} ticks={ticks} tick={{ fontSize: 11 }} width={56} tickFormatter={(v) => `${v}\u00a0m`} />
            <Tooltip content={<ProfileLabel />} isAnimationActive={false} />
            <Area type="linear" dataKey="elevation" stroke="url(#plannedSlopes)" strokeWidth={2.5} fill="url(#plannedSlopes)" fillOpacity={0.15} isAnimationActive={false} />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
