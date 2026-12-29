// Layers that can be laid over the map, off until switched on: marked trails, mountain bike trails, and sun and shade.
// The same switches are in the map's layer menu and in the legend.
import { LayersControl, TileLayer } from 'react-leaflet';

export const EXTRA = { hiking: 'Marked trails', mtb: 'Mountain bike trails', light: 'Sun and shade' }; // names in the layer menu
export const LIGHT_COLOR = { sun: '#fef08a', shade: '#334155', dark: '#0f172a' };

// Waymarked Trails allows this in open-source apps that earn no money, at a moderate rate of requests. The service worker
// keeps tiles that were looked at (pwa/sw.js). Do not add these to "Save map": mass download is discouraged.
// Its colours are the same for all kinds of trails, so those for bikes are turned to teal (.mtb-trails in index.css).
const trails = (kind) => ({
  url: `https://tile.waymarkedtrails.org/${kind}/{z}/{x}/{y}.png`,
  maxZoom: 19,
  maxNativeZoom: 18,
  zIndex: 10,
  crossOrigin: 'anonymous',
  attribution: 'Trails: &copy; <a href="https://waymarkedtrails.org">Waymarked Trails</a> (<a href="https://creativecommons.org/licenses/by-sa/3.0/de/deed.en">CC-BY-SA</a>)',
});

// Inside a LayersControl. on(key): whether that layer is switched on
export function TrailLayers({ on }) {
  return ['hiking', 'mtb'].map((kind) => (
    <LayersControl.Overlay key={kind} checked={on(kind)} name={EXTRA[kind]}>
      <TileLayer {...trails(kind)} className={kind === 'mtb' ? 'mtb-trails' : ''} />
    </LayersControl.Overlay>
  ));
}

const Line = ({ color, children }) => <div className="flex items-center gap-1.5 leading-5"><span className="inline-block h-1.5 w-5 shrink-0 rounded" style={{ background: color }} />{children}</div>;
const TRAIL_COLORS = [['#d0202a', 'International'], ['#2a3fe0', 'National'], ['#ffa304', 'Regional'], ['#8440c0', 'Local']];

// The switches in the legend. show(key, on); light: what to say about the light under its switch
export function ExtraSwitches({ on, show, light }) {
  const row = (key, below) => (
    <div key={key}>
      <label className="flex cursor-pointer select-none items-center gap-1.5 py-0.5 font-bold pointer-coarse:py-1">
        <input type="checkbox" className="h-3.5 w-3.5 accent-emerald-600 pointer-coarse:h-4.5 pointer-coarse:w-4.5" checked={on(key)} onChange={(e) => show(key, e.target.checked)} />
        {EXTRA[key]}
      </label>
      {on(key) && <div className="pl-5">{below}</div>}
    </div>
  );
  return (
    <div className="mt-1" role="group" aria-label="Map overlays">
      {row('hiking', <div className="grid grid-cols-2 gap-x-2">{TRAIL_COLORS.map(([color, label]) => <Line key={label} color={color}>{label}</Line>)}</div>)}
      {row('mtb', <Line color="#0d7f86">Marked for bikes; zoom in to see all</Line>)}
      {row('light', light)}
    </div>
  );
}

const duration = (hours) => { const min = Math.round(hours * 60); return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`; };

// light: { status: 'none' | 'loading' | 'ok' | 'error', hours: { sun, shade, dark }, near }
export function LightNote({ light, online }) {
  if (light.status === 'none') return <p className="w-44 text-slate-600">Shown along a planned route.</p>;
  if (light.status === 'loading') return <p className="w-44 text-slate-600" role="status">Working out the shade…</p>;
  if (light.status === 'error') return <p className="w-44 text-amber-800" role="status">{online ? 'The heights did not load. It is tried again by itself.' : 'This needs the internet for this route.'}</p>;
  return (
    <>
      {[['sun', 'Sun'], ['shade', 'Shade of hills'], ['dark', 'Before sunrise, after sunset']].filter(([k]) => k !== 'dark' || light.hours.dark > 0).map(([k, label]) => (
        <Line key={k} color={LIGHT_COLOR[k]}>{label}: {duration(light.hours[k])}</Line>
      ))}
      <p className="w-44 leading-4 text-slate-600">At the time you pass, by your plan. Trees, buildings and clouds are not counted.{light.near && ' Only hills up to 4 km away could be checked.'}</p>
    </>
  );
}
