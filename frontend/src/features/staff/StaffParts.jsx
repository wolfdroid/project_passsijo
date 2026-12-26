import { useId, useRef } from 'react';
import { Button, EmptyState, ErrorState, Icon, InlineNotice, LoadingState, ModalFrame, Spinner, StaleNotice } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { cx } from '../../utils/cx.js';
import { STAFF_MESSAGES } from './messages.js';
import { describeStaffReadError, pagesOf } from './staffModel.js';
import { StaffLink } from './StaffLink.jsx';

/**
 * The parts every staff page is built from, so the pages share one look: spacing 8/12/20/32 and columns 1.618:1 (golden ratio), six rows per list, icons (Material Symbols) in place of labels where the value explains itself.
 * Nothing here fetches or sends; the words come in ready, except the few in messages.js that are the same everywhere.
 */

export const PAGE = 'mx-auto flex w-full max-w-6xl flex-col gap-5';
export const CARD = 'min-w-0 rounded-card bg-panel p-5 shadow-card';
export const GOLDEN = 'grid items-start gap-5 xl:grid-cols-[minmax(0,1.618fr)_minmax(0,1fr)]';
export const LIST = 'grid gap-3 xl:grid-cols-2';

const BOX = 'mo-tint w-full rounded-md border border-ink-3 bg-panel px-4 text-body text-ink focus-box disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-ink-3';
export const FIELD = `${BOX} min-h-11 py-2`;
export const AREA = `${BOX} min-h-28 resize-y py-3`;
export const SHORT_AREA = `${BOX} min-h-16 resize-y py-3`;

const TILES = { calm: 'bg-primary-soft text-primary-ink', quiet: 'bg-bg text-ink-2', attention: 'bg-warning-soft text-warning', danger: 'bg-loss-soft text-loss' };

/** A square with an icon: the first thing the eye finds in a card. Decoration only; the words beside it say the same. */
export function IconTile({ name, tone = 'calm' }) {
  return <span aria-hidden="true" className={cx('inline-flex size-11 shrink-0 items-center justify-center rounded-md', TILES[tone])}><Icon name={name} size={24} /></span>;
}

/** A round button with only an icon; its name is read out and shown as a tooltip, so it has the same size in every language. */
export function IconButton({ icon, label, busy = false, disabled = false, onClick }) {
  return (
    <button
      type="button"
      data-tip={label}
      disabled={disabled}
      aria-busy={busy ? 'true' : undefined}
      onClick={busy ? undefined : onClick}
      className="mo-control mo-tint mo-tip mo-tip-end focus-ring inline-flex size-11 shrink-0 items-center justify-center rounded-pill border border-ink-3 bg-panel text-ink hover:bg-bg disabled:cursor-not-allowed disabled:border-line disabled:text-ink-3"
    >
      <span className="mo-face">{busy ? <Spinner size="sm" decorative /> : <Icon name={icon} size={24} />}</span>
      <span className="sr-only">{label}</span>
    </button>
  );
}

/**
 * The top of a page: the way back, the h1 and one short sentence, and the refresh button. The header of the layout already shows the name of a menu page, so `title` is drawn only on a detail page (`back` given) and read out otherwise.
 * @param {{ title: string, headingId?: string, lead?: import('react').ReactNode, back?: { to: string, label: string }, read?: { retry: () => void, refreshing?: boolean } | null, children?: import('react').ReactNode }} props `read`: null hides the refresh button
 */
export function PageTop({ title, headingId, lead, back, read = null, children }) {
  const t = useT(STAFF_MESSAGES);
  return (
    <div className="flex min-w-0 items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        {back ? <StaffLink to={back.to}><Icon name="arrow-back" size={20} className="mr-1.5" />{back.label}</StaffLink> : null}
        <h1 id={headingId} tabIndex={headingId ? -1 : undefined} className={back ? 'break-words text-section font-bold sm:text-page text-ink focus:outline-none' : 'sr-only focus:outline-none'}>{title}</h1>
        {lead ? <p className="flex min-h-11 items-center text-body text-ink-2">{lead}</p> : null}
      </div>
      {children}
      {read ? <IconButton icon="refresh" label={t(read.refreshing ? 'reloading' : 'reload')} busy={read.refreshing === true} onClick={read.retry} /> : null}
    </div>
  );
}

/** "Peran Anda: …": what this session may do on the page, in one line under its top. `area` ("ops", "research") names it for tests. */
export function RoleLine({ area, children }) {
  return (
    <p {...{ [`data-${area}-role`]: true }} className="flex items-start gap-2 rounded-md border border-line bg-primary-soft px-4 py-3 text-label text-ink">
      <Icon name="admin-panel-settings" size={20} className="shrink-0 text-primary-ink" /><span className="min-w-0">{children}</span>
    </p>
  );
}

/** What a read that is not (freshly) ready says: loading, failed with its retry, or the last refresh failed. `title` names what could not be loaded; `message` replaces the words of the failure. */
export function ReadState({ read, loadingLabel, title, message, shape = 'text', rows = 4, asOf }) {
  const t = useT(STAFF_MESSAGES);
  const language = useLanguage();
  if (read.status === 'loading') return <LoadingState label={loadingLabel} shape={shape} rows={rows} />;
  if (read.status === 'error') return <ErrorState title={title} message={message ?? describeStaffReadError(read.error, language)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} />;
  if (read.status === 'ready' && read.stale) return <StaleNotice asOf={asOf} message={t('stale')} onRefresh={read.retry} refreshing={read.refreshing} />;
  return null;
}

/** An empty list: on a later page the list only changed since, so it offers the first page. */
export function EmptyList({ page, onPage, title, description }) {
  const t = useT(STAFF_MESSAGES);
  if (page > 1) return <EmptyState embedded title={t('emptyPage')} description={t('emptyPageText')} action={<Button variant="secondary" onClick={() => onPage(1)}>{t('firstPage')}</Button>} />;
  return <EmptyState embedded title={title} description={description} />;
}

/** The result of a write that could not be established, with the ONE safe action: read again (nothing is sent). */
export function UncertainNotice({ label, onRefresh, refreshing, onDismiss, children }) {
  const t = useT(STAFF_MESSAGES);
  return <InlineNotice tone="uncertain" action={{ label: refreshing ? t('reloading') : (label ?? t('readOnlyReload')), onClick: onRefresh, disabled: refreshing }} onDismiss={onDismiss}>{children}</InlineNotice>;
}

/** The head of a card: icon, title, and what belongs at its end (a badge, a link). */
export function CardHead({ icon, tone, id, title, level: Heading = 'h2', children }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      <IconTile name={icon} tone={tone} />
      <Heading id={id} className="min-w-0 flex-1 break-words text-sub font-bold text-ink">{title}</Heading>
      {children}
    </div>
  );
}

/** A label and its value in a description list. */
export function Fact({ icon, label, children }) {
  return (
    <div className="flex min-w-0 items-start gap-2">
      {icon ? <Icon name={icon} size={20} className="mt-0.5 text-ink-3" /> : null}
      <div className="flex min-w-0 flex-col gap-0.5">
        <dt className="text-caption text-ink-2">{label}</dt>
        <dd className="m-0 min-w-0 break-words text-label font-bold text-ink">{children}</dd>
      </div>
    </div>
  );
}

/** Label and value at the two ends of one line, for a short list of facts. */
export function FactRows({ rows }) {
  return (
    <dl className="m-0 flex flex-col divide-y divide-line">
      {rows.map((row) => (
        <div key={row.label} className="flex min-w-0 items-baseline justify-between gap-4 py-2">
          <dt className="max-w-1/2 shrink-0 break-words text-label text-ink-2">{row.label}</dt>
          <dd className="m-0 min-w-0 break-words text-right text-label font-bold text-ink">{row.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Small facts in one line, each behind an icon. The label is read out and is the tooltip, so `value` has to make sense without it. */
export function MetaLine({ items }) {
  return (
    <dl className="m-0 flex min-w-0 flex-wrap gap-x-4 gap-y-1 text-caption text-ink-2">
      {items.filter(Boolean).map((item) => (
        <div key={item.label} title={item.label} className="flex min-w-0 items-center gap-1.5">
          <Icon name={item.icon} size={16} />
          <dt className="sr-only">{item.label}</dt>
          <dd className="m-0 min-w-0 break-words">{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** One figure. While it is not there (`value` null) `children` stands in for it: a placeholder or a word, never a zero. The label keeps room for two lines, so the tiles stay equal in both languages. */
export function Stat({ label, value = null, tone = 'none', busy = false, children }) {
  return (
    <dl aria-busy={busy ? 'true' : undefined} className={cx('m-0 flex min-w-0 flex-col-reverse justify-end gap-1 rounded-md p-3', tone === 'attention' ? 'bg-warning-soft' : 'bg-bg')}>
      <dt className="min-h-9 break-words text-label text-ink-2">{label}</dt>
      <dd className="m-0 flex min-h-8 items-center">{value === null ? children : <span className="break-words text-section font-bold text-ink">{value}</span>}</dd>
    </dl>
  );
}

/** The place of a figure that is on its way. */
export function StatBone() {
  const t = useT(STAFF_MESSAGES);
  return <><span aria-hidden="true" className="mo-bone h-6 w-12" /><span className="sr-only">{t('loading')}</span></>;
}

/** Whether a switch is on, in words and colour; as wide in one language as in the other. */
export function SwitchState({ enabled }) {
  const t = useT(STAFF_MESSAGES);
  return (
    <span className={`inline-flex min-h-8 min-w-24 shrink-0 items-center justify-center gap-2 rounded-pill px-3 text-label font-bold ${enabled ? 'bg-gain-soft text-gain' : 'bg-warning-soft text-warning'}`}>
      <span aria-hidden="true" className="size-2 rounded-full bg-current" />
      {t(enabled ? 'on' : 'off')}
    </span>
  );
}

/** One row of a list: an icon, the title with its badge, a line of small facts and, when given, the actions. */
export function ListCard({ icon, tone, title, badge, meta, children }) {
  return (
    <li className={cx(CARD, 'flex items-start gap-3')}>
      <IconTile name={icon} tone={tone} />
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="min-w-0 flex-1 basis-40 break-words text-body font-bold text-ink">{title}</div>
          {badge}
        </div>
        <MetaLine items={meta} />
        {children}
      </div>
    </li>
  );
}

/** Text that is needed now and then: one line until it is opened (a native disclosure). */
export function More({ label, children }) {
  return (
    <details className="min-w-0">
      <summary className="focus-ring inline-flex min-h-11 cursor-pointer list-none items-center gap-1.5 rounded-sm text-label font-bold text-ink-2 hover:text-ink [&::-webkit-details-marker]:hidden">
        <span className="mo-chevron"><Icon name="chevron-right" size={20} /></span>
        {label}
      </summary>
      <div className="mo-enter flex min-w-0 flex-col gap-3 pb-2">{children}</div>
    </details>
  );
}

/** Something that is wrong now, in words. */
export function Alert({ children }) {
  return <p role="alert" className="rounded-md bg-loss-soft px-4 py-3 text-label text-loss">{children}</p>;
}

/** The answer of the server to a refused write, as a short alert (our own words, never the server's text). */
export function RefusalAlert({ refusal, onRefresh, refreshLabel }) {
  const t = useT(STAFF_MESSAGES);
  if (!refusal) return null;
  return (
    <div role="alert" className="flex flex-col items-start gap-2 rounded-md bg-loss-soft px-4 py-3 text-label text-loss">
      <p><span className="font-bold">{t('refused')}</span>{refusal.message}</p>
      {refusal.refreshHelps && onRefresh ? <Button variant="link" onClick={onRefresh}>{refreshLabel ?? t('reload')}</Button> : null}
    </div>
  );
}

/** One radio choice, at least 44 px high, the meaning in words; a destructive one has a dashed frame (its text says so too). */
export function Choice({ name, value, checked, disabled, onChange, icon, title, children, destructive = false }) {
  return (
    <label className={cx('focus-ring-within flex min-h-11 min-w-0 items-start gap-3 rounded-md p-3', disabled ? 'cursor-not-allowed opacity-70' : 'cursor-pointer', destructive ? 'border-2 border-dashed border-warning' : 'border border-ink-3', checked ? 'bg-primary-soft' : 'bg-panel')}>
      <input type="radio" name={name} value={value} checked={checked} disabled={disabled} onChange={onChange} className="mt-0.5 size-5 shrink-0" />
      <span className="min-w-0 flex-1"><span className="block font-bold text-ink">{title}</span>{children ? <span className="block text-caption text-ink-2">{children}</span> : null}</span>
      {icon ? <Icon name={icon} size={20} className={destructive ? 'text-warning' : 'text-ink-3'} /> : null}
    </label>
  );
}

/**
 * Tabs of equal width (WAI-ARIA tabs, automatic activation): arrow keys, Home and End move between them, only the active one is in the tab order. Which tab is active is the caller's; this only draws and reports. Two or four tabs.
 * @param {{ tabs: { key: string, label: string, icon: string }[], active: string, onChange: (key: string) => void, idBase: string, panelId?: string, label: string }} props
 */
export function TabBar({ tabs, active, onChange, idBase, panelId, label }) {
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
    <div role="tablist" aria-label={label} className={cx('grid gap-1 rounded-md border border-line bg-panel p-1', tabs.length > 2 ? 'grid-cols-2 lg:grid-cols-4' : 'grid-cols-2')}>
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
            aria-controls={panelId ?? `${idBase}-panel-${tab.key}`}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cx('mo-tint focus-ring flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-sm px-2 text-label font-bold', selected ? 'bg-teal-deep text-on-deep' : 'text-ink-2 hover:bg-bg hover:text-ink')}
          >
            <Icon name={tab.icon} size={20} className="hidden sm:inline-block" />
            <span className="min-w-0">{tab.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Where a list is and the way to its other pages. `summary` is a sentence ("Halaman 1 dari 2, 8 kasus"). */
export function Pager({ label, summary, page, total, busy, onPage }) {
  const t = useT(STAFF_MESSAGES);
  const pages = pagesOf(total);
  return (
    <nav aria-label={label} className="flex min-h-11 items-center justify-between gap-3">
      <p role="status" className="text-label text-ink-2">{summary}</p>
      {pages > 1 || page > 1 ? (
        <div className="flex gap-2">
          <IconButton icon="chevron-left" label={t('previous')} disabled={page <= 1 || busy} onClick={() => onPage(page - 1)} />
          <IconButton icon="chevron-right" label={t('next')} disabled={page >= pages || busy} onClick={() => onPage(page + 1)} />
        </div>
      ) : null}
    </nav>
  );
}

/** The two buttons of a dialog: Cancel, and the confirmation that names what it does. They share the width on a phone. `onConfirm` left out: the confirmation submits the form it is in. */
export function DialogActions({ onClose, onConfirm, confirmLabel, loadingLabel, submitting, disabled }) {
  const t = useT(STAFF_MESSAGES);
  return (
    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
      <Button variant="secondary" onClick={onClose} disabled={submitting} className="sm:min-w-32">{t('cancel')}</Button>
      <Button type={onConfirm ? 'button' : 'submit'} onClick={onConfirm} loading={submitting} loadingLabel={loadingLabel ?? t('sending')} disabled={disabled} className="sm:min-w-52">{confirmLabel}</Button>
    </div>
  );
}

/**
 * The confirmation before a write. It names EXACTLY what will be changed (`facts`), says what will happen (`consequences`, one line each), may hold the reason or the fields of the step (`children`), and has ONE button that names the action. It
 * sends nothing itself: that button only calls `onConfirm`, once per press, and is off while the write is on the wire, or when `allowed` is false (the grant is gone, or the page changed since the person looked).
 *
 * @param {{ title: string, description: string, facts: { label: string, value: string }[], consequences: string[], children?: import('react').ReactNode, confirmLabel: string, warning?: string | null, allowed: boolean, notAllowedText?: string, submitting: boolean, refusal: { message: string, refreshHelps?: boolean } | null, onConfirm: () => void, onClose: () => void, onRefresh?: () => void, returnFocusId?: string }} props `warning`: what makes a destructive action destructive
 */
export function ConfirmDialog({ title, description, facts, consequences, children, confirmLabel, warning = null, allowed, notAllowedText, submitting, refusal, onConfirm, onClose, onRefresh, returnFocusId }) {
  const t = useT(STAFF_MESSAGES);
  const titleId = useId();
  const descriptionId = useId();
  return (
    <ModalFrame labelledBy={titleId} describedBy={descriptionId} returnFocusId={returnFocusId} onClose={onClose}>
      <h2 id={titleId} tabIndex={-1} className="text-section font-bold text-ink">{title}</h2>
      <p id={descriptionId} className="text-body text-ink-2">{description}</p>
      {warning ? <p className="flex items-start gap-2 rounded-md border-2 border-dashed border-warning bg-warning-soft px-3 py-2 text-label font-bold text-warning"><Icon name="warning" size={20} />{warning}</p> : null}
      {!allowed ? <Alert>{notAllowedText ?? t('notAllowed')}</Alert> : null}
      <dl className="m-0 grid gap-3 sm:grid-cols-2">{facts.map((fact) => <Fact key={fact.label} label={fact.label}>{fact.value}</Fact>)}</dl>
      <div className="flex flex-col gap-1">
        <p className="text-label font-bold text-ink">{t('consequences')}</p>
        <ul className="list-disc pl-5 text-body text-ink">{consequences.map((line) => <li key={line} className="min-w-0 break-words">{line}</li>)}</ul>
      </div>
      {children}
      <RefusalAlert refusal={refusal} onRefresh={onRefresh} refreshLabel={t('reviewAgain')} />
      <DialogActions onClose={onClose} onConfirm={onConfirm} confirmLabel={confirmLabel} submitting={submitting} disabled={!allowed} />
    </ModalFrame>
  );
}

/** A text a person wrote, as it was written. */
export function Quote({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-label font-bold text-ink">{label}</p>
      <p dir="auto" className="min-w-0 whitespace-pre-wrap break-words rounded-md bg-bg p-3 text-body text-ink">{children}</p>
    </div>
  );
}
