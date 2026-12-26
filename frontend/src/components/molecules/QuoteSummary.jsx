import { useState } from 'react';
import { useT } from '../../i18n/index.js';
import { cx } from '../../utils/cx.js';
import { isSameJakartaDay } from '../../utils/dates.js';
import { directionToneClass } from '../atoms/direction.js';
import { ChangeMark } from '../atoms/ChangeMark.jsx';
import { MoneyText } from '../atoms/MoneyText.jsx';
import { StockLogo } from '../atoms/StockLogo.jsx';
import { Timestamp } from '../atoms/Timestamp.jsx';
import { COMPONENT_MESSAGES } from '../messages.js';
import { Skeleton } from './Skeleton.jsx';

/** Same Jakarta day as "now": time only ("14.05 WIB"); any other day: date and time. */
function asOfKind(asOf, now) {
  try {
    return isSameJakartaDay(asOf, now) ? 'time' : 'datetime';
  } catch {
    return 'datetime'; // invalid values are reported by Timestamp itself
  }
}

/**
 * Summary card for one instrument quote (FigCraft "Detail saham" header).
 * It only displays what it is given: prices are canonical money strings, the percentage is
 * pre-formatted text from the caller (the percentage source is NOT DOCUMENTED yet), and
 * nothing is computed here. A missing price shows "Belum tersedia", never zero.
 * A new fresh price of the same instrument replaces the old one at once; a mark beside it fades once.
 *
 * @param {object} props
 * @param {string} props.symbol e.g. "BNSA"
 * @param {string} [props.name] e.g. "PT Bank Nusa Sentosa Tbk (SIM)"
 * @param {string | null} [props.price] canonical money string
 * @param {{ amount: string | null, percent?: string | null } | null} [props.change] amount is signed canonical money
 * @param {string | null} [props.asOf] UTC instant when the price applies. Shown as time only
 *   ("14.05 WIB") when it falls on the same Asia/Jakarta day as `now`, otherwise as date and time.
 * @param {string | Date} [props.now] the reference "today" for the caption (UTC instant string or Date).
 *   Defaults to the moment the component first rendered. Pass it from a clock owned by the app/tests.
 * @param {string} [props.caption] text before the time, e.g. "dari penutupan kemarin, harga sintetis"
 * @param {React.ReactNode} [props.status] e.g. a StatusBadge
 * @param {React.ReactNode} [props.actions] e.g. a Button
 * @param {boolean} [props.stale=false] shows a "data may have changed" note
 * @param {string} [props.staleMessage]
 * @param {boolean} [props.loading=false]
 * @param {string} [props.className]
 */
export function QuoteSummary({
  symbol,
  name,
  price,
  change,
  asOf,
  now,
  caption,
  status,
  actions,
  stale = false,
  staleMessage,
  loading = false,
  className,
}) {
  const t = useT(COMPONENT_MESSAGES);
  const [mountedAt] = useState(() => new Date());
  // FigCraft cards are flat on the page background, so no shadow here (review decision K).
  const cardClass = cx('rounded-card bg-panel p-4 md:p-6 lg:px-8', className);

  if (loading) {
    return (
      <section aria-label={t('quote.label', { symbol })} aria-busy="true" className={cx(cardClass, 'flex min-h-28 flex-col justify-center gap-3')}>
        <p role="status" className="text-label text-ink-2">{t('quote.loading')}</p>
        <Skeleton shape="text" rows={1} className="max-w-sm" />
      </section>
    );
  }

  return (
    <section aria-label={t('quote.label', { symbol })} className={cardClass}>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-6">
        <div className="flex items-center gap-4">
          <StockLogo symbol={symbol} size="lg" />
          <div className="min-w-0">
            <p className="text-section font-bold text-ink">{symbol}</p>
            {name ? <p className="text-label text-ink-2">{name}</p> : null}
          </div>
        </div>

        <div aria-hidden="true" className="hidden w-px self-stretch bg-line lg:block" />

        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <div className="relative w-fit max-w-full">
            <MoneyText value={price} symbol={false} size="display" />
            <ChangeMark key={symbol} value={price} paused={stale} className="inset-y-1.5 -right-3" />
          </div>
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            {change ? (
              <span className={cx('flex flex-wrap items-baseline gap-x-2 text-label font-bold', directionToneClass(change.amount))}>
                <MoneyText value={change.amount} symbol={false} signed tone="auto" size="label" className="font-bold" />
                {change.percent ? <span>({change.percent})</span> : null}
              </span>
            ) : (
              <span className="text-label text-ink-2">{t('quote.noChange')}</span>
            )}
            {caption || asOf ? (
              <span className="text-caption text-ink-3">
                {caption ? `${caption} ` : ''}
                <Timestamp value={asOf} kind={asOfKind(asOf, now ?? mountedAt)} />
              </span>
            ) : null}
          </div>
        </div>

        {status || actions ? (
          <div className="flex flex-wrap items-center gap-3 lg:justify-end">
            {status}
            {actions}
          </div>
        ) : null}
      </div>

      {stale ? (
        <p role="note" className="mt-4 rounded-lg bg-warning-soft px-4 py-3 text-label text-warning">
          {staleMessage ?? t('quote.stale')}
        </p>
      ) : null}
    </section>
  );
}
