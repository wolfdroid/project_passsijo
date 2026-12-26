import { MoneyText, Timestamp } from '../../components/index.js';
import { formatQuantity } from './orderFormat.js';
import { Card } from './Card.jsx';
import { Missing } from './Missing.jsx';
import { useLanguage, useT } from '../../i18n/index.js';
import { ORDERS_MESSAGES } from './messages.js';


/**
 * "Isian (fill)" (FigCraft "Detail order"): each execution of the order with its time, quantity and price. The value and the fee are NOT fields of a fill in the contract
 * (a fill has a quantity, a price and a time): they are shown when they are given, else "Belum tersedia"; nothing is multiplied or summed here. With no fills it says so; with
 * the fills not available it says that (that is a different thing: it does not claim the order has none).
 *
 * @param {object} props
 * @param {null | { id: number, executedAt: string, quantity: number, price: string, value: string | null, fee: string | null }[]} props.fills null = not available
 * @param {number | null} props.lotSize shares per lot
 */
export function OrderFillsCard({ fills, lotSize }) {
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  return (
    <Card labelledBy="isian-title">
      <h2 id="isian-title" className="text-section text-ink">{t('fills.title')}</h2>
      {fills === null ? <p className="mt-4 text-body text-ink-2">{t('fills.unavailable')}</p> : null}
      {fills !== null && fills.length === 0 ? <p className="mt-4 text-body text-ink-2">{t('fills.empty')}</p> : null}
      {fills !== null && fills.length > 0 ? (
        <div role="region" aria-label={t('fills.table')} tabIndex={0} className="focus-ring relative mt-4 overflow-x-auto rounded-sm">
          <table className="w-full min-w-[560px] border-collapse text-body">
            <caption className="sr-only">{t('fills.caption')}</caption>
            <thead>
              <tr className="bg-bg text-label text-ink-2">
                <th scope="col" className="rounded-l-md px-4 py-3 text-left font-normal">{t('col.time')}</th>
                <th scope="col" className="px-4 py-3 text-right font-normal">{t('col.quantity')}</th>
                <th scope="col" className="px-4 py-3 text-right font-normal">{t('col.price')}</th>
                <th scope="col" className="px-4 py-3 text-right font-normal">{t('col.value')}</th>
                <th scope="col" className="rounded-r-md px-4 py-3 text-right font-normal">{t('col.fee')}</th>
              </tr>
            </thead>
            <tbody>
              {fills.map((fill) => (
                <tr key={fill.id} className="mo-tint border-b border-line last:border-b-0 hover:bg-primary-soft">
                  <th scope="row" className="px-4 py-4 text-left font-normal text-ink"><Timestamp value={fill.executedAt} /></th>
                  <td className="whitespace-nowrap px-4 py-4 text-right text-ink-2">{formatQuantity(fill.quantity, lotSize, language) ?? <Missing />}</td>
                  <td className="whitespace-nowrap px-4 py-4 text-right text-ink-2"><MoneyText value={fill.price} symbol={false} /></td>
                  <td className="whitespace-nowrap px-4 py-4 text-right font-bold text-ink">{fill.value === null ? <Missing /> : <MoneyText value={fill.value} symbol={false} className="font-bold" />}</td>
                  <td className="whitespace-nowrap px-4 py-4 text-right text-ink-2">{fill.fee === null ? <Missing /> : <MoneyText value={fill.fee} symbol={false} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </Card>
  );
}
