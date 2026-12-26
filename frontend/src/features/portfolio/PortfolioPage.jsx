import { EmptyState, ErrorState, LoadingState } from '../../components/index.js';
import { AllocationCard } from './AllocationCard.jsx';
import { EquitySummaryCard } from './EquitySummaryCard.jsx';
import { HoldingsCard } from './HoldingsCard.jsx';
import { LedgerCard } from './LedgerCard.jsx';
import { PortfolioHero } from './PortfolioHero.jsx';
import { PortfolioTemplate } from './PortfolioTemplate.jsx';
import { RunCard } from './RunCard.jsx';
import { useT } from '../../i18n/index.js';
import { PORTFOLIO_MESSAGES } from './messages.js';



/**
 * The customer Portofolio (FigCraft "Portofolio"), as presentation: it chooses what to draw from the state it is given and fetches nothing, calculates nothing, mutates nothing and decides nothing about who
 * may see it (the route guard and CustomerLayout do). The page has a state of its own for what comes BEFORE the cards (the accounts: loading, failed with a retry, no account, no run); once there is an account
 * and a run, each card draws the state of its own read (see usePortfolio.js), so one that fails does not take the others with it.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'empty' | 'ready', reason?: 'noAccount' | 'noRun', retry?: () => void, account?: { name: string, detail: string } | null,
 *   equity?: object, allocation?: object, holdings?: object, run?: object, ledger?: object }} props.view
 */
export function PortfolioPage({ view, runAction = null }) {
  const t = useT(PORTFOLIO_MESSAGES);
  if (view.status !== 'ready') {
    return (
      <div className="flex flex-col gap-6">
        <PortfolioHero account={view.account ?? null} />
        {view.status === 'loading' ? <LoadingState label={t('page.loading')} shape="figure" rows={6} className="min-h-[320px]" /> : null}
        {view.status === 'error' ? <ErrorState title={t('page.error')} message={t('page.errorText')} onRetry={view.retry} /> : null}
        {view.status === 'empty' ? <EmptyState title={t(view.reason === 'noAccount' ? 'page.noAccount' : 'page.noRun')} description={t(view.reason === 'noAccount' ? 'page.noAccountText' : 'page.noRunText')} /> : null}
      </div>
    );
  }
  return (
    <PortfolioTemplate
      hero={<PortfolioHero account={view.account ?? null} />}
      equity={<EquitySummaryCard section={view.equity} />}
      allocation={<AllocationCard section={view.allocation} />}
      holdings={<HoldingsCard section={view.holdings} />}
      run={<RunCard section={view.run} runAction={runAction} />}
      ledger={view.ledger.status === 'unavailable' ? null : <LedgerCard section={view.ledger} />}
    />
  );
}
