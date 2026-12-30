// Compare, opened from the Route step: which two or three of the routes found stand side by side, and which one to plan
import { BTN_PRIMARY, BTN_SECONDARY, CARD } from './ui.jsx';
import { BinIcon, KeepIcon } from './RoutePills.jsx';

const COLOR = { a: '#2563eb', b: '#ea580c', c: '#0f9d77' }; // as in CompareTab.jsx
const Letter = ({ side }) => (
  <span className="inline-flex shrink-0 items-center justify-center w-5 h-5 rounded-full text-xs font-bold" style={{ background: COLOR[side], color: '#fff' }}>{side.toUpperCase()}</span>
);
const text = (r) => `${r.label} · ${r.route.km.toFixed(1)} km`;
const SELECT = 'min-w-0 border border-slate-300 rounded-lg px-2 py-1.5 bg-white';
const SIDE = 'inline-flex min-w-0 max-w-full items-center gap-1';

// list: [{ label, route }]; isGone(i): removed since; onRemove(i): missing for the last one. a, b, c: which of them. b null: another file or plan (`other`: its name, or '' until it is
// chosen); c null: only two. reversed, onReverse: for that other file
export function FoundPicker({ list, isGone, a, b, c, other, reversed, onPick, onReverse, onRemove }) {
  const bin = (i) => i !== null && onRemove && (
    <button type="button" data-help="compare-remove" className="shrink-0 rounded-lg p-2 text-red-700 hover:bg-red-600/10" aria-label={`Remove ${list[i].label}`} title={`Remove ${list[i].label}. You can undo it`} onClick={() => onRemove(i)}><BinIcon /></button>
  );
  const choices = (own, others) => list.map((r, i) => !isGone(i) && (i === own || !others.includes(i)) && <option key={i} value={i}>{text(r)}</option>);
  return (
    <div data-help="compare-pick" className={`${CARD} !py-3 mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm`}>
      <span className={SIDE}><label className="inline-flex items-center gap-2 min-w-0"><Letter side="a" />
        <select className={SELECT} aria-label="Route A" value={a} onChange={(e) => onPick({ a: Number(e.target.value) })}>{choices(a, [b, c])}</select>
      </label>{bin(a)}</span>
      <span className={SIDE}><label className="inline-flex items-center gap-2 min-w-0"><Letter side="b" />
        <select className={SELECT} aria-label="Route B" value={b ?? 'other'} onChange={(e) => onPick({ b: e.target.value === 'other' ? null : Number(e.target.value) })}>
          {choices(b, [a, c])}
          <option value="other">{b === null && other ? other : 'Another file or recent plan…'}</option>
        </select>
      </label>{bin(b)}</span>
      {b === null && other && <button type="button" className="text-emerald-700 underline" onClick={() => onPick({ b: null })}>Change</button>}
      {b === null && other && <button type="button" className="text-emerald-700 underline" onClick={onReverse}>Switch direction{reversed ? ' back' : ''}</button>}
      {list.filter((_, i) => !isGone(i)).length > 2 && (
        <span className={SIDE}><label className="inline-flex items-center gap-2 min-w-0"><Letter side="c" />
          <select className={SELECT} aria-label="Route C" value={c ?? 'none'} onChange={(e) => onPick({ c: e.target.value === 'none' ? null : Number(e.target.value) })}>
            {choices(c, [a, b])}
            <option value="none">No third route</option>
          </select>
        </label>{bin(c)}</span>
      )}
    </div>
  );
}

// What to do after comparing. names: { a, b, c? }; plans: [side, action] of the routes found; onOpenB: B is another file or plan.
// keeps: [side, action] to go on with one route and remove the others
export function FoundChoice({ names, plans, keeps, onOpenB }) {
  return (
    <div className="grid gap-3">
    {keeps.length > 0 && (
      <div data-help="compare-keep">
        <h3 className="mb-2 font-semibold text-slate-900">Continue with one route and remove the others</h3>
        <div className="flex flex-wrap gap-2">
          {keeps.map(([side, onKeep]) => <button key={side} type="button" className={`${BTN_PRIMARY} inline-flex items-center gap-2`} onClick={onKeep}><KeepIcon />Continue with {names[side]}</button>)}
        </div>
        <h3 className="mt-4 font-semibold text-slate-900">Or keep all routes</h3>
      </div>
    )}
    <div className="flex flex-wrap gap-2">
      {plans.map(([side, onPlan]) => <button key={side} type="button" className={keeps.length ? BTN_SECONDARY : BTN_PRIMARY} onClick={onPlan}>Plan {names[side]}</button>)}
      {onOpenB && <button type="button" className={BTN_SECONDARY} onClick={onOpenB}>Open {names.b}</button>}
    </div>
    </div>
  );
}
