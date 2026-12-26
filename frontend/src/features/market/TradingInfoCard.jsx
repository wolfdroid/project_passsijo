import { MoneyText } from '../../components/index.js';
import { NUMBER_ID } from './format.js';
import { Card } from './Card.jsx';
import { Missing } from './Missing.jsx';
import { useT } from '../../i18n/index.js';
import { MARKET_MESSAGES } from './messages.js';

function Row({ label, children }) {
  return (
    <div className="flex items-baseline justify-between gap-4 py-3">
      <dt className="text-ink-2">{label}</dt>
      <dd className="text-right text-ink">{children}</dd>
    </div>
  );
}

/**
 * "Harga hari ini" and "Aturan perdagangan" (FigCraft "Detail saham"): today's session figures and the trading rules of the instrument, in two lists
 * of one card. A figure that is not given is "Belum tersedia", never zero (today's figures and price limits come from the latest daily bar when it is the server's today, and the volume has no unit because the contract names none).
 *
 * @param {{ today: { open: string | null, high: string | null, low: string | null, previousClose: string | null, volume: number | null, inProgress?: boolean }, rules: { lotSize: string | null, tick: string | null, range: string | null, orderType: string | null, settlement: string | null } }} props
 */
export function TradingInfoCard({ today, rules }) {
  const t = useT(MARKET_MESSAGES);
  const rule = (value, bold = false) => (value === null ? <Missing /> : <span className={bold ? 'font-bold' : undefined}>{value}</span>);
  const price = (value) => (value === null ? <Missing /> : <MoneyText value={value} symbol={false} className="font-bold" />);
  return (
    <Card label={t('info.label')}>
      <div className="grid gap-x-12 gap-y-8 md:grid-cols-2">
        <section aria-labelledby="harga-hari-ini-title">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4">
            <h2 id="harga-hari-ini-title" className="text-section text-ink">{t('info.today')}</h2>
            {today.inProgress ? <p className="text-label text-ink-2">{t('info.running')}</p> : null}
          </div>
          <dl className="mt-3 divide-y divide-line text-body">
            <Row label={t('info.open')}>{price(today.open)}</Row>
            <Row label={t('col.high')}>{price(today.high)}</Row>
            <Row label={t('col.low')}>{price(today.low)}</Row>
            <Row label={t('info.previousClose')}>{price(today.previousClose)}</Row>
            <Row label={t('bars.volume')}>{today.volume === null ? <Missing /> : NUMBER_ID.format(today.volume)}</Row>
          </dl>
        </section>
        <section aria-labelledby="aturan-title">
          <h2 id="aturan-title" className="text-section text-ink">{t('info.rules')}</h2>
          <dl className="mt-3 divide-y divide-line text-body">
            <Row label={t('info.lotSize')}>{rule(rules.lotSize)}</Row>
            <Row label={t('info.tick')}>{rule(rules.tick, true)}</Row>
            <Row label={t('info.range')}>{rule(rules.range)}</Row>
            <Row label={t('info.orderType')}>{rule(rules.orderType)}</Row>
            <Row label={t('info.settlement')}>{rule(rules.settlement)}</Row>
          </dl>
        </section>
      </div>
    </Card>
  );
}
