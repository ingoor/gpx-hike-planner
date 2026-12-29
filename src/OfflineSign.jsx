// What the person sees while there is no internet connection (see connection.js)
import { useEffect, useRef, useState } from 'react';
import { useMap } from 'react-leaflet';
import { checkConnection } from './connection.js';
import { useConnection } from './useConnection.js';

// The sign in the top bar; a tap tells what works and what does not
export function OfflineSign() {
  const connection = useConnection();
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (e.key === 'Escape' || (e.type === 'pointerdown' && !ref.current?.contains(e.target))) setOpen(false); };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', close);
    return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('keydown', close); };
  }, [open]);
  if (connection === 'online') return null;
  const label = connection === 'offline' ? 'Offline' : 'No internet';
  return (
    <div className="relative" ref={ref} role="status">
      <button type="button" aria-expanded={open} aria-label={`${label}: what works now?`} title="What works now?" onClick={() => setOpen((o) => !o)}
        className="flex h-10 items-center gap-1 rounded-lg bg-amber-100 px-1 min-[410px]:px-1.5 text-xs font-semibold text-amber-900 sm:px-2">
        <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M3 3l18 18M7 18h10M17.5 17.9A4.5 4.5 0 0 0 18 9h-1.3A7 7 0 0 0 9.5 5.3M6.2 7.6A7 7 0 0 0 5.5 9.4 4.4 4.4 0 0 0 7 18" />
        </svg>
        <span className="hidden min-[500px]:inline">{label}</span>
      </button>
      {open && (
        <div className="fixed inset-x-3 top-14 z-[1600] rounded-xl sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-1 sm:w-80 border border-slate-200 bg-white p-3 text-sm text-slate-700 shadow-lg">
          <p className="font-semibold text-slate-900">{connection === 'offline' ? 'You are offline' : 'Connected, but without working internet'}</p>
          <p className="mt-1"><strong>Works:</strong> your plans and their results, map areas saved before, your position, changing settings, changing the route of plans made available offline, GPX and PDF export.</p>
          <p className="mt-1"><strong>Needs the internet:</strong> finding places and routes, new weather, water and resupply searches, new map areas.</p>
          <p className="mt-1 text-slate-500">All of it comes back by itself when you are connected again.</p>
        </div>
      )}
    </div>
  );
}

// Inside a map: says why parts of it can be empty, and loads them when the connection is back
export function OfflineMap() {
  const map = useMap();
  const online = useConnection() === 'online';
  const missed = useRef(false);
  useEffect(() => {
    const onError = () => { missed.current = true; checkConnection(); };
    const watch = ({ layer }) => { if (layer.getTileUrl) layer.on('tileerror', onError); };
    map.eachLayer((layer) => watch({ layer }));
    map.on('layeradd', watch);
    return () => { map.off('layeradd', watch); map.eachLayer((layer) => layer.off('tileerror', onError)); };
  }, [map]);
  useEffect(() => {
    if (!online || !missed.current) return;
    missed.current = false;
    map.eachLayer((layer) => { if (layer.getTileUrl) layer.redraw(); });
  }, [map, online]);
  if (online) return null;
  return <div className="pointer-events-none absolute inset-x-12 bottom-16 z-[1000] flex justify-center"><span className="rounded-full bg-amber-100 px-3 py-1 text-center text-xs text-amber-900 shadow">Offline: only map areas saved before are shown</span></div>;
}
