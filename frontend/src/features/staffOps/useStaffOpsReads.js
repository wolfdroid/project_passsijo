import { useReadResource } from '../../hooks/useReadResource.js';
import { getStaffOpsApi } from '../../services/staffServices.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { LIST_PAGE_SIZE } from '../staff/staffModel.js';

const authContextNow = () => `auth:${useAuthStore.getState().generation}`;

/**
 * One Staff Ops read, made only when `enabled` (the user holds a grant that route accepts), keyed by the authentication generation: another session aborts the read and clears the data, and a late answer of an old session is dropped.
 * No timer, no polling, no cache, nothing in browser storage; `retry` (the manual refresh) is the only way to ask again, and it sends a GET only. `status`: 'off' | 'loading' | 'error' | 'ready'; `refreshing` while an older answer is still shown.
 */
function useOpsRead(name, load, { enabled, extraKey = '' }) {
  const context = useAuthStore((state) => `auth:${state.generation}`);
  const read = useReadResource(load, { key: `staffOps:${name}${extraKey}`, enabled, context, getContext: authContextNow });
  const base = { data: read.data, error: read.error, retry: read.refresh, refreshing: read.isLoading && read.hasLoaded, retrying: read.isLoading && read.error !== null, stale: read.isStale };
  if (!enabled) return { ...base, status: 'off' };
  if (read.error?.status === 403) return { ...base, data: null, stale: false, status: 'error' }; // the grant is gone or the code step is not done (Batch 21g): nothing of the older answer stays on the screen as "stale"
  if (read.hasLoaded) return { ...base, status: 'ready' };
  if (read.error) return { ...base, status: 'error' };
  return { ...base, status: 'loading' };
}

/** The six switches (GET /staff/ops/service-controls). */
export const useServiceControls = ({ enabled }) => useOpsRead('controls', ({ signal }) => getStaffOpsApi().getServiceControls({ signal }), { enabled });
/** The operations status (GET /staff/ops/status), in full. */
export const useOpsStatus = ({ enabled }) => useOpsRead('status', ({ signal }) => getStaffOpsApi().getOpsStatus({ signal }), { enabled });
/** One page of the dead outbox (GET /staff/ops/outbox/dead). */
export const useDeadOutbox = ({ enabled, page }) => useOpsRead('dead', ({ signal }) => getStaffOpsApi().listDeadOutbox({ page, pageSize: LIST_PAGE_SIZE, signal }), { enabled, extraKey: `:${page}` });
