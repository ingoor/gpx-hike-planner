// Labels of the map and the elevation graph that make room for each other, see labels.js
import { useCallback, useEffect } from 'react';
import { useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { ZIndexLayer, usePlotArea, useXAxisScale, useYAxisScale } from 'recharts';
import { placeGraphLabels, placeMapLabels } from './labels.js';

// Which map label stays where two would overlap: the one just asked for (no rank), the picked point, the point of the route.
// Above all: what the hiker of "Play the hike" tells
export const RANK = { play: 5, playTips: 4, picked: 2, route: 1 };
const RANK_ASKED = 3;
const MAP_BUTTONS_PX = 48; // the row with "Edit route"

const wanted = new WeakMap(); // tooltip -> its own offset, for above the point

// Arranges every open tooltip of the map. picked: id of the picked point; picking another closes what a finger left open
export function MapLabels({ picked }) {
  const map = useMap();
  const arrange = useCallback(() => {
    const open = [];
    map.eachLayer((t) => {
      if (!(t instanceof L.Tooltip) || t.options.sticky || !t.getElement() || !t.getLatLng()) return;
      if (!wanted.has(t)) {
        if (t.options.direction !== 'top') return;
        wanted.set(t, L.point(t.options.offset));
      }
      open.push(t);
    });
    const items = open.map((t) => {
      const el = t.getElement();
      const { x, y } = map.latLngToContainerPoint(t.getLatLng());
      return { x, y, w: el.offsetWidth, h: el.offsetHeight, gap: 6 - wanted.get(t).y, rank: t.options.rank ?? RANK_ASKED, under: t.options.under, stack: t.options.stack };
    });
    placeMapLabels(items, map.getSize(), MAP_BUTTONS_PX).forEach(({ below, shift, shown, away }, i) => {
      const t = open[i];
      const direction = below ? 'bottom' : 'top';
      const { x, y } = wanted.get(t);
      const offset = L.point(x, below ? away - y : y - away);
      if (t.options.direction !== direction || !offset.equals(t.options.offset)) {
        t.options.direction = direction;
        t.options.offset = offset;
        t.update();
      }
      const el = t.getElement();
      el.style.setProperty('--label-shift', `${shift}px`);
      el.classList.toggle('label-away', !shown);
      el.classList.toggle('label-stacked', away > 0);
    });
  }, [map]);
  useMapEvents({ tooltipopen: arrange, tooltipclose: arrange, moveend: arrange, zoomend: arrange, resize: arrange, labelsmoved: arrange });
  useEffect(() => {
    map.eachLayer((t) => { if (t instanceof L.Tooltip && !t.options.permanent) map.closeTooltip(t); });
  }, [map, picked]);
  // After every drawing: a label may have another text or point. Once more when Leaflet has drawn it.
  useEffect(() => {
    arrange();
    const raf = requestAnimationFrame(arrange);
    return () => cancelAnimationFrame(raf);
  });
  return null;
}

const HEIGHT = 18;
let ruler;
const textWidth = (text, bold) => {
  ruler ??= document.createElement('canvas').getContext('2d');
  ruler.font = `${bold ? 600 : 400} 12px ${getComputedStyle(document.body).fontFamily}`;
  return ruler.measureText(text).width;
};

// Labels inside a Recharts chart. items, the most important first: { key, text, km, elevation of its point, row, color,
// plain: without a background, bold }
export function GraphLabels({ items }) {
  const plot = usePlotArea();
  const toX = useXAxisScale();
  const toY = useYAxisScale();
  if (!plot || !toX || !toY) return null;
  const sized = items.map((item) => ({
    ...item, x: toX(item.km), y: item.elevation === undefined ? undefined : toY(item.elevation),
    w: textWidth(item.text, item.bold) + (item.plain ? 4 : 12),
  })).filter((item) => item.x >= plot.x - 1 && item.x <= plot.x + plot.width + 1);
  const places = placeGraphLabels(sized, plot, HEIGHT);
  return (
    <ZIndexLayer zIndex={2100}>
      <g pointerEvents="none">
        {sized.map((item, i) => places[i] && (
          <g key={item.key} className="graph-label" transform={`translate(${places[i].x} ${places[i].y})`}>
            {!item.plain && <rect width={item.w} height={HEIGHT} rx={4} className="fill-white stroke-slate-300" />}
            <text x={item.w / 2} y={HEIGHT / 2} dy="0.35em" textAnchor="middle" fontSize={item.plain ? 11 : 12} fontWeight={item.bold ? 600 : 400}
              className={item.color ? undefined : item.plain ? 'fill-slate-600' : 'fill-slate-900'} fill={item.color}>{item.text}</text>
          </g>
        ))}
      </g>
    </ZIndexLayer>
  );
}
