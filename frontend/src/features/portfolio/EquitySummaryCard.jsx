import { Button, MoneyText, Reveal } from '../../components/index.js';
import { CardState } from './CardState.jsx';
import { PortfolioCard } from './PortfolioCard.jsx';
import { PortfolioMetric } from './PortfolioMetric.jsx';
import { useT } from '../../i18n/index.js';
import { PORTFOLIO_MESSAGES } from './messages.js';


/**
 * "Total ekuitas" (FigCraft "Portofolio"): the total, and the figures beside it in three groups (Kas, Saham, Laba/rugi). Every amount is GIVEN, as a canonical money string or `null`; nothing is added,
 * subtracted or derived here, and a missing figure says "Belum tersedia", never zero. `formulaNote` (the line under the total) and `notes` (an incomplete or old valuation, figures that contradict the
 * contract's formula, a read that did not answer) are shown only when the caller has them. The percentage return has no row: this app does not read it yet (docs/backend-dependencies.md, PRT-08). Without data of its own the
 * card says so (loading, failed with its retry, or no source).
 *
 * @param {{ section: { status: string, data: null | { totalEquity: string | null, formulaNote?: string | null, notes?: string[], partial?: { performanceMissing: boolean, cashMissing: boolean },
 *   cash: { settled: string | null, buyingPower: string | null, withdrawable: string | null },
 *   stocks: { marketValue: string | null, payableUnsettled: string | null, receivableUnsettled: string | null },
 *   profitLoss: { unrealized: string | null, realized: string | null }, readsDiffer?: boolean }, reload?: () => void } }} props
 */
export function EquitySummaryCard({ section }) {
  const t = useT(PORTFOLIO_MESSAGES);
  const equity = section.data;
  const notes = equity ? [...(equity.notes ?? []), ...(equity.partial?.performanceMissing ? [t('equity.performanceMissing')] : []), ...(equity.partial?.cashMissing ? [t('equity.cashMissing')] : [])] : [];
  return (
    <PortfolioCard labelledBy="ekuitas-title" className="flex flex-col">
      <h2 id="ekuitas-title" className="text-label font-normal text-ink-2">{t('equity.title')}</h2>
      <Reveal status={section.status}>
        {section.status !== 'ready' ? (
          <CardState section={section} loadingLabel={t('equity.loading')} skeleton={{ shape: 'figure', rows: 6 }} unavailableText={t('equity.unavailable')} title={t('equity.error')} />
        ) : (
          <>
            <p className="mt-3"><MoneyText value={equity.totalEquity} size="display" className="max-[359px]:text-[22px] max-[359px]:leading-8" /></p>
            {equity.formulaNote ? <p className="mt-2 text-label text-ink-2">{equity.formulaNote}</p> : null}
            {notes.map((note) => <p key={note} role="note" className="mt-2 rounded-md bg-warning-soft px-4 py-2 text-label text-warning">{note}</p>)}
            {equity.readsDiffer ? <p role="note" className="mt-2 rounded-md bg-warning-soft px-4 py-2 text-label text-warning">{t('equity.readsDiffer')}</p> : null}
            {section.reload && (equity.readsDiffer || equity.partial?.performanceMissing || equity.partial?.cashMissing) ? <div className="mt-1"><Button variant="link" onClick={section.reload}>{t('reload')}</Button></div> : null}
            <hr className="my-6 border-line" />
            <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-3">
              <div role="group" aria-labelledby="ekuitas-kas">
                <h3 id="ekuitas-kas" className="text-sub text-ink">{t('equity.cash')}</h3>
                <dl className="mt-3 flex flex-col gap-3">
                  <PortfolioMetric label={t('equity.settled')} value={equity.cash.settled} />
                  <PortfolioMetric label={t('equity.buyingPower')} value={equity.cash.buyingPower} />
                  <PortfolioMetric label={t('equity.withdrawable')} value={equity.cash.withdrawable} />
                </dl>
              </div>
              <div role="group" aria-labelledby="ekuitas-saham">
                <h3 id="ekuitas-saham" className="text-sub text-ink">{t('equity.stocks')}</h3>
                <dl className="mt-3 flex flex-col gap-3">
                  <PortfolioMetric label={t('equity.marketValue')} value={equity.stocks.marketValue} />
                  <PortfolioMetric label={t('equity.payable')} value={equity.stocks.payableUnsettled} />
                  <PortfolioMetric label={t('equity.receivable')} value={equity.stocks.receivableUnsettled} />
                </dl>
              </div>
              <div role="group" aria-labelledby="ekuitas-laba">
                <h3 id="ekuitas-laba" className="text-sub text-ink">{t('equity.pl')}</h3>
                <dl className="mt-3 flex flex-col gap-3">
                  <PortfolioMetric label={t('equity.unrealized')} value={equity.profitLoss.unrealized} tone="auto" />
                  <PortfolioMetric label={t('equity.realized')} value={equity.profitLoss.realized} />
                </dl>
              </div>
            </div>
          </>
        )}
      </Reveal>
    </PortfolioCard>
  );
}
