import { Disclosure, MoneyText, StatusBadge } from '../../components/index.js';
import { NUMBER_ID } from './format.js';
import { Card } from './Card.jsx';
import { Fact } from './Fact.jsx';
import { Missing } from './Missing.jsx';
import { useT } from '../../i18n/index.js';
import { MARKET_MESSAGES } from './messages.js';

/**
 * "Harga hari ini" and "Aturan perdagangan" (FigCraft "Detail saham"): today's five session figures, and under them the trading rules of the instrument behind one line (the ticket beside it says the ones an order
 * needs, at the field they are about). A figure that is not given is "Belum tersedia", never zero (today's figures and price limits come from the latest daily bar when it is the server's today, and the volume has no unit because the contract names none).
 *
 * @param {{ today: { open: string | null, high: string | null, low: string | null, previousClose: string | null, volume: number | null, inProgress?: boolean }, rules: { lotSize: string | null, tick: string | null, range: string | null, settlement: string | null } }} props
 */
export function TradingInfoCard({ today, rules }) {
  const t = useT(MARKET_MESSAGES);
  const price = (value) => (value === null ? <Missing /> : <MoneyText value={value} symbol={false} />);
  return (
    <Card label={t('info.label')}>
      <div className="-my-1.5 flex min-h-11 items-center justify-between gap-3">
        <h2 id="harga-hari-ini-title" className="text-section text-ink">{t('info.today')}</h2>
        {today.inProgress ? <StatusBadge tone="aktif">{t('info.running')}</StatusBadge> : null}
      </div>
      <dl aria-labelledby="harga-hari-ini-title" className="m-0 mt-5 grid grid-cols-2 gap-x-4 gap-y-5 sm:grid-cols-3 min-[87.5rem]:grid-cols-5">
        <Fact label={t('info.open')}>{price(today.open)}</Fact>
        <Fact label={t('col.high')}>{price(today.high)}</Fact>
        <Fact label={t('col.low')}>{price(today.low)}</Fact>
        <Fact label={t('info.previousClose')}>{price(today.previousClose)}</Fact>
        <Fact label={t('bars.volume')}>{today.volume === null ? <Missing /> : NUMBER_ID.format(today.volume)}</Fact>
      </dl>
      <Disclosure label={<h2 id="aturan-title">{t('info.rules')}</h2>} className="mt-5 border-t border-line pt-3" bodyClassName="pt-2">
        <dl aria-labelledby="aturan-title" className="m-0 grid gap-x-4 gap-y-5 sm:grid-cols-2">
          <Fact label={t('info.lotSize')}>{rules.lotSize ?? <Missing />}</Fact>
          <Fact label={t('info.settlement')}>{rules.settlement ?? <Missing />}</Fact>
          <Fact label={t('info.tick')}>{rules.tick ?? <Missing />}</Fact>
          <Fact label={t('info.range')}>{rules.range ?? <Missing />}</Fact>
        </dl>
      </Disclosure>
    </Card>
  );
}
