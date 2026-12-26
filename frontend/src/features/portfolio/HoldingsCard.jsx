import { Button, CellLabel, EmptyState, MoneyText, Reveal, StockLogo, Timestamp } from '../../components/index.js';
import { CardState } from './CardState.jsx';
import { DeferredAction } from './DeferredAction.jsx';
import { PortfolioCard } from './PortfolioCard.jsx';
import { PortfolioLink } from './PortfolioLink.jsx';
import { formatHolding } from './portfolioFormat.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { PORTFOLIO_MESSAGES } from './messages.js';

// on a phone: half of the row, with its name above it
const FACT = 'text-ink max-md:col-span-2 md:whitespace-nowrap md:px-4 md:py-4 md:text-right';

function Missing() {
  const t = useT(PORTFOLIO_MESSAGES);
  return <span className="text-ink-2">{t('notAvailable')}</span>;
}

/**
 * "Posisi saham" (FigCraft "Portofolio"): one row per holding as a real table (caption, column headers, the instrument as the row header). Everything in a row is GIVEN: quantities as shares
 * with the lot size, prices and values as canonical money, profit or loss with its own sign. A figure that is not given says "Belum tersedia", never zero. Nothing is multiplied or summed here.
 * "Jual" is a link to the order ticket on the Stock Detail, opened for selling (`?side=sell`); with nothing to sell it is drawn disabled with its reason. A table wider than its card scrolls inside it; on a phone each row is stacked (roles written out, as in OrderListCard).
 * No holdings is told apart from holdings that could not be read (the card's own failure and retry) and from a valuation that is missing (the quantities stay, the values say "Belum tersedia").
 * Each instrument is a real link to its Stock Detail (`/app/market/{instrumentId}`, the contract's id, never the symbol) when it has a valid id; the row itself is not clickable. A position of zero shares is
 * shown as given and says so; nothing is inferred about why. When the reads of the quantity and of the valuation disagree, the row's valuation is not shown and a note offers a reload (`section.reload`).
 *
 * @param {object} props
 * @param {{ status: string, data: null | { rows: { id: number | string, symbol: string, name: string | null, ownedShares: number | null, sellableShares: number | null, lotSize: number | null,
 *   averagePrice: string | null, lastPrice: string | null, priceAsOf?: string | null, priceStale?: boolean, marketValue: string | null, unrealizedProfitLoss: string | null, instrumentId?: number | null, zero?: boolean }[],
 *   priceNote?: string | null, note?: string | null, valuationUnavailable?: boolean, readsDiffer?: boolean }, reload?: () => void }} props.section
 */
export function HoldingsCard({ section }) {
  const t = useT(PORTFOLIO_MESSAGES);
  const language = useLanguage();
  const holdings = section.data ? section.data.rows : [];
  const { priceNote = null, note = null, valuationUnavailable = false, readsDiffer = false } = section.data ?? {};
  return (
    <PortfolioCard labelledBy="posisi-title">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="posisi-title" className="text-section text-ink">{t('holdings.title')}</h2>
        {priceNote && holdings.length > 0 ? <p className="text-label text-ink-2">{priceNote}</p> : null}
      </div>
      <Reveal status={section.status}>
        {section.status !== 'ready' ? (
          <CardState section={section} loadingLabel={t('holdings.loading')} skeleton={{ shape: 'table', rows: 4, columns: 7 }} unavailableText={t('holdings.unavailable')} title={t('holdings.error')} />
        ) : holdings.length === 0 ? (
          <EmptyState embedded className="mt-6 justify-center" title={t('holdings.empty')} description={t('holdings.emptyText')} />
        ) : (
          <>
            <div role="region" aria-label={t('holdings.table')} tabIndex={0} className="focus-ring relative mt-6 rounded-sm md:overflow-x-auto">
              <table role="table" className="w-full border-collapse text-body max-md:block md:min-w-[900px]">
                <caption className="sr-only">{t('holdings.caption')}</caption>
                <thead role="rowgroup" className="max-md:sr-only">
                  <tr role="row" className="bg-bg text-label text-ink-2">
                    <th role="columnheader" scope="col" className="rounded-l-md px-4 py-3 text-left font-normal">{t('col.stock')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-right font-normal">{t('col.held')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-right font-normal">{t('col.sellable')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-right font-normal">{t('col.average')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-right font-normal">{t('col.last')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-right font-normal">{t('col.value')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-right font-normal">{t('col.pl')}</th>
                    <th role="columnheader" scope="col" className="rounded-r-md px-4 py-3 text-right font-normal">{t('col.action')}</th>
                  </tr>
                </thead>
                <tbody role="rowgroup" className="max-md:block">
                  {holdings.map((holding) => {
                    const owned = formatHolding(holding.ownedShares, holding.lotSize, language);
                    const sellable = formatHolding(holding.sellableShares, holding.lotSize, language);
                    const hasPage = Number.isSafeInteger(holding.instrumentId) && holding.instrumentId > 0;
                    const canSell = hasPage && holding.ownedShares !== 0 && holding.sellableShares !== 0; // not known (null) is not "nothing": the ticket and the server check it
                    return (
                      <tr role="row" key={holding.id} className="mo-tint max-md:grid max-md:grid-cols-4 max-md:items-start max-md:gap-3 max-md:py-4 border-b border-line align-middle last:border-b-0 hover:bg-primary-soft focus-within:bg-primary-soft">
                        <th role="rowheader" scope="row" className="text-left font-normal max-md:-order-2 max-md:col-span-3 md:px-4 md:py-4">
                          <span className="flex items-center gap-3">
                            <StockLogo symbol={holding.symbol} />
                            <span>
                              {hasPage ? (
                                <PortfolioLink to={`/app/market/${holding.instrumentId}`}>
                                  {holding.symbol}<span className="sr-only">{t('holdings.detail')}</span>
                                </PortfolioLink>
                              ) : <span className="block text-ink">{holding.symbol}</span>}
                              {holding.name ? <span className="block text-label text-ink-2">{holding.name}</span> : null}
                              {holding.zero ? <span className="block text-caption text-ink-2">{t('holdings.zero')}</span> : null}
                            </span>
                          </span>
                        </th>
                        <td role="cell" className={FACT}><CellLabel className="block">{t('col.held')}</CellLabel>{owned ?? <Missing />}</td>
                        <td role="cell" className={FACT}><CellLabel className="block">{t('col.sellable')}</CellLabel>{sellable ?? <Missing />}</td>
                        <td role="cell" className={FACT}><CellLabel className="block">{t('col.average')}</CellLabel><MoneyText value={holding.averagePrice} symbol={false} /></td>
                        <td role="cell" className={FACT}>
                          <CellLabel className="block">{t('col.last')}</CellLabel>
                          <MoneyText value={holding.lastPrice} symbol={false} />
                          {holding.priceAsOf ? <span className="mt-1 block text-caption text-ink-2">{t('per')} <Timestamp value={holding.priceAsOf} /></span> : null}
                          {holding.priceStale ? <span className="mt-0.5 block text-caption text-warning">{t('holdings.oldPrice')}</span> : null}
                        </td>
                        <td role="cell" className={FACT}><CellLabel className="block">{t('col.value')}</CellLabel><MoneyText value={holding.marketValue} symbol={false} /></td>
                        <td role="cell" className={FACT}><CellLabel className="block">{t('col.pl')}</CellLabel><MoneyText value={holding.unrealizedProfitLoss} symbol={false} tone="auto" signed /></td>
                        <td role="cell" className="text-right max-md:-order-1 md:px-4 md:py-3">
                          {canSell ? (
                            <PortfolioLink to={`/app/market/${holding.instrumentId}?side=sell`}>
                              {t('sell')}{' '}<span className="sr-only">{holding.symbol}</span>
                            </PortfolioLink>
                          ) : (
                            <DeferredAction variant="link" reason={t(hasPage ? 'holdings.nothingToSell' : 'holdings.noPage', { symbol: holding.symbol })}>
                              {t('sell')}{' '}<span className="sr-only">{holding.symbol}</span>
                            </DeferredAction>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {valuationUnavailable ? <p role="note" className="mt-4 rounded-md bg-warning-soft px-4 py-2 text-label text-warning">{t('holdings.noValuation')}</p> : null}
            {readsDiffer ? <p role="note" className="mt-4 rounded-md bg-warning-soft px-4 py-2 text-label text-warning">{t('holdings.readsDiffer')}</p> : null}
            {section.reload && (readsDiffer || valuationUnavailable) ? <div className="mt-1"><Button variant="link" onClick={section.reload}>{t('reload')}</Button></div> : null}
            {note ? <p className="mt-4 text-label text-ink-2">{note}</p> : null}
          </>
        )}
      </Reveal>
    </PortfolioCard>
  );
}
