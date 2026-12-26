import { useState } from 'react';
import { SupportQueuePage } from './SupportQueuePage.jsx';
import { QUEUE_PAGE_SIZE, useSupportQueue } from './useStaffSupportReads.js';
import { canReadAnyCase, canUseStaffSupport } from '../../utils/staffSupportPermissions.js';

/**
 * Dukungan with its hooks: TWO reads, the cases of the queue and my cases (the two tabs and their counts are the `total` of these two answers, so no count is guessed and no third "all" read exists), each with its own page. A tab only
 * changes which of the two is drawn; the reads are made once, and the manual refresh asks both again with a GET. `user` is the profile of the session; `onOpenCase` (from the route) opens the page of a case by its id for an ADMIN.
 * @param {{ user: object | null, onOpenCase: (caseId: number) => void }} props
 */
export function SupportQueueScreen({ user, onOpenCase }) {
  const [tab, setTab] = useState('queue');
  const [pages, setPages] = useState({ queue: 1, mine: 1 });
  const enabled = canUseStaffSupport(user);
  const queue = useSupportQueue({ enabled, scope: 'queue', page: pages.queue });
  const mine = useSupportQueue({ enabled, scope: 'mine', page: pages.mine });
  return (
    <SupportQueuePage
      reads={{ queue, mine }}
      tab={tab}
      pages={pages}
      pageSize={QUEUE_PAGE_SIZE}
      onTab={setTab}
      onPage={(page) => setPages((current) => ({ ...current, [tab]: page }))}
      onOpenById={canReadAnyCase(user) ? onOpenCase : undefined}
    />
  );
}
