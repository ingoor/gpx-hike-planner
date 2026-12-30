// The help tooltips for new users: one at a time, beside the element it explains (texts and order: helpTips.js)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { loadTips, nextTip, placeTip, saveTips } from './helpTips.js';

// { on, closed }, and how to change it. Switching the tooltips on again starts from the beginning
export function useHelpTips() {
  const [state, setState] = useState(loadTips);
  const change = useCallback((next) => setState((old) => { const x = next(old); saveTips(x); return x; }), []);
  return {
    ...state,
    toggle: () => change(({ on }) => ({ on: !on, closed: [] })),
    hide: () => change((old) => ({ ...old, on: false })),
    close: useCallback((ids) => change((old) => ({ ...old, closed: [...new Set([...old.closed, ...ids])] })), [change]),
  };
}

// The part of an element that can be seen, in px of the window, or null. Something else may lie over it: a dialog, the menu
function seenPart(el, layer) {
  let { left, top, right, bottom } = el.getBoundingClientRect();
  if (right - left < 4 || bottom - top < 4) return null;
  left = Math.max(left, 0); top = Math.max(top, 0); right = Math.min(right, window.innerWidth); bottom = Math.min(bottom, window.innerHeight);
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (getComputedStyle(p).overflow === 'visible') continue;
    const box = p.getBoundingClientRect();
    left = Math.max(left, box.left); top = Math.max(top, box.top); right = Math.min(right, box.right); bottom = Math.min(bottom, box.bottom);
  }
  if (right - left < 4 || bottom - top < 4) return null;
  const hit = document.elementsFromPoint((left + right) / 2, (top + bottom) / 2).find((x) => !layer?.contains(x));
  return hit && (el.contains(hit) || hit.contains(el)) ? { left, top, right, bottom } : null;
}

// The scrolling box around an element, when that box itself is in view
function scrollerOf(el, layer) {
  if (el.getClientRects().length === 0) return null;
  for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(p).overflowY) && p.scrollHeight > p.clientHeight + 1) return seenPart(p, layer) ? p : null;
  }
  return null;
}

// { el, part } of the element of a tip; part is null while it has to be scrolled to first
function findTarget(at, layer) {
  const all = [...document.querySelectorAll(at)];
  for (const el of all) { const part = seenPart(el, layer); if (part) return { el, part }; }
  const el = all.find((x) => scrollerOf(x, layer));
  return el ? { el, part: null } : null;
}

const LOOK_MS = 250;
const RING = 4; // px around the element

// screen: see helpTips.js. paused: something is loading. turned: the app is drawn turned by 90 degrees (theme.js)
export default function HelpTips({ tips: { on, closed, close, hide }, screen: { tile, has, comparing, touch, byItself }, paused, turned }) {
  const layer = useRef(null);
  const bubble = useRef(null);
  const current = useRef(null); // { id, el } of the tip shown now
  const scrolledTo = useRef(null); // id of the tip that was scrolled to: only once, then the person scrolls
  const [shown, setShown] = useState(null); // { tip, rest: [id], target }
  const [size, setSize] = useState({ width: 288, height: 150 });
  const active = on && !paused;

  useEffect(() => {
    if (!active) return undefined;
    const look = () => {
      if (document.hidden || !layer.current) return;
      const found = new Map();
      const next = nextTip(closed, { tile, has, comparing, touch, byItself }, (t) => {
        const target = findTarget(t.at, layer.current);
        if (target) found.set(t.id, target);
        return Boolean(target);
      });
      const { el, part } = found.get(next?.tip.id) ?? {};
      current.current = part ? { id: next.tip.id, el } : null;
      if (el && !part && scrolledTo.current !== next.tip.id) {
        scrolledTo.current = next.tip.id;
        el.scrollIntoView({ block: 'center', behavior: 'smooth' });
      }
      // On a phone the PDF page is wider than the screen, and the layer with it: hence clientWidth below
      const box = layer.current.getBoundingClientRect();
      const target = part && (turned
        ? { left: part.top - box.top, top: box.right - part.right, width: part.bottom - part.top, height: part.right - part.left }
        : { left: part.left - box.left, top: part.top - box.top, width: part.right - part.left, height: part.bottom - part.top });
      const now = part ? { tip: next.tip, rest: next.rest.map((t) => t.id), target, room: { width: turned ? layer.current.offsetWidth : Math.min(layer.current.offsetWidth, document.documentElement.clientWidth), height: layer.current.offsetHeight } } : null;
      setShown((old) => (JSON.stringify(old) === JSON.stringify(now) ? old : now));
    };
    // The app changes in many ways (panels, map, data that arrives), so it looks again and again; it costs very little
    const soon = requestAnimationFrame(look);
    const timer = setInterval(look, LOOK_MS);
    window.addEventListener('scroll', look, true);
    window.addEventListener('resize', look);
    // Whoever uses the element has understood it
    const onClick = (e) => { if (current.current?.el.contains(e.target)) close([current.current.id]); };
    document.addEventListener('click', onClick, true);
    return () => {
      cancelAnimationFrame(soon);
      clearInterval(timer);
      window.removeEventListener('scroll', look, true);
      window.removeEventListener('resize', look);
      document.removeEventListener('click', onClick, true);
    };
  }, [active, closed, close, tile, has, comparing, touch, byItself, turned]);

  const visible = active && shown && !closed.includes(shown.tip.id) ? shown : null;
  const id = visible?.tip.id;
  useLayoutEffect(() => {
    const el = bubble.current;
    if (!el) return undefined;
    const next = { width: el.offsetWidth, height: el.offsetHeight };
    setSize((old) => (old.width === next.width && old.height === next.height ? old : next));
    // A press here is not one outside the menu, which would close it (native: the menu listens on the document)
    const keep = (e) => e.stopPropagation();
    el.addEventListener('pointerdown', keep);
    return () => el.removeEventListener('pointerdown', keep);
  }, [id, visible?.rest.length]);

  if (!active) return null;
  const at = visible && placeTip(visible.target, size, visible.room);
  // Fixed colours, the same in dark mode, and the rest of the screen darker: the box must stand out from the app below it.
  // The dark part does not block anything
  return createPortal(
    <div ref={layer} className={`no-print pointer-events-none fixed inset-0 z-[3500] ${turned ? 'force-landscape !overflow-hidden' : ''}`}>
      {visible && (
        <>
          <span aria-hidden="true" className="absolute rounded-xl border-[3px] border-[#fbbf24] shadow-[0_0_0_200vmax_rgba(15,23,42,.4)]"
            style={{ left: visible.target.left - RING, top: visible.target.top - RING, width: visible.target.width + 2 * RING, height: visible.target.height + 2 * RING }} />
          <div ref={bubble} key={id} role="dialog" aria-label={`Help: ${visible.tip.title}`} style={at}
            className="help-tip pointer-events-auto absolute w-72 max-w-[calc(100%-16px)] rounded-2xl border-2 border-[#fbbf24] bg-[#1e3a8a] p-3 text-sm text-[#fff] shadow-2xl">
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1 text-base font-semibold">{visible.tip.title}</p>
              <button type="button" aria-label="Close this tip" onClick={() => close([id])} className="-mr-1.5 -mt-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg hover:bg-[#fff]/15">
                <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
              </button>
            </div>
            <p className="mt-0.5" aria-live="polite">{visible.tip.text}</p>
            <div className="mt-2 flex items-center justify-between gap-2">
              {visible.rest.length > 0
                ? <button type="button" className="py-1.5 text-left text-xs underline" onClick={() => close([id, ...visible.rest])}>Skip {visible.tip.group} ({visible.rest.length + 1})</button>
                : <span className="text-xs text-[#dbeafe]">{visible.tip.group}</span>}
              <button type="button" className="shrink-0 rounded-lg bg-[#fbbf24] px-4 py-1.5 font-semibold text-[#0f172a] hover:bg-[#fcd34d]" onClick={() => close([id])}>{visible.rest.length > 0 ? 'Next' : 'Got it'}</button>
            </div>
            <div className="mt-2 border-t border-[#fff]/30 pt-1.5 text-xs">
              <button type="button" className="py-1 font-semibold underline" onClick={hide}>Hide all tooltips for now</button>
              <p className="text-[#dbeafe]">You can always switch them on again in the menu ☰ at the top right.</p>
            </div>
          </div>
        </>
      )}
    </div>, document.body);
}
