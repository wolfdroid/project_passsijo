import { CellLabel, MoneyText, StockLogo, Timestamp } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { DashboardLink } from './DashboardLink.jsx';
import { Missing } from './Missing.jsx';
import { Panel, PanelHeader } from './Panel.jsx';
import { SectionView } from './SectionView.jsx';
import { useT } from '../../i18n/index.js';
import { DASHBOARD_MESSAGES } from './messages.js';

// on a phone: half of the row, with its name above it
const FACT = 'text-ink max-md:col-span-2 md:px-2 md:py-4 md:text-right';

const Amount = ({ value, ...rest }) => (value === null ? <Missing /> : <MoneyText value={value} symbol={false} {...rest} />);

/**
 * "Posisi saham" card (FigCraft Beranda), from GET .../positions with the valuation of GET .../performance (price, value, profit or loss
 * of each holding) and the lot size of GET /instruments. A figure one of those does not give is "—" (Belum tersedia), never zero.
 * Prices carry no "Rp". A wide table scrolls inside its card instead of widening the page; on a phone each row is stacked (roles written out, as in OrderListCard).
 *
 * @param {{ section: object }} props
 */
export function PositionsCard({ section }) {
  const t = useT(DASHBOARD_MESSAGES);
  return (
    <Panel labelledBy="posisi-title" className="flex flex-col" busy={section.status === 'loading'}>
      <PanelHeader id="posisi-title" title={t('positions.title')} pillar="invest" pillarLabel="INVEST" action={<DashboardLink to="/app/portfolio">{t('positions.open')}</DashboardLink>} />
      <SectionView section={section} loadingLabel={t('positions.loading')} emptyTitle={t('positions.empty')} emptyDescription={t('positions.emptyText')} placeholderClass="min-h-[260px]" skeleton={{ shape: 'table', rows: 4, columns: 6 }}>
        {(positions) => (
          <>
            <div role="region" aria-label={t('positions.table')} tabIndex={0} className="focus-ring relative mt-6 rounded-sm md:overflow-x-auto">
              <table role="table" className="w-full border-collapse text-label max-md:block md:min-w-[640px] md:whitespace-nowrap">
                <caption className="sr-only">{t('positions.caption')}</caption>
                <thead role="rowgroup" className="max-md:sr-only">
                  <tr role="row" className="bg-bg text-label text-ink-2">
                    <th role="columnheader" scope="col" className="rounded-l-md py-3 pl-4 pr-2 text-left font-normal">{t('col.stock')}</th>
                    <th role="columnheader" scope="col" className="px-2 py-3 text-right font-normal">{t('col.lots')}</th>
                    <th role="columnheader" scope="col" className="px-2 py-3 text-right font-normal">{t('col.average')}</th>
                    <th role="columnheader" scope="col" className="px-2 py-3 text-right font-normal">{t('col.last')}</th>
                    <th role="columnheader" scope="col" className="px-2 py-3 text-right font-normal">{t('col.value')}</th>
                    <th role="columnheader" scope="col" className="rounded-r-md py-3 pl-2 pr-4 text-right font-normal">{t('col.pl')}</th>
                  </tr>
                </thead>
                <tbody role="rowgroup" className="max-md:block">
                  {positions.map((position) => (
                    <tr role="row" key={position.id} className="mo-tint max-md:grid max-md:grid-cols-4 max-md:items-start max-md:gap-3 max-md:py-4 border-b border-line last:border-b-0 hover:bg-primary-soft">
                      <th role="rowheader" scope="row" className="text-left font-normal max-md:col-span-3 md:py-4 md:pl-4 md:pr-2">
                        <span className="flex items-center gap-3">
                          <StockLogo symbol={position.ticker} />
                          <span>
                            <span className="block font-bold text-ink">{position.ticker}</span>
                            <span className="block text-label text-ink-2">{t('shares', { count: position.shares.toLocaleString('id-ID') })}</span>
                          </span>
                        </span>
                      </th>
                      <td role="cell" className="text-right text-ink md:px-2 md:py-4"><CellLabel className="block">{t('col.lots')}</CellLabel>{position.lots === null ? <Missing /> : position.lots}</td>
                      <td role="cell" className={FACT}><CellLabel className="block">{t('col.average')}</CellLabel><Amount value={position.averagePrice} /></td>
                      <td role="cell" className={FACT}>
                        <CellLabel className="block">{t('col.last')}</CellLabel>
                        <Amount value={position.lastPrice} />
                        {position.priceStale ? (
                          <span className="mt-1 block text-caption text-warning">
                            {t('positions.oldPrice')}{position.priceAsOf ? <>{t('per')} <Timestamp value={position.priceAsOf} /></> : null}
                          </span>
                        ) : null}
                      </td>
                      <td role="cell" className={FACT}><CellLabel className="block">{t('col.value')}</CellLabel><Amount value={position.marketValue} /></td>
                      <td role="cell" className={cx(FACT, 'md:pr-4')}><CellLabel className="block">{t('col.pl')}</CellLabel><Amount value={position.unrealizedProfitLoss} tone="auto" signed /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="mt-auto pt-8 text-label text-ink-2">
              {t('positions.note')}
            </p>
          </>
        )}
      </SectionView>
    </Panel>
  );
}
