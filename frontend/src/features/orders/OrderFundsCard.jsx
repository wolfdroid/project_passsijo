import { MoneyText } from '../../components/index.js';
import { Card } from './Card.jsx';
import { Missing } from './Missing.jsx';
import { formatQuantity } from './orderFormat.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { ORDERS_MESSAGES } from './messages.js';


const MINUS = '\u2212';

function Row({ label, children, strong = false }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className={strong ? 'text-ink' : 'text-ink-2'}>{label}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  );
}

/**
 * "Dana untuk order ini" (FigCraft "Detail order"): the money held when the order was sent, the part used by the filled lots, and what is still held. The contract gives only what is
 * held NOW (orderDetailModel.js): `held` and `used` left out means the row is not drawn, null means "not available". Nothing is subtracted here. A sell order holds shares, not money
 * (`remainingShares`).
 *
 * @param {{ funds: null | { held?: string | null, used?: string | null, remaining?: string | null, remainingShares?: number, released?: boolean, usedLabel?: string, remainingLabel?: string }, lotSize?: number | null }} props
 */
export function OrderFundsCard({ funds, lotSize = null }) {
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  const shares = Number.isSafeInteger(funds?.remainingShares);
  const money = (value) => (value === null ? <Missing /> : <MoneyText value={value} />);
  return (
    <Card labelledBy="dana-title">
      <h2 id="dana-title" className="text-section text-ink">{t(shares ? 'funds.titleShares' : 'funds.title')}</h2>
      {funds === null ? (
        <p className="mt-4 text-body text-ink-2">{t('funds.unavailable')}</p>
      ) : (
        <>
          <dl className="mt-4 flex flex-col gap-3 text-label">
            {funds.held === undefined ? null : <Row label={t('funds.held')}>{money(funds.held)}</Row>}
            {funds.heldShares === undefined ? null : <Row label={t('funds.held')}>{formatQuantity(funds.heldShares, lotSize, language)}</Row>}
            {funds.used === undefined ? null : <Row label={funds.usedLabel ?? t('funds.used')}>{funds.used === null ? null : MINUS}{money(funds.used)}</Row>}
            <div className={funds.held === undefined && funds.heldShares === undefined && funds.used === undefined ? '' : 'border-t border-line pt-3'}>
              <Row label={funds.remainingLabel ?? t(shares ? 'funds.sharesHeld' : 'funds.stillHeld')} strong>{shares ? formatQuantity(funds.remainingShares, lotSize, language) : money(funds.remaining)}</Row>
            </div>
          </dl>
          <p className="mt-4 text-caption text-ink-2">
            {funds.released
              ? t(shares ? 'funds.releasedShares' : 'funds.releasedCash')
              : t(shares ? 'funds.sharesNote' : 'funds.cashNote')}
          </p>
        </>
      )}
    </Card>
  );
}
