import { useRef } from 'react';
import { Button } from '../../components/index.js';

export const AREA = 'mo-tint w-full rounded-md border border-ink-3 bg-panel px-4 py-3 text-body text-ink focus-box min-h-28 resize-y disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-ink-3';
export const FIELD = 'mo-tint min-h-11 w-full rounded-md border border-ink-3 bg-panel px-4 py-2 text-body text-ink focus-box disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-ink-3';

/** The answer of the server to a refused write, as a short alert (our own words, never the server's text). */
export function RefusalAlert({ refusal, onRefresh, refreshLabel = 'Muat ulang' }) {
  if (!refusal) return null;
  return (
    <div role="alert" className="flex flex-col items-start gap-2 rounded-md bg-loss-soft px-4 py-3 text-label text-loss">
      <p><span className="font-bold">Ditolak: </span>{refusal.message}</p>
      {refusal.refreshHelps && onRefresh ? <Button variant="link" onClick={onRefresh}>{refreshLabel}</Button> : null}
    </div>
  );
}

/** A label and its value in a description list. */
export function Fact({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption text-ink-2">{label}</dt>
      <dd className="min-w-0 break-words text-label font-bold text-ink">{children}</dd>
    </div>
  );
}

/** One radio choice, at least 44 px high, the meaning in words. */
export function Choice({ name, value, checked, disabled, onChange, title, children }) {
  return (
    <label className={`flex min-h-11 items-start gap-3 rounded-md border border-ink-3 p-3 ${disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer'} ${checked ? 'bg-bg' : 'bg-panel'}`}>
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={onChange} className="mt-1 h-5 w-5 shrink-0" />
      <span className="min-w-0"><span className="block font-bold text-ink">{title}</span><span className="block text-caption text-ink-2">{children}</span></span>
    </label>
  );
}

/** "Peran Anda: ..." (FigCraft Riset): a quiet band under the title. It is drawn only on a page that only a Penerbit riset reaches, so it states a fact of the route; it reads nothing and sends nothing. */
export function ResearchRoleLine({ children }) {
  return <p data-research-role className="rounded-md border border-line bg-primary-soft px-4 py-3 text-label text-ink">{children}</p>;
}

/**
 * The tabs of a document page (WAI-ARIA tabs, automatic activation): arrow keys, Home and End move between them, only the active one is in the tab order. Which tab is active is the caller's (the address carries it); this only draws and reports.
 * The panel it controls has the id `${idBase}-panel-${key}` and is labelled by `${idBase}-tab-${key}`.
 * @param {{ tabs: { key: string, label: string }[], active: string, onChange: (key: string) => void, idBase: string, label: string }} props
 */
export function TabBar({ tabs, active, onChange, idBase, label }) {
  const refs = useRef({});
  const go = (index) => {
    const tab = tabs[(index + tabs.length) % tabs.length];
    onChange(tab.key);
    refs.current[tab.key]?.focus();
  };
  const onKeyDown = (event, index) => {
    if (event.key === 'ArrowRight') go(index + 1);
    else if (event.key === 'ArrowLeft') go(index - 1);
    else if (event.key === 'Home') go(0);
    else if (event.key === 'End') go(tabs.length - 1);
    else return;
    event.preventDefault();
  };
  return (
    <div role="tablist" aria-label={label} className="flex flex-wrap gap-1 border-b border-line">
      {tabs.map((tab, index) => {
        const selected = tab.key === active;
        return (
          <button
            key={tab.key}
            ref={(node) => { refs.current[tab.key] = node; }}
            type="button"
            role="tab"
            id={`${idBase}-tab-${tab.key}`}
            aria-selected={selected}
            aria-controls={`${idBase}-panel-${tab.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={`focus-ring min-h-11 min-w-11 rounded-t-md border-b-4 px-4 text-label font-bold ${selected ? 'border-ink bg-panel text-ink' : 'border-transparent text-ink-2'}`}
          >
            {tab.label}
          </button>
        );
      })}
    </div>
  );
}
