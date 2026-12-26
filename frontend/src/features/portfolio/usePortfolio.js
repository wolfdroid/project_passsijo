import { useMemo } from 'react';
import { readRequestContext, useRequestContext } from '../../hooks/requestContext.js';
import { useReadResource } from '../../hooks/useReadResource.js';
import { getMarketApi, getPortfolioApi } from '../../services/readTransport.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { buildHero, describeSectionError } from '../dashboard/dashboardModel.js';
import { useWorkspaceAccount } from '../market/useWorkspaceAccount.js';
import { buildAllocation, buildEquity, buildHoldings, buildRun } from './portfolioModel.js';
import { useLanguage } from '../../i18n/index.js';

const authContextNow = () => `auth:${useAuthStore.getState().generation}`;
const UNAVAILABLE = Object.freeze({ status: 'unavailable', data: null });

/** The state of one read as a card section: loading, error (a safe sentence and its retry) or ready with the data. */
function sectionOf(read, build, language) {
  if (read.error && !read.hasLoaded) return { status: 'error', data: null, errorMessage: describeSectionError(read.error, language), requestId: read.error?.requestId ?? null, retry: read.refresh, retrying: read.isLoading };
  if (!read.hasLoaded) return { status: 'loading', data: null };
  return { status: 'ready', data: build(read.data), stale: read.isStale };
}

/**
 * The data of the Portofolio (Batch 12b), one independent read per endpoint of the contract, all GET, all through the read transport:
 *
 *   GET /accounts                              the account and run (handed to the workspace store; the box in the hero)
 *   GET /accounts/{id}/performance?paperRunId  equity, profit/loss, the valuation of each holding
 *   GET /accounts/{id}/cash?paperRunId         cash and buying power
 *   GET /accounts/{id}/positions?paperRunId    the holdings
 *   GET /accounts/{id}                         the account with all its runs (the run before this one)
 *   GET /instruments?page=1&pageSize=100       the lot size of each instrument (a holding carries shares only); without it quantities are shown in shares
 *
 * Every private read is keyed by the REQUEST CONTEXT (session, workspace, account, run): when any of them changes the read is aborted and its data cleared, an answer that arrives for another context
 * is dropped, and the service refuses an answer that says it is about another account or run. So the cards can never be made of answers from different contexts, and nothing of a previous account, run
 * or session is shown, not even for a render. No account or no run means NO private request. A read that fails does not take the others down: each card has its own state and its own retry, and a total that
 * needs a missing read is "Belum tersedia" (never a sum of what is left). "Komposisi aset" comes from the performance read; "Mutasi kas" is not read by this app yet (docs/backend-dependencies.md, PRT-06) and is `unavailable`. No timer, no polling, no cache, no
 * store of business data, no write.
 */
export function usePortfolio() {
  const api = getPortfolioApi();
  const marketApi = getMarketApi();
  const authContext = useAuthStore((state) => `auth:${state.generation}`);
  const requestContext = useRequestContext();
  const workspace = useWorkspaceAccount();
  const { accountId, runId, ready } = workspace;
  const language = useLanguage();

  const scoped = { context: requestContext, getContext: readRequestContext };
  const performance = useReadResource(({ signal }) => api.getPerformance({ accountId, paperRunId: runId, signal }), { key: 'portfolio:performance', enabled: ready, ...scoped });
  const cash = useReadResource(({ signal }) => api.getCash({ accountId, paperRunId: runId, signal }), { key: 'portfolio:cash', enabled: ready, ...scoped });
  const positions = useReadResource(({ signal }) => api.listPositions({ accountId, paperRunId: runId, signal }), { key: 'portfolio:positions', enabled: ready, ...scoped });
  const runs = useReadResource(({ signal }) => api.getAccountRuns({ accountId, signal }), { key: 'portfolio:runs', enabled: ready, ...scoped });
  const lots = useReadResource(({ signal }) => marketApi.listInstruments({ page: 1, pageSize: 100, signal }), { key: 'portfolio:lots', context: authContext, getContext: authContextNow });

  return useMemo(() => {
    const account = workspace.account ? buildHero(workspace.account, workspace.run, language) : null;
    if (!ready) {
      if (workspace.accountsStatus === 'error') return { status: 'error', account, retry: workspace.retryAccounts };
      if (workspace.accountsStatus === 'loading') return { status: 'loading', account };
      return { status: 'empty', reason: workspace.accountId === null ? 'noAccount' : 'noRun', account };
    }
    const perf = performance.hasLoaded ? performance.data : null;
    const cashData = cash.hasLoaded ? cash.data : null;

    // Equity: ready as soon as one of its two reads has answered (the other's figures say "Belum tersedia"); an error only when neither has and one failed.
    let equity;
    if (performance.hasLoaded || cash.hasLoaded) equity = { status: 'ready', data: buildEquity({ performance: perf, cash: cashData, language }), stale: performance.isStale || cash.isStale, reload: () => Promise.all([performance.refresh(), cash.refresh()]) };
    else if (performance.error || cash.error) {
      const failed = [performance, cash].filter((read) => read.error);
      equity = { status: 'error', data: null, errorMessage: describeSectionError(failed[0].error, language), requestId: failed[0].error?.requestId ?? null, retry: () => Promise.all(failed.map((read) => read.refresh())), retrying: failed.some((read) => read.isLoading) };
    } else equity = { status: 'loading', data: null };

    const lotSizes = new Map(lots.hasLoaded ? lots.data.items.map((item) => [item.instrumentId, item.lotSize]) : []);
    const holdings = sectionOf(positions, (answer) => buildHoldings({ positions: answer.positions, performance: perf, lotSizes, language }), language);
    if (holdings.status === 'ready') holdings.reload = () => Promise.all([positions.refresh(), performance.refresh()]);
    const run = { status: 'ready', data: buildRun({ run: workspace.run, runs: runs.hasLoaded ? runs.data.runs : null, performance: perf, language }) };
    return { status: 'ready', account, equity, allocation: sectionOf(performance, (data) => buildAllocation(data, language), language), holdings, run, ledger: UNAVAILABLE };
  }, [workspace.account, workspace.run, workspace.accountsStatus, workspace.accountId, workspace.retryAccounts, ready, performance, cash, positions, runs, lots, language]);
}
