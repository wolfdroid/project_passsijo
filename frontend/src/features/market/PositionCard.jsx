import { ErrorState, LoadingState, MoneyText, Reveal } from '../../components/index.js';
import { describeSectionError } from '../dashboard/dashboardModel.js';
import { Card } from './Card.jsx';
import { Missing } from './Missing.jsx';
import { NUMBER_ID } from './format.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { MARKET_MESSAGES } from './messages.js';


function Row({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  );
}

/** Whole lots when the quantity divides by the lot size; otherwise the shares alone (never a rounded lot). */
function holding(t, shares, lotSize) {
  const text = t('holding.shares', { count: NUMBER_ID.format(shares) });
  return lotSize !== null && shares % lotSize === 0 ? t('holding.lots', { lots: NUMBER_ID.format(shares / lotSize), shares: text }) : text;
}

/**
 * "Posisi Anda" (FigCraft "Detail saham"): what the customer holds of this instrument in the selected account and run. It draws the state of the read: loading,
 * failed (with its own retry), no account or run to read for, nothing held, or the position. What is not given is "Belum tersedia". "Jual" turns the order ticket of the page to selling; it is there only when there is a ticket and something that may be sold (the server checks the order itself).
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'unavailable' | 'none' | 'ready', reason?: 'noAccount' | 'noRun', error?: any, retry?: () => void, retrying?: boolean,
 *   data?: { shares: number, sellableShares: number | null, averageCost: string | null, unrealizedProfitLoss: string | null } }} props.section
 * @param {number | null} props.lotSize shares per lot
 * @param {(() => void) | null} [props.onSell] turns the ticket to selling; null = the page has no ticket to fill in
 */
export function PositionCard({ section, lotSize, onSell = null }) {
  const t = useT(MARKET_MESSAGES);
  const language = useLanguage();
  const canSell = onSell !== null && section.status === 'ready' && section.data.sellableShares !== 0;
  return (
    <Card labelledBy="posisi-anda-title">
      <div className="-my-1.5 flex min-h-11 items-center justify-between gap-3">
        <h2 id="posisi-anda-title" className="text-section text-ink">{t('position.title')}</h2>
        {canSell ? <button type="button" onClick={onSell} className="mo-ulink focus-ring -mx-1 min-h-11 min-w-11 cursor-pointer rounded-sm px-1 text-right text-label font-bold text-ink underline">{t('position.sell')}</button> : null}
      </div>
      <Reveal status={section.status}>
        {section.status === 'loading' ? <LoadingState embedded label={t('position.loading')} shape="facts" rows={4} className="mt-3 min-h-24" /> : null}
        {section.status === 'error' ? (
          <ErrorState embedded className="mt-3" title={t('position.error')} message={describeSectionError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying === true} />
        ) : null}
        {section.status === 'unavailable' ? <p className="mt-3 text-body text-ink-2">{['noAccount', 'noRun'].includes(section.reason) ? t(`position.${section.reason}`) : null}</p> : null}
        {section.status === 'none' ? <p className="mt-3 text-body text-ink-2">{t('position.none')}</p> : null}
        {section.status === 'ready' ? (
          <dl className="mt-3 divide-y divide-line text-body">
            <Row label={t('position.held')}>{holding(t, section.data.shares, lotSize)}</Row>
            <Row label={t('position.sellable')}>{section.data.sellableShares === null ? <Missing /> : holding(t, section.data.sellableShares, lotSize)}</Row>
            <Row label={t('position.average')}>{section.data.averageCost === null ? <Missing /> : <MoneyText value={section.data.averageCost} symbol={false} className="font-bold" />}</Row>
            <Row label={t('position.unrealized')}>{section.data.unrealizedProfitLoss === null ? <Missing /> : <MoneyText value={section.data.unrealizedProfitLoss} symbol={false} tone="auto" signed className="font-bold" />}</Row>
          </dl>
        ) : null}
      </Reveal>
    </Card>
  );
}
