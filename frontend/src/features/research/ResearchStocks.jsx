import { StockLogo } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { RESEARCH_MESSAGES } from './messages.js';
import { ResearchLink } from './ResearchLink.jsx';
import { ResearchPanel } from './ResearchPanel.jsx';

/**
 * "Saham di riset ini" (FigCraft s26): the stock codes the document names. A code gets a link to the page of that stock ONLY when the list of stocks of the app knows it (it is resolved to a stock page id, never assumed). A code that is not known keeps
 * its text and says that there is no page for it, and a list that is still loading or failed leaves the codes as text. There is no order button: research is not an instruction to buy or sell.
 *
 * @param {{ stocks: Array<{ symbol: string, name: string | null, instrumentId: number | null, resolved: boolean }> }} props
 */
export function ResearchStocks({ stocks }) {
  const t = useT(RESEARCH_MESSAGES);
  return (
    <ResearchPanel labelledBy="saham-riset-title">
      <h2 id="saham-riset-title" className="text-section text-ink">{t('stocks.title')}</h2>
      {stocks.length === 0 ? (
        <p className="mt-3 text-body text-ink-2">{t('stocks.none')}</p>
      ) : (
        <ul className="mt-3 flex flex-col gap-3">
          {stocks.map((stock) => (
            <li key={stock.symbol} className="min-w-0">
              <div className="flex items-center gap-3">
                <StockLogo symbol={stock.symbol} />
                <div className="min-w-0 [overflow-wrap:anywhere]">
                  <p className="text-body font-bold text-ink">{stock.symbol}</p>
                  {stock.name ? <p className="text-label text-ink-2">{stock.name}</p> : null}
                </div>
              </div>
              {stock.instrumentId !== null ? (
                <ResearchLink to={`/app/market/${stock.instrumentId}`} aria-label={t('stocks.open', { symbol: stock.symbol })}>{t('stocks.open', { symbol: stock.symbol })}</ResearchLink>
              ) : stock.resolved ? (
                <p className="text-caption text-ink-2">{t('stocks.unavailable')}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-4 text-caption text-ink-2">{t('tip.3.text')}</p>
    </ResearchPanel>
  );
}
