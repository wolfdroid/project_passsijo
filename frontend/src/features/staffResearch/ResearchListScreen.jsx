import { useState } from 'react';
import { ResearchListPage } from './ResearchListPage.jsx';
import { useResearchDocuments } from './useStaffResearchReads.js';
import { canUseStaffResearch } from '../../utils/staffResearchPermissions.js';

/**
 * Penerbitan riset with its hook: one page of the list of one document status (one read, manual refresh). Changing the status goes back to page 1.
 * @param {{ user: object | null }} props
 */
export function ResearchListScreen({ user }) {
  const [status, setStatus] = useState(null);
  const [page, setPage] = useState(1);
  const read = useResearchDocuments({ enabled: canUseStaffResearch(user), status, page });
  return <ResearchListPage read={read} status={status} page={page} onStatus={(next) => { setStatus(next); setPage(1); }} onPage={setPage} />;
}
