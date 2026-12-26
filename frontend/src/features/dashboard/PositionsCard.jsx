import { MoneyText, StockLogo, Timestamp } from '../../components/index.js';
import { DashboardLink } from './DashboardLink.jsx';
import { Missing } from './Missing.jsx';
import { Panel, PanelHeader } from './Panel.jsx';
import { SectionView } from './SectionView.jsx';
import { useT } from '../../i18n/index.js';
import { DASHBOARD_MESSAGES } from './messages.js';


const Amount = ({ value, ...rest }) => (value === null ? <Missing /> : <MoneyText value={value} symbol={false} {...rest} />);

/**
 * "Posisi saham" card (FigCraft Beranda), from GET .../positions with the valuation of GET .../performance (price, value, profit or loss
 * of each holding) and the lot size of GET /instruments. A figure one of those does not give is "—" (Belum tersedia), never zero.
 * Prices carry no "Rp". A wide table scrolls inside its card instead of widening the page.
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
            <div role="region" aria-label={t('positions.table')} tabIndex={0} className="focus-ring relative mt-6 overflow-x-auto rounded-sm">
              <table className="w-full min-w-[640px] border-collapse whitespace-nowrap text-label">
                <caption className="sr-only">{t('positions.caption')}</caption>
                <thead>
                  <tr className="bg-bg text-label text-ink-2">
                    <th scope="col" className="rounded-l-md py-3 pl-4 pr-2 text-left font-normal">{t('col.stock')}</th>
                    <th scope="col" className="px-2 py-3 text-right font-normal">{t('col.lots')}</th>
                    <th scope="col" className="px-2 py-3 text-right font-normal">{t('col.average')}</th>
                    <th scope="col" className="px-2 py-3 text-right font-normal">{t('col.last')}</th>
                    <th scope="col" className="px-2 py-3 text-right font-normal">{t('col.value')}</th>
                    <th scope="col" className="rounded-r-md py-3 pl-2 pr-4 text-right font-normal">{t('col.pl')}</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((position) => (
                    <tr key={position.id} className="mo-tint border-b border-line last:border-b-0 hover:bg-primary-soft">
                      <th scope="row" className="py-4 pl-4 pr-2 text-left font-normal">
                        <span className="flex items-center gap-3">
                          <StockLogo symbol={position.ticker} />
                          <span>
                            <span className="block font-bold text-ink">{position.ticker}</span>
                            <span className="block text-label text-ink-2">{t('shares', { count: position.shares.toLocaleString('id-ID') })}</span>
                          </span>
                        </span>
                      </th>
                      <td className="px-2 py-4 text-right text-ink">{position.lots === null ? <Missing /> : position.lots}</td>
                      <td className="px-2 py-4 text-right text-ink"><Amount value={position.averagePrice} /></td>
                      <td className="px-2 py-4 text-right text-ink">
                        <Amount value={position.lastPrice} />
                        {position.priceStale ? (
                          <span className="mt-1 block text-caption text-warning">
                            {t('positions.oldPrice')}{position.priceAsOf ? <>{t('per')} <Timestamp value={position.priceAsOf} /></> : null}
                          </span>
                        ) : null}
                      </td>
                      <td className="px-2 py-4 text-right font-bold text-ink"><Amount value={position.marketValue} className="font-bold" /></td>
                      <td className="py-4 pl-2 pr-4 text-right"><Amount value={position.unrealizedProfitLoss} tone="auto" signed className="font-bold" /></td>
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
