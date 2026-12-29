// Compare, opened from the Route step: which two of the routes found stand side by side, and which one to plan
import { BTN_PRIMARY, BTN_SECONDARY, CARD } from './ui.jsx';

const COLOR = { a: '#2563eb', b: '#ea580c' }; // as in CompareTab.jsx
const Letter = ({ side }) => (
  <span className="inline-flex shrink-0 items-center justify-center w-5 h-5 rounded-full text-xs font-bold" style={{ background: COLOR[side], color: '#fff' }}>{side.toUpperCase()}</span>
);
const text = (r) => `${r.label} · ${r.route.km.toFixed(1)} km`;
const SELECT = 'min-w-0 border border-slate-300 rounded-lg px-2 py-1.5 bg-white';

// list: [{ label, route }]; a, b: which of them; b null: another file or plan (`other`: its name, or '' until it is chosen)
export function FoundPicker({ list, a, b, other, reversed, onA, onB, onReverse }) {
  return (
    <div className={`${CARD} !py-3 mb-4 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm`}>
      <label className="inline-flex items-center gap-2 min-w-0"><Letter side="a" />
        <select className={SELECT} aria-label="Route A" value={a} onChange={(e) => onA(Number(e.target.value))}>
          {list.map((r, i) => <option key={i} value={i} disabled={i === b}>{text(r)}</option>)}
        </select>
      </label>
      <label className="inline-flex items-center gap-2 min-w-0"><Letter side="b" />
        <select className={SELECT} aria-label="Route B" value={b ?? 'other'} onChange={(e) => onB(e.target.value === 'other' ? null : Number(e.target.value))}>
          {list.map((r, i) => i !== a && <option key={i} value={i}>{text(r)}</option>)}
          <option value="other">{b === null && other ? other : 'Another file or recent plan…'}</option>
        </select>
      </label>
      {b === null && other && <button type="button" className="text-emerald-700 underline" onClick={() => onB(null)}>Change</button>}
      {(reversed || (b === null && other)) && <button type="button" className="text-emerald-700 underline" onClick={onReverse}>Switch direction{reversed ? ' back' : ''}</button>}
    </div>
  );
}

// What to do after comparing. names: { a, b }; onPlanB is missing when B is another file or plan
export function FoundChoice({ names, onPlanA, onPlanB, onOpenB }) {
  return (
    <div className="flex flex-wrap gap-2">
      <button type="button" className={BTN_PRIMARY} onClick={onPlanA}>Plan {names.a}</button>
      {onPlanB ? <button type="button" className={BTN_PRIMARY} onClick={onPlanB}>Plan {names.b}</button>
        : <button type="button" className={BTN_SECONDARY} onClick={onOpenB}>Open {names.b}</button>}
    </div>
  );
}
