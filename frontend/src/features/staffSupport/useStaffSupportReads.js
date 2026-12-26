import { useReadResource } from '../../hooks/useReadResource.js';
import { getStaffSupportApi } from '../../services/staffServices.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { LIST_PAGE_SIZE } from '../staff/staffModel.js';

const authContextNow = () => `auth:${useAuthStore.getState().generation}`;

/**
 * One Staff Support read, made only when `enabled` (the user holds SUPPORT or ADMIN), keyed by the authentication generation: another session aborts the read and clears the data (a case with its internal notes included), and a late answer of
 * an old session is dropped. No timer, no polling, no cache, nothing in browser storage; `retry` (the manual refresh) is the only way to ask again, and it sends a GET only. `status`: 'off' | 'loading' | 'error' | 'ready'.
 */
function useSupportRead(name, load, { enabled, extraKey = '' }) {
  const context = useAuthStore((state) => `auth:${state.generation}`);
  const read = useReadResource(load, { key: `staffSupport:${name}${extraKey}`, enabled, context, getContext: authContextNow });
  const base = { data: read.data, error: read.error, retry: read.refresh, refreshing: read.isLoading && read.hasLoaded, retrying: read.isLoading && read.error !== null, stale: read.isStale };
  if (!enabled) return { ...base, status: 'off' };
  if (read.error?.status === 403) return { ...base, data: null, stale: false, status: 'error' }; // the grant is gone or the code step is not done (Batch 21g): nothing of the older answer stays on the screen as "stale"
  if (read.hasLoaded) return { ...base, status: 'ready' };
  if (read.error) return { ...base, status: 'error' };
  return { ...base, status: 'loading' };
}

/** The queue or my cases, one page (GET /staff/support/cases). */
export const useSupportQueue = ({ enabled, scope, page }) => useSupportRead('queue', ({ signal }) => getStaffSupportApi().listCases({ scope, page, pageSize: LIST_PAGE_SIZE, signal }), { enabled, extraKey: `:${scope}:${page}` });
/** One case with its messages, internal notes included (GET /staff/support/cases/{id}). */
export const useSupportCase = ({ enabled, caseId }) => useSupportRead('case', ({ signal }) => getStaffSupportApi().getCase({ caseId, signal }), { enabled, extraKey: `:${caseId}` });
