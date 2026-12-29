// Pieces shared by the Compare tab and its best-of-both route
import React, { useEffect } from 'react';
import { useMap } from 'react-leaflet';

// Route colours: told apart with every kind of colour blindness, on light and dark backgrounds
export const COLOR = { a: '#2563eb', b: '#ea580c', c: '#0f9d77' };
export const LETTER = { a: 'A', b: 'B', c: 'C' };
export const sidesOf = (routes) => ['a', 'b', 'c'].filter((side) => routes[side]);

export function RouteBadge({ side, className = '' }) {
  return (
    <span className={`inline-flex shrink-0 items-center justify-center w-5 h-5 rounded-full text-xs font-bold ${className}`} style={{ background: COLOR[side], color: '#fff' }}>
      {LETTER[side]}
    </span>
  );
}

export function FitBoth({ bounds }) {
  const map = useMap();
  useEffect(() => { map.fitBounds(bounds, { padding: [24, 24], animate: false }); }, [map, bounds]);
  useEffect(() => {
    const observer = new ResizeObserver(() => map.invalidateSize());
    observer.observe(map.getContainer());
    return () => observer.disconnect();
  }, [map]);
  return null;
}

// One line for each recorded segment, so gaps stay open
export function segmentLines(points) {
  const lines = [];
  points.forEach((p, i) => {
    if (i === 0 || p.segment !== points[i - 1].segment) lines.push([]);
    lines[lines.length - 1].push([p.lat, p.lon]);
  });
  return lines;
}
