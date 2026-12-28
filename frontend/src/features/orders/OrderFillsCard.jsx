import { DetailRow, Disclosure, MoneyText, Timestamp } from '../../components/index.js';
import { formatBusinessDate } from '../../utils/dates.js';
import { formatQuantity } from './orderFormat.js';
import { Card } from './Card.jsx';
import { Missing } from './Missing.jsx';
import { useLanguage, useT } from '../../i18n/index.js';
import { ORDERS_MESSAGES } from './messages.js';


/**
 * "Isian (fill)" (FigCraft "Detail order"): each execution of the order with its time, quantity and price; under the time, when it settles or has settled; under the price, its fees.
 * The value that FigCraft draws is not read by this app yet (docs/backend-dependencies.md, ORD-04), so it has no column; nothing is multiplied or summed here. With no fills it says so; with the fills not available it says that (that is a different thing: it does not claim the order has none).
 *
 * @param {object} props
 * @param {null | { id: number, executedAt: string, quantity: number, price: string, fees: string, settlement: null | { status: 'PENDING' | 'SETTLED' | 'FAILED', date: string } }[]} props.fills null = not available
 * @param {number | null} props.lotSize shares per lot
 */
export function OrderFillsCard({ fills, lotSize, totals = null }) {
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  return (
    <Card labelledBy="isian-title">
      <h2 id="isian-title" className="text-section text-ink">{t('fills.title')}</h2>
      {fills === null ? <p className="mt-4 text-body text-ink-2">{t('fills.unavailable')}</p> : null}
      {fills !== null && fills.length === 0 ? <p className="mt-4 text-body text-ink-2">{t('fills.empty')}</p> : null}
      {fills !== null && fills.length > 0 ? (
        <div role="region" aria-label={t('fills.table')} tabIndex={0} className="focus-ring relative mt-4 overflow-x-auto rounded-sm">
          <table className="w-full border-collapse text-body">
            <caption className="sr-only">{t('fills.caption')}</caption>
            <thead>
              <tr className="bg-bg text-label text-ink-2">
                <th scope="col" className="rounded-l-md px-2 py-3 sm:px-4 text-left font-normal">{t('col.time')}</th>
                <th scope="col" className="px-2 py-3 sm:px-4 text-right font-normal">{t('col.quantity')}</th>
                <th scope="col" className="px-2 py-3 sm:px-4 text-right font-normal">{t('col.price')}</th>
                <th scope="col" className="rounded-r-md px-2 py-3 sm:px-4 text-right font-normal">{t('fills.value')}</th>
              </tr>
            </thead>
            <tbody>
              {fills.map((fill) => (
                <tr key={fill.id} className="mo-tint align-top border-b border-line last:border-b-0 hover:bg-primary-soft">
                  <th scope="row" className="px-2 py-4 sm:px-4 text-left font-normal text-ink">
                    <Timestamp value={fill.executedAt} />
                    {fill.settlement ? <span className="mt-1 block text-label text-ink-2">{t(`fills.${fill.settlement.status}`, { date: formatBusinessDate(fill.settlement.date, { language }) })}</span> : null}
                  </th>
                  <td className="whitespace-nowrap px-2 py-4 sm:px-4 text-right text-ink-2">{formatQuantity(fill.quantity, lotSize, language) ?? <Missing />}</td>
                  <td className="whitespace-nowrap px-2 py-4 sm:px-4 text-right text-ink-2"><MoneyText value={fill.price} symbol={false} isPrice /></td>
                  <td className="whitespace-nowrap px-2 py-4 sm:px-4 text-right text-ink-2">
                    <MoneyText value={fill.value} symbol={false} />
                    <span className="mt-1 block whitespace-normal text-label">{t('fills.fees')} <MoneyText value={fill.fees} size="label" /></span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
      {totals ? (
        <>
          <dl className="mt-4 flex flex-col gap-3 text-label">
            {totals.averagePrice === null ? null : <DetailRow label={t('fills.average')}><MoneyText value={totals.averagePrice} isPrice /></DetailRow>}
            <DetailRow label={t('fills.fees')}><MoneyText value={totals.fees} /></DetailRow>
            <DetailRow label={t(`fills.total.${totals.side}`)}><MoneyText value={totals.netAmount} className="font-bold" /></DetailRow>
          </dl>
          {totals.charges.length > 0 ? (
            <Disclosure label={t('fills.charges')} className="mt-2">
              <dl className="flex flex-col gap-3 text-label">{totals.charges.map(({ kind, amount }) => <DetailRow key={kind} label={t(`charge.${kind}`)}><MoneyText value={amount} /></DetailRow>)}</dl>
            </Disclosure>
          ) : null}
        </>
      ) : null}
    </Card>
  );
}
