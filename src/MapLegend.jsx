// Legend of the map in the Route step: the route, the slope colours of the elevation profile, and the lines of the
// background map. It can be folded.
import { SLOPE_LEGEND } from './trail.js';
import { SATELLITE } from './satellite.js';

// How the two drawn background maps show ways at hiking zoom levels (from their style files): [label, [stroke, width, dashes], …]
const PATHS = {
  'OpenTopoMap (topographic)': [
    ['Dirt track', ['#000', 1.5]],
    ['Paved or firm track', ['#000', 4.5], ['#fff', 2.5]],
    ['Footpath, T1, T2 or no grade', ['#000', 1.5, '1.5 2.5']],
    ['Footpath, T3 or T4', ['#000', 1.5, '1.5 2.5 1.5 2.5 1.5 7']],
    ['Footpath, T5 or T6', ['#000', 1.5, '1.5 2.5 1.5 9']],
    ['Stream, often dry', ['#1d4dff', 1.5, '1.5 2']],
  ],
  OpenStreetMap: [
    ['Dirt track', ['#996600', 2, '5 3']],
    ['Footpath', ['#fa8072', 2, '3 3']],
  ],
};

const Sample = ({ lines }) => (
  <svg width="34" height="10" viewBox="0 0 34 10" className="shrink-0 rounded-sm" style={{ background: '#ece8d2' }} aria-hidden="true">
    {lines.map(([stroke, width, dashes], i) => <line key={i} x1="2" y1="5" x2="32" y2="5" stroke={stroke} strokeWidth={width} strokeDasharray={dashes} />)}
  </svg>
);
const Row = ({ children }) => <div className="flex items-center gap-2 leading-5">{children}</div>;
const Title = ({ children }) => <div className="font-bold mt-1.5 mb-0.5">{children}</div>;

// routes: [{ color, label }]. road, drawn: the shown route has parts on roads, or drawn lines, that the person added. placed: there are points the person placed on the line
export function MapLegend({ open, onToggle, routes, placed, road, drawn, baseLayer, switches }) {
  if (!open) {
    return (
      <button type="button" data-help="map-legend" onClick={() => onToggle(true)} aria-expanded="false" title="Show the legend"
        className="absolute bottom-6 right-2 z-[1000] bg-white/90 rounded-md shadow px-3 py-1.5 text-xs font-bold hover:bg-white">
        Legend <span aria-hidden="true">▴</span>
      </button>
    );
  }
  return (
    <div className="absolute bottom-6 right-2 z-[1000] max-h-[calc(100%-5rem)] overflow-y-auto bg-white/90 text-slate-900 rounded-md shadow px-3 py-2 text-xs">
      <button type="button" onClick={() => onToggle(false)} aria-expanded="true" aria-label="Hide the legend" title="Hide the legend"
        className="float-right -mr-1 -mt-0.5 ml-2 px-1 text-slate-500 hover:text-slate-900">▾</button>
      {routes.length > 0 && <div className="font-bold mb-0.5">Routes</div>}
      {routes.map(({ color, label }) => <Row key={color}><span className="inline-block w-[34px] h-1.5 rounded shrink-0" style={{ background: color }} />{label}</Row>)}
      {placed && <Row><span className="w-[34px] flex justify-center shrink-0"><span className="block w-3 h-3 rounded-full border-[3px]" style={{ background: '#fff', borderColor: '#0f172a' }} /></span>Point placed on the line</Row>}
      {road && <Row><span className="flex h-1.5 w-[34px] items-center rounded shrink-0" style={{ background: '#dc2626' }}><span className="h-[3px] w-full" style={{ background: '#facc15' }} /></span>On a road, added by you</Row>}
      {drawn && <Row><span className="flex h-1.5 w-[34px] items-center rounded shrink-0" style={{ background: '#dc2626' }}><span className="h-1 w-full" style={{ background: 'repeating-linear-gradient(90deg, #fff 0 5px, transparent 5px 11px)' }} /></span>Drawn by you, no mapped path</Row>}
      <Title>Slope in the elevation profile</Title>
      {SLOPE_LEGEND.map(([color, label]) => <Row key={color}><span className="inline-block w-[34px] h-1.5 rounded shrink-0" style={{ background: color }} />{label}</Row>)}
      <Title>Ways on the map</Title>
      {baseLayer === SATELLITE ? <p className="w-44 leading-4 text-slate-600">Satellite images show no map lines. Switch on the trails below to see marked ones.</p> : (PATHS[baseLayer] ?? PATHS.OpenStreetMap).map(([label, ...lines]) => <Row key={label}><Sample lines={lines} />{label}</Row>)}
      {switches}
    </div>
  );
}
