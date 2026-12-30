// Compare, opened from the Route step: which two or three of the routes found stand side by side, and which one to plan
import { BTN_PRIMARY, BTN_SECONDARY, CARD } from './ui.jsx';

const COLOR = { a: '#2563eb', b: '#ea580c', c: '#0f9d77' }; // as in CompareTab.jsx
const Letter = ({ side }) => (
  <span className="inline-flex shrink-0 items-center justify-center w-5 h-5 rounded-full text-xs font-bold" style={{ background: COLOR[side], color: '#fff' }}>{side.toUpperCase()}</span>
);
const text = (r) => `${r.label} · ${r.route.km.toFixed(1)} km`;
const SELECT = 'min-w-0 border border-slate-300 rounded-lg px-2 py-1.5 bg-white';

// list: [{ label, route }]; a, b, c: which of them. b null: another file or plan (`other`: its name, or '' until it is
// chosen); c null: only two. reversed, onReverse: for that other file
export function FoundPicker({ list, a, b, c, other, reversed, onPick, onReverse }) {
  const choices = (own, others) => list.map((r, i) => (i === own || !others.includes(i)) && <option key={i} value={i}>{text(r)}</option>);
  return (
    <div data-help="compare-pick" className={`${CARD} !py-3 mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm`}>
      <label className="inline-flex items-center gap-2 min-w-0"><Letter side="a" />
        <select className={SELECT} aria-label="Route A" value={a} onChange={(e) => onPick({ a: Number(e.target.value) })}>{choices(a, [b, c])}</select>
      </label>
      <label className="inline-flex items-center gap-2 min-w-0"><Letter side="b" />
        <select className={SELECT} aria-label="Route B" value={b ?? 'other'} onChange={(e) => onPick({ b: e.target.value === 'other' ? null : Number(e.target.value) })}>
          {choices(b, [a, c])}
          <option value="other">{b === null && other ? other : 'Another file or recent plan…'}</option>
        </select>
      </label>
      {b === null && other && <button type="button" className="text-emerald-700 underline" onClick={() => onPick({ b: null })}>Change</button>}
      {b === null && other && <button type="button" className="text-emerald-700 underline" onClick={onReverse}>Switch direction{reversed ? ' back' : ''}</button>}
      {list.length > 2 && (
        <label className="inline-flex items-center gap-2 min-w-0"><Letter side="c" />
          <select className={SELECT} aria-label="Route C" value={c ?? 'none'} onChange={(e) => onPick({ c: e.target.value === 'none' ? null : Number(e.target.value) })}>
            {choices(c, [a, b])}
            <option value="none">No third route</option>
          </select>
        </label>
      )}
    </div>
  );
}

// What to do after comparing. names: { a, b, c? }; plans: [side, action] of the routes found; onOpenB: B is another file or plan
export function FoundChoice({ names, plans, onOpenB }) {
  return (
    <div className="flex flex-wrap gap-2">
      {plans.map(([side, onPlan]) => <button key={side} type="button" className={BTN_PRIMARY} onClick={onPlan}>Plan {names[side]}</button>)}
      {onOpenB && <button type="button" className={BTN_SECONDARY} onClick={onOpenB}>Open {names.b}</button>}
    </div>
  );
}
