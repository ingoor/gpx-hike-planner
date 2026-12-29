// Parts of the one-screen layout: the tiles with the results, which also open the panels, and the panel itself
import { useEffect, useLayoutEffect, useRef, useState } from 'react';

// The size of the app on the screen, also when it is drawn turned (landscape view on an iPhone)
export function useBoxSize() {
  const ref = useRef(null);
  const [size, setSize] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setSize((old) => (old.w === el.offsetWidth && old.h === el.offsetHeight ? old : { w: el.offsetWidth, h: el.offsetHeight }));
    read();
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return [ref, size];
}

const SHOW_CHANGE_MS = 3500;

// One result. n, change: its number, and how a difference is written ("+25 min"): shown for a moment after every change.
// warn: why it needs attention, or empty
export function Tile({ label, value, sub, n = null, change, warn = '', open, wide, dim, onPress }) {
  const last = useRef(null);
  const [diff, setDiff] = useState(null); // { text, up }
  const write = useRef(change);
  useEffect(() => { write.current = change; });
  useEffect(() => {
    const by = last.current === null || n === null ? 0 : n - last.current;
    if (n !== null) last.current = n;
    const text = by && write.current?.(Math.abs(by));
    const show = setTimeout(() => setDiff(text ? { text: `${by > 0 ? '+' : '−'}${text}` } : null), 0);
    const hide = setTimeout(() => setDiff(null), SHOW_CHANGE_MS);
    return () => { clearTimeout(show); clearTimeout(hide); };
  }, [n]);
  return (
    <button type="button" aria-pressed={open} onClick={onPress} title={warn || label}
      className={`relative flex min-w-0 flex-1 flex-col items-center justify-center rounded-xl py-1 leading-tight ${wide ? 'max-w-40 px-0.5' : ''} ${open ? 'bg-emerald-600 text-white' : 'text-slate-900 hover:bg-emerald-50'}`}>
      <span className={`text-[11px] ${open ? 'text-white/90' : 'text-slate-600'}`}>{label}{warn && <span className="ml-1 inline-block h-2 w-2 rounded-full bg-amber-500" role="img" aria-label={warn} />}</span>
      <span className={`max-w-full truncate font-bold tabular-nums ${wide ? 'text-base' : value.length > 7 ? 'text-[12px] leading-[18px]' : 'text-[13px] leading-[18px] min-[380px]:text-[14px]'} ${dim ? 'opacity-50' : ''}`}>{value}</span>
      <span className={`h-3.5 max-w-full truncate ${wide ? 'text-[11px]' : 'text-[10.5px] min-[380px]:text-[11px]'} ${open ? 'text-white/90' : 'text-slate-600'} ${dim ? 'opacity-50' : ''}`}>{sub}</span>
      {diff && <span role="status" className={`pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-full bg-slate-900 px-2 py-0.5 text-[11px] font-semibold text-white shadow ${wide ? '-bottom-3' : '-top-3'}`}>{diff.text}</span>}
    </button>
  );
}

// What a panel on a phone keeps when the elevation profile above it is made larger, of the height
export const LEAST_PANEL = 0.3;

// The open panel: beside the map, or below it on a phone, where its title can be pulled up and down
export function Panel({ title, wide, big, onBig, onClose, panelKey, children }) {
  const from = useRef(null);
  const body = useRef(null);
  useEffect(() => { body.current?.scrollTo({ top: 0 }); }, [panelKey]);
  const release = (e) => {
    if (from.current === null) return;
    const by = e.clientY - from.current;
    from.current = null;
    if (by < -30) onBig(true);
    else if (by > 30) { if (big) onBig(false); else onClose(); }
  };
  const round = 'flex h-9 w-9 items-center justify-center rounded-lg text-slate-600 hover:bg-slate-100';
  return (
    <section aria-label={title} className={`relative z-[1100] flex min-h-0 min-w-0 flex-col bg-slate-50 ${wide ? 'border-r border-slate-200' : 'rounded-t-2xl border-t border-slate-300 shadow-[0_-4px_16px_rgba(0,0,0,.12)]'}`}
      style={wide ? { width: big ? 'max(58%, 24rem)' : 'min(46%, 25rem)' } : { height: big ? '78%' : '52%' }}>
      <div className={`flex shrink-0 items-center gap-1 pl-4 pr-1.5 ${wide ? 'py-1' : 'touch-none pt-2.5 pb-0.5'}`}
        {...(!wide && {
          onPointerDown: (e) => { if (e.target.closest('button')) return; from.current = e.clientY; e.currentTarget.setPointerCapture(e.pointerId); },
          onPointerUp: release, onPointerCancel: () => { from.current = null; },
        })}>
        {!wide && <span className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full bg-slate-300" aria-hidden="true" />}
        <h2 className="flex-1 truncate text-base font-semibold text-slate-900">{title}</h2>
        <button type="button" className={round} onClick={() => onBig(!big)} aria-label={big ? 'Smaller panel' : 'Larger panel'} title={big ? 'Smaller' : 'Larger'}>
          <svg viewBox="0 0 24 24" className={`h-5 w-5 ${wide ? 'rotate-90' : ''}`} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={big ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'} /></svg>
        </button>
        <button type="button" className={round} onClick={onClose} aria-label="Close the panel" title="Close: only the map">
          <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
        </button>
      </div>
      <div ref={body} className="panel-body @container min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-3 pt-1">{children}</div>
    </section>
  );
}

// The heading of the elevation profile (children) with the line above it: drag either up or down to share out the height
// with the map. Double-click on the line: the usual height. height: of the profile now, in px. active: false without a graph.
// turned: the app is drawn turned by 90 degrees, so up on it is right on the screen
const DRAG_FROM = 5; // px: less is a tap on a button of the heading
export function HeightHandle({ active, height, max, turned, onHeight, onReset, children }) {
  const from = useRef(null);
  const set = (h) => onHeight(Math.round(Math.min(max, h)));
  const place = (e) => (turned ? [-e.clientX, e.clientY] : [e.clientY, e.clientX]); // down, across
  const stop = () => { from.current = null; };
  const drag = active && {
    onPointerDown: (e) => {
      if (!e.isPrimary || e.button !== 0) return;
      const [at, across] = place(e);
      // The height on the screen, which is less than the chosen one when there is no room
      from.current = { at, across, height: e.currentTarget.parentElement.offsetHeight, moving: false };
    },
    onPointerMove: (e) => {
      const start = from.current;
      if (!start) return;
      const [at, across] = place(e);
      const by = start.at - at;
      if (!start.moving) {
        if (Math.abs(across - start.across) > Math.max(DRAG_FROM, Math.abs(by))) { stop(); return; } // moving the days sideways
        if (Math.abs(by) < DRAG_FROM) return;
        start.moving = true;
        e.currentTarget.setPointerCapture(e.pointerId);
      }
      set(start.height + by);
    },
    onPointerUp: stop, onPointerCancel: stop,
    onDragStart: (e) => e.preventDefault(),
  };
  return (
    <div className={`flex h-7 shrink-0 select-none items-center gap-1.5 text-xs ${active ? `cursor-row-resize ${turned ? 'touch-pan-y' : 'touch-pan-x'}` : ''}`} {...drag}>
      {active && (
        <div role="separator" aria-orientation="horizontal" aria-label="Height of the elevation profile" aria-valuenow={Math.round(height)} aria-valuemin={0} aria-valuemax={Math.round(max)} tabIndex={0}
          title="Drag to make the map or the elevation profile larger. Double-click for the usual size"
          className="group absolute inset-x-0 -top-1 z-10 flex h-2 touch-none items-center justify-center outline-none"
          // Otherwise the mouse selects text on the way, and the next drag moves that text instead
          onMouseDown={(e) => { e.preventDefault(); e.currentTarget.focus({ focusVisible: false }); }}
          onDoubleClick={onReset}
          onKeyDown={(e) => { const by = { ArrowUp: 20, ArrowDown: -20 }[e.key]; if (by) { e.preventDefault(); set(height + by); } }}>
          {/* A larger place for the finger in the middle only, so the map credits stay clickable */}
          <span className="absolute bottom-0 left-1/2 h-7 w-28 -translate-x-1/2 touch-none" aria-hidden="true" />
          <span className="pointer-events-none relative h-2 w-16 rounded-full border border-white bg-slate-500 shadow group-hover:bg-emerald-600 group-focus-visible:bg-emerald-600 group-active:bg-emerald-600" aria-hidden="true" />
        </div>
      )}
      {children}
    </div>
  );
}
