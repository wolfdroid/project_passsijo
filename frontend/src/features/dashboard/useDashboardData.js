import { useCallback, useEffect, useMemo, useState } from 'react';
import { readRequestContext, useRequestContext } from '../../hooks/requestContext.js';
import { syncWorkspaceAccounts } from '../../hooks/syncWorkspaceAccounts.js';
import { useReadResource } from '../../hooks/useReadResource.js';
import { getDashboardApi } from '../../services/readTransport.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { useWorkspaceStore } from '../../stores/useWorkspaceStore.js';
import { buildCommunity, buildEquity, buildHero, buildIndex, buildOrders, buildPositions, buildResearch } from './dashboardModel.js';
import { useLanguage } from '../../i18n/index.js';

/**
 * The data of the customer Beranda (Batch 9b): independent reads, one per endpoint of the contract, shown section by section.
 *
 *   who   (auth generation)           accounts, instruments, indices, research, feed
 *   where (+ account and run)         performance, cash, positions, orders
 *
 * The account and run come from GET /accounts, handed to the workspace store (which already forgets everything when the session
 * changes); the reads that need them wait for them. Every read goes through useReadResource, so each one is aborted when its context
 * changes and an answer from an old session, account or run is never shown, not even for a render. A failed read stays in its own
 * section (with its own retry); the other sections go on. There is no automatic retry: `retry` asks once. Nothing is cached or
 * persisted here, and nothing is written: the data service offers reads only.
 *
 * @returns {Record<string, { status: 'loading' | 'ready' | 'empty' | 'error', data: any, stale: boolean, error: unknown, retry: () => void, retrying?: boolean }>}
 *   `retrying` (error cards): the retry is on the wire; the card keeps the error until the answer, and its button is busy.
 */
const authContextNow = () => `auth:${useAuthStore.getState().generation}`;

export function useDashboardData() {
  const api = getDashboardApi();
  const authContext = useAuthStore((state) => `auth:${state.generation}`);
  const requestContext = useRequestContext();
  const accountId = useWorkspaceStore((state) => state.accountId);
  const runId = useWorkspaceStore((state) => state.runId);
  const run = useWorkspaceStore((state) => state.runs.find((item) => item.paperRunId === state.runId) ?? null);
  const ready = accountId !== null && runId !== null;
  const language = useLanguage();

  const who = { context: authContext, getContext: authContextNow };
  const where = { context: requestContext, getContext: readRequestContext, enabled: ready };

  const accounts = useReadResource(({ signal }) => api.listAccounts({ signal }), { key: 'dashboard:accounts', ...who });
  const instruments = useReadResource(({ signal }) => api.listInstruments({ signal }), { key: 'dashboard:instruments', ...who });
  const indices = useReadResource(({ signal }) => api.getIndices({ signal }), { key: 'dashboard:indices', ...who });
  const research = useReadResource(({ signal }) => api.listResearch({ signal }), { key: 'dashboard:research', ...who });
  const feed = useReadResource(({ signal }) => api.listFeed({ signal }), { key: 'dashboard:feed', ...who });
  const performance = useReadResource(({ signal }) => api.getPerformance({ accountId, paperRunId: runId, signal }), { key: 'dashboard:performance', ...where });
  const cash = useReadResource(({ signal }) => api.getCash({ accountId, paperRunId: runId, signal }), { key: 'dashboard:cash', ...where });
  const positions = useReadResource(({ signal }) => api.listPositions({ accountId, paperRunId: runId, signal }), { key: 'dashboard:positions', ...where });
  const orders = useReadResource(({ signal }) => api.listOrders({ accountId, paperRunId: runId, signal }), { key: 'dashboard:orders', ...where });

  // One retry at a time per card: pressing "Coba lagi" again while its read is on the wire joins that read instead of starting another.
  // (A retry held from an old render is not blocked by this: it asks again through the hook's own refresh, which uses the context of now.)
  const [flights] = useState(() => new Map());
  const guard = useCallback((key, refresh) => () => {
    const running = flights.get(key);
    if (running) return running;
    const promise = Promise.resolve(refresh()).finally(() => flights.delete(key));
    flights.set(key, promise);
    return promise;
  }, [flights]);

  // The accounts of the session go to the workspace store, which holds the choice of account and run (never the business data).
  useEffect(() => {
    if (accounts.data) syncWorkspaceAccounts(accounts.data, authContext); // only while this session is still the session (Batch 10d: a late answer never refills a signed-out store)
  }, [accounts.data, authContext]);

  const account = accounts.data?.find((item) => item.accountId === accountId) ?? null;

  return useMemo(() => {
    const view = (resource, build, { empty = () => false, key = 'section' } = {}) => {
      const retry = guard(key, resource.refresh);
      if (resource.error && !resource.hasLoaded) return { status: 'error', data: null, stale: false, error: resource.error, retry, retrying: resource.isLoading };
      if (!resource.hasLoaded) return { status: 'loading', data: null, stale: false, error: null, retry };
      const data = build(resource.data);
      return { status: empty(data) ? 'empty' : 'ready', data, stale: resource.isStale, error: resource.error, retry };
    };

    // What the account-scoped sections show while there is no account (yet): loading, the accounts' own failure, or "no account".
    const accountsRetry = guard('accounts', accounts.refresh);
    const waiting = () => {
      // An account is chosen but it has no run to read: nothing to wait for, so it is said, not "loading" for ever.
      if (accountId !== null && runId === null && accounts.hasLoaded) return { status: 'empty', data: null, stale: false, error: null, retry: accountsRetry, reason: 'noRun' };
      if (accounts.error && !accounts.hasLoaded) return { status: 'error', data: null, stale: false, error: accounts.error, retry: accountsRetry, retrying: accounts.isLoading };
      if (accounts.hasLoaded && accounts.data.length === 0) return { status: 'empty', data: null, stale: false, error: null, retry: accountsRetry, reason: 'noAccount' };
      return { status: 'loading', data: null, stale: false, error: null, retry: accountsRetry };
    };
    const scoped = (resource, build, options) => (ready ? view(resource, build, options) : waiting());

    const performanceView = scoped(performance, (data) => data, { key: 'performance' });
    const equity = performanceView.data
      ? { ...performanceView, data: buildEquity({ performance: performanceView.data, cash: cash.hasLoaded ? cash.data : null }) }
      : performanceView;

    const positionsView = scoped(positions, (list) => list, { key: 'positions', empty: (list) => list.length === 0 });
    const positionRows = positionsView.data !== null
      ? { ...positionsView, data: buildPositions({ positions: positionsView.data, performance: performance.hasLoaded ? performance.data : null, instruments: instruments.hasLoaded ? instruments.data : null }) }
      : positionsView;

    const ordersView = scoped(orders, (list) => list, { key: 'orders', empty: (list) => list.length === 0 });
    const orderRows = ordersView.data !== null
      ? { ...ordersView, data: buildOrders({ orders: ordersView.data, instruments: instruments.hasLoaded ? instruments.data : null }) }
      : ordersView;

    const indexView = view(indices, (data) => data, { key: 'indices', empty: (data) => data.indices.length === 0 });
    return {
      hero: accounts.hasLoaded ? { status: 'ready', data: buildHero(account, run, language), stale: false, error: null, retry: accountsRetry } : { status: accounts.error ? 'error' : 'loading', data: null, stale: false, error: accounts.error, retry: accountsRetry },
      equity,
      index: indexView.status === 'ready' ? { ...indexView, data: buildIndex({ indices: indexView.data }) } : indexView,
      positions: positionRows,
      orders: orderRows,
      research: view(research, (items) => buildResearch(items, language), { key: 'research', empty: (rows) => rows.length === 0 }),
      community: view(feed, (items) => buildCommunity(items, language), { key: 'feed', empty: (rows) => rows.length === 0 }),
    };
  }, [accounts, account, accountId, cash, feed, guard, indices, instruments, orders, performance, positions, ready, research, run, runId, language]);
}
