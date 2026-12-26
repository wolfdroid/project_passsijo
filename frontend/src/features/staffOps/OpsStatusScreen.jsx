import { useState } from 'react';
import { useLanguage } from '../../i18n/index.js';
import { DeadOutboxSection, OUTBOX_HEADING_ID } from './DeadOutboxSection.jsx';
import { OpsStatusPage } from './OpsStatusPage.jsx';
import { OutboxReplayDialog } from './OutboxReplayDialog.jsx';
import { describeOpsRole } from './staffOpsModel.js';
import { useDeadOutbox, useOpsStatus } from './useStaffOpsReads.js';
import { useOutboxReplay } from './useStaffOpsWrites.js';
import { canReadDeadOutbox, canReadOpsStatus, canReplayOutbox } from '../../utils/staffOpsPermissions.js';

/**
 * Status layanan with its hooks: the status (one read), the dead outbox (one page at a time) and the replay of one event (one explicit action, one confirmation, one POST). Every refresh is manual and sends a GET only. After a CONFIRMED
 * replay both reads are made again; after an uncertain one nothing is made until the person asks.
 * @param {{ user: object | null }} props
 */
export function OpsStatusScreen({ user }) {
  const language = useLanguage();
  const [page, setPage] = useState(1);
  const status = useOpsStatus({ enabled: canReadOpsStatus(user) });
  const dead = useDeadOutbox({ enabled: canReadDeadOutbox(user), page });
  const replay = useOutboxReplay({ onApplied: () => { dead.retry(); status.retry(); } });
  const showFailed = () => {
    const heading = document.getElementById(OUTBOX_HEADING_ID);
    heading?.scrollIntoView?.({ block: 'start' });
    heading?.focus();
  };
  const refreshAfterRefusal = () => {
    replay.close();
    dead.retry();
  };
  return (
    <>
      <OpsStatusPage read={status} roleText={describeOpsRole(user, 'status', language)} onShowFailed={canReadDeadOutbox(user) ? showFailed : undefined}>
        {canReadDeadOutbox(user) ? (
          <DeadOutboxSection read={dead} page={page} canReplay={canReplayOutbox(user)} writing={replay.submitting} notice={replay.notice} onPage={setPage} onReplay={replay.open} onDismissNotice={replay.dismissNotice} />
        ) : null}
      </OpsStatusPage>
      {replay.target ? (
        <OutboxReplayDialog
          event={replay.target}
          allowed={canReplayOutbox(user)}
          submitting={replay.submitting}
          problems={replay.problems}
          refusal={replay.refusal}
          onSubmit={replay.submit}
          onClose={replay.close}
          onRefresh={refreshAfterRefusal}
          returnFocusId={OUTBOX_HEADING_ID}
        />
      ) : null}
    </>
  );
}
