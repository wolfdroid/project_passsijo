import { useReadResource } from '../../hooks/useReadResource.js';
import { getStaffModerationApi } from '../../services/staffServices.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { LIST_PAGE_SIZE } from '../staff/staffModel.js';

const authContextNow = () => `auth:${useAuthStore.getState().generation}`;

/**
 * One Staff Moderation read, made only when `enabled` (the user holds MODERATOR), keyed by the authentication generation: another session aborts the read and clears the data (a report, a flag, the text of a post), and a late answer of an
 * old session is dropped. No timer, no polling, no cache, nothing in browser storage; `retry` (the manual refresh) is the only way to ask again, and it sends a GET only. `status`: 'off' | 'loading' | 'error' | 'ready'.
 */
function useModerationRead(name, load, { enabled, extraKey = '' }) {
  const context = useAuthStore((state) => `auth:${state.generation}`);
  const read = useReadResource(load, { key: `staffModeration:${name}${extraKey}`, enabled, context, getContext: authContextNow });
  const base = { data: read.data, error: read.error, retry: read.refresh, refreshing: read.isLoading && read.hasLoaded, retrying: read.isLoading && read.error !== null, stale: read.isStale };
  if (!enabled) return { ...base, status: 'off' };
  if (read.error?.status === 403) return { ...base, data: null, stale: false, status: 'error' }; // the grant is gone or the code step is not done (Batch 21g): nothing of the older answer stays on the screen as "stale"
  if (read.hasLoaded) return { ...base, status: 'ready' };
  if (read.error) return { ...base, status: 'error' };
  return { ...base, status: 'loading' };
}

/** The revisions that wait for a decision, one page (GET /staff/moderation/queue). */
export const useModerationQueue = ({ enabled, page }) => useModerationRead('queue', ({ signal }) => getStaffModerationApi().listQueue({ page, pageSize: LIST_PAGE_SIZE, signal }), { enabled, extraKey: `:${page}` });
/** One revision with its reports, flags, decisions and the author's restrictions (GET /staff/moderation/revisions/{id}). */
export const useModerationRevision = ({ enabled, postRevisionId }) => useModerationRead('revision', ({ signal }) => getStaffModerationApi().getRevision({ postRevisionId, signal }), { enabled, extraKey: `:${postRevisionId}` });
/** The restrictions of one user (GET /staff/moderation/users/{id}/restrictions). */
export const useUserRestrictions = ({ enabled, userId }) => useModerationRead('restrictions', ({ signal }) => getStaffModerationApi().listRestrictions({ userId, signal }), { enabled, extraKey: `:${userId}` });
