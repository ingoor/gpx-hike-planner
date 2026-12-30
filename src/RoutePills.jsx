// The buttons of the routes found on the map ("49.7 km"), their menu, and the note after a route was removed
import { useEffect, useRef, useState } from 'react';

const HOLD_MS = 500;
const MOVED_PX = 10;
const LOW_MAP = 270; // px: on a lower map the menu lies in one row, or its top would be cut off

export const BinIcon = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 4.2h11M6 4V2.3h4V4M4 4.4l.7 9.3h6.6l.7-9.3M6.8 7v4M9.2 7v4" /></svg>
);
export const SaveIcon = ({ filled }) => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 shrink-0" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" aria-hidden="true"><path d="M4 2h8v12l-4-3-4 3z" /></svg>
);
export const KeepIcon = () => (
  <svg viewBox="0 0 16 16" className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2.5 8h10M8.5 4l4 4-4 4" /></svg>
);
export const saveText = (saved) => ({ busy: 'Saving…', yes: 'Saved', no: 'Could not be saved' }[saved] ?? 'Save for later');

// One button. onMenu: held with a finger, or right-clicked. A finger that moves scrolls the row instead
function Pill({ item, chosen, busy, onChoose, onMenu, onRemove }) {
  const hold = useRef(null); // { timer, x, y }
  const held = useRef(false); // the menu opened, so lifting the finger does not choose the route too
  const stop = () => { clearTimeout(hold.current?.timer); hold.current = null; };
  useEffect(() => stop, []);
  return (
    <div className={`group flex shrink-0 items-center rounded-full ${chosen ? 'bg-emerald-50 font-semibold text-emerald-800 ring-1 ring-emerald-600' : 'text-slate-700'}`}>
      <button type="button" aria-label={`Show ${item.title}`} aria-pressed={chosen}
        className="flex select-none items-center gap-1.5 rounded-full px-2.5 py-1.5 [-webkit-touch-callout:none] [@media(hover:hover)]:pr-1"
        onClick={() => { if (held.current) { held.current = false; return; } onChoose(); }}
        onContextMenu={(e) => { e.preventDefault(); if (hold.current) held.current = true; stop(); onMenu(); }}
        onPointerDown={(e) => {
          held.current = false;
          if (e.pointerType === 'mouse') return;
          stop();
          hold.current = { x: e.clientX, y: e.clientY, timer: setTimeout(() => { held.current = true; stop(); onMenu(); }, HOLD_MS) };
        }}
        onPointerMove={(e) => { if (hold.current && Math.hypot(e.clientX - hold.current.x, e.clientY - hold.current.y) > MOVED_PX) stop(); }}
        onPointerUp={stop} onPointerCancel={stop} onPointerLeave={stop}>
        <span className="inline-block h-1.5 w-4 rounded-full" style={{ background: item.color }} aria-hidden="true" />{item.text}
      </button>
      {/* Only with a mouse; its place is always kept, so nothing moves under the pointer */}
      <button type="button" aria-label={`Remove ${item.title}`} title={`Remove ${item.title}`} disabled={busy} onClick={onRemove}
        className="pointer-events-none mr-1 hidden h-5 w-5 items-center justify-center rounded-full text-slate-600 opacity-0 hover:bg-red-600 hover:text-white focus-visible:pointer-events-auto focus-visible:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 disabled:!opacity-0 [@media(hover:hover)]:flex">
        <svg viewBox="0 0 16 16" className="h-3 w-3" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M3.5 3.5l9 9M12.5 3.5l-9 9" /></svg>
      </button>
    </div>
  );
}

// items: [{ key (the route), title, text, color, saved }]. busy: a route is being changed or searched for
export function RoutePills({ items, chosen, busy, onChoose, onSave, onRemove, onKeep }) {
  const [openFor, setOpenFor] = useState(null); // the route whose menu is open
  const [flat, setFlat] = useState(false);
  const box = useRef(null);
  const pills = useRef(null);
  const openMenu = (x) => { setFlat(pills.current.closest('.planner-map').clientHeight < LOW_MAP); setOpenFor(x.key); };
  const at = items.findIndex((x) => x.key === openFor);
  const item = items[at];
  const open = Boolean(item);
  useEffect(() => {
    if (!open) return undefined;
    const close = () => setOpenFor(null);
    const onDown = (e) => { if (!box.current?.contains(e.target)) close(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('pointerdown', onDown, true); window.removeEventListener('keydown', onKey, true); };
  }, [open]);
  const row = `flex items-center gap-2.5 px-3 py-2.5 text-left disabled:opacity-50 ${flat ? 'whitespace-nowrap' : 'w-full'}`;
  const choose = (go) => () => { setOpenFor(null); go(at); };
  return (
    <>
      {open && (
        <div ref={box} role="menu" aria-label={item.title} className={`pointer-events-auto ${flat ? 'flex' : 'w-56'} overflow-hidden rounded-xl border border-slate-300 bg-white text-sm text-slate-800 shadow-lg`}>
          <p className={`flex items-center gap-2 ${flat ? 'border-r' : 'border-b'} border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-600`}><span className="inline-block h-1.5 w-4 rounded-full" style={{ background: item.color }} aria-hidden="true" />{flat ? item.text : `${item.title}: ${item.text}`}</p>
          <button type="button" role="menuitem" autoFocus className={`${row} hover:bg-slate-100`} disabled={busy} onClick={choose(onKeep)}><KeepIcon />Continue with this one</button>
          {/* Stays open, to show that it worked */}
          <button type="button" role="menuitem" className={`${row} hover:bg-slate-100`} disabled={['busy', 'yes'].includes(item.saved)} onClick={() => onSave(at)}><SaveIcon filled={item.saved === 'yes'} /><span aria-live="polite">{saveText(item.saved)}</span></button>
          <button type="button" role="menuitem" className={`${row} text-red-700 hover:bg-red-50`} disabled={busy} onClick={choose(onRemove)}><BinIcon />Remove</button>
        </div>
      )}
      <div ref={pills} data-help="map-routes" className="pointer-events-auto flex max-w-full gap-1.5 overflow-x-auto rounded-full bg-white/90 p-1 text-xs shadow">
        {items.map((x, i) => <Pill key={x.title} item={x} chosen={i === chosen} busy={busy} onChoose={() => onChoose(i)} onMenu={() => openMenu(x)} onRemove={() => onRemove(i)} />)}
      </div>
    </>
  );
}

// "Route 2 removed, Undo": over everything, also Compare. Goes away by itself
const NOTE_MS = 8000;
export function RemovedNote({ text, onUndo, onClose }) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    const timer = setTimeout(() => close.current(), NOTE_MS);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div className="removed-note pointer-events-none fixed inset-x-3 z-[1250] flex justify-center">
      <div role="status" className="pointer-events-auto flex items-center gap-4 rounded-xl bg-slate-900 py-1 pl-4 pr-1 text-sm text-white shadow-lg">
        <span>{text}</span>
        <button type="button" className="rounded-lg px-3 py-2 font-semibold text-emerald-300 underline" onClick={onUndo}>Undo</button>
      </div>
    </div>
  );
}
