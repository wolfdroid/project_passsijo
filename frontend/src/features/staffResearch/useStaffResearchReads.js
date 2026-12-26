import { useReadResource } from '../../hooks/useReadResource.js';
import { getStaffResearchApi } from '../../services/staffServices.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { LIST_PAGE_SIZE } from '../staff/staffModel.js';

const authContextNow = () => `auth:${useAuthStore.getState().generation}`;

/**
 * One Staff Research read, made only when `enabled` (the user holds RESEARCH_PUBLISHER), keyed by the authentication generation: another session aborts the read and clears the data (a draft, a workflow history, a grant), and a late answer of an
 * old session is dropped. No timer, no polling, no cache, nothing in browser storage; `retry` (the manual refresh) is the only way to ask again, and it sends a GET only. `status`: 'off' | 'loading' | 'error' | 'ready'.
 */
function useResearchRead(name, load, { enabled, extraKey = '' }) {
  const context = useAuthStore((state) => `auth:${state.generation}`);
  const read = useReadResource(load, { key: `staffResearch:${name}${extraKey}`, enabled, context, getContext: authContextNow });
  const base = { data: read.data, error: read.error, retry: read.refresh, refreshing: read.isLoading && read.hasLoaded, retrying: read.isLoading && read.error !== null, stale: read.isStale };
  if (!enabled) return { ...base, status: 'off' };
  if (read.error?.status === 403) return { ...base, data: null, stale: false, status: 'error' }; // the grant is gone or the code step is not done (Batch 21g): nothing of the older answer stays on the screen as "stale"
  if (read.hasLoaded) return { ...base, status: 'ready' };
  if (read.error) return { ...base, status: 'error' };
  return { ...base, status: 'loading' };
}

/** The documents, one page, optionally of one DOCUMENT status (DRAFT, APPROVED, WITHDRAWN). */
export const useResearchDocuments = ({ enabled, status, page }) => useResearchRead('documents', ({ signal }) => getStaffResearchApi().listDocuments({ status, page, pageSize: LIST_PAGE_SIZE, signal }), { enabled, extraKey: `:${status ?? 'all'}:${page}` });
/** One document with every version. */
export const useResearchDocument = ({ enabled, documentId }) => useResearchRead('document', ({ signal }) => getStaffResearchApi().getDocument({ documentId, signal }), { enabled, extraKey: `:${documentId}` });
/** The access grants of one document (asked only when the document is ENTITLED: `enabled`). */
export const useResearchGrants = ({ enabled, documentId }) => useResearchRead('grants', ({ signal }) => getStaffResearchApi().listGrants({ documentId, signal }), { enabled, extraKey: `:${documentId}` });
/** What the AI assistant knows, and what is held back. */
export const useAssistantKnowledge = ({ enabled }) => useResearchRead('knowledge', ({ signal }) => getStaffResearchApi().getKnowledge({ signal }), { enabled });
/** The research authors. */
export const useResearchAuthors = ({ enabled }) => useResearchRead('authors', ({ signal }) => getStaffResearchApi().listAuthors({ signal }), { enabled });
