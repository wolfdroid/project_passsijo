import { useState } from 'react';
import { ModerationQueuePage } from './ModerationQueuePage.jsx';
import { useModerationQueue } from './useStaffModerationReads.js';
import { canUseStaffModeration } from '../../utils/staffModerationPermissions.js';

/**
 * Moderasi with its hook: one page of the queue (one read, manual refresh). `user` is the profile of the session; `onOpenUser` (from the route) opens the restrictions page of one user by an exact id.
 * @param {{ user: object | null, onOpenUser: (userId: number) => void }} props
 */
export function ModerationQueueScreen({ user, onOpenUser }) {
  const [page, setPage] = useState(1);
  const read = useModerationQueue({ enabled: canUseStaffModeration(user), page });
  return <ModerationQueuePage read={read} page={page} onPage={setPage} onOpenUser={onOpenUser} />;
}
