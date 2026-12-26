import { useState } from 'react';
import { useLanguage, useT } from '../../i18n/index.js';
import { ConfirmDialog, Quote } from '../staff/StaffParts.jsx';
import { MODERATION_MESSAGES } from './messages.js';
import { RESTRICTIONS_HEADING_ID, RestrictionsPage } from './RestrictionsPage.jsx';
import { RevokeDialog } from './RevokeDialog.jsx';
import { useUserRestrictions } from './useStaffModerationReads.js';
import { useModerationActions } from './useStaffModerationWrites.js';
import { checkRestrictionDraft, scopeWord } from './staffModerationModel.js';
import { maskUsername } from '../../utils/credentialMask.js';
import { checkDuration } from '../../utils/staffModerationContract.js';
import { canUseStaffModeration } from '../../utils/staffModerationPermissions.js';

const EMPTY = Object.freeze({ scope: null, days: '', reason: '' });
const stamp = (data) => JSON.stringify(data.data.map((item) => [item.restrictionId, item.active, item.revokedAt]));

/**
 * Pembatasan pengguna with its hooks: the restrictions of one user (one read, manual refresh) and its two writes (restrict, revoke), each one explicit action, one POST, never repeated by the app. The grant is read on EVERY render. The drafts
 * (the form, the reason of a revoke) live here in memory only, survive a closed dialog after a refusal or an uncertain outcome, and go with the session and the user (the route keys this screen). A revoke dialog opened on a restriction that is
 * no longer active, or on a list that changed, can not send.
 * @param {{ user: object | null, userId: number }} props
 */
export function RestrictionsScreen({ user, userId }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  const allowed = canUseStaffModeration(user);
  const read = useUserRestrictions({ enabled: allowed, userId });
  const act = useModerationActions({ onApplied: () => read.retry() });
  const [draft, setDraft] = useState(EMPTY);
  const [problems, setProblems] = useState({});
  const [confirmGrant, setConfirmGrant] = useState(null); // { stamp, draft }
  const [revoking, setRevoking] = useState(null); // { restriction, stamp }
  const [revokeReason, setRevokeReason] = useState('');
  const gone = read.error?.status === 404;
  const data = read.data && !gone ? read.data : null;

  const reviewGrant = () => {
    const found = checkRestrictionDraft(draft, language);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    act.clearNotice();
    act.clearRefusal();
    setConfirmGrant({ stamp: stamp(data), draft: { ...draft } });
  };
  const sendGrant = async () => {
    const outcome = await act.grant({ userId, scope: confirmGrant.draft.scope, reason: confirmGrant.draft.reason, durationDays: confirmGrant.draft.days });
    if (outcome === 'success') {
      setConfirmGrant(null);
      setDraft(EMPTY);
    } else if (outcome === 'uncertain') setConfirmGrant(null);
  };
  const sendRevoke = async () => {
    const outcome = await act.revoke({ restrictionId: revoking.restriction.restrictionId, reason: revokeReason });
    if (outcome === 'success') {
      setRevoking(null);
      setRevokeReason('');
    } else if (outcome === 'uncertain') setRevoking(null);
  };
  const closeGrant = () => {
    if (act.running !== null) return;
    setConfirmGrant(null);
    act.clearRefusal();
  };
  const closeRevoke = () => {
    if (act.running !== null) return;
    setRevoking(null);
    act.clearRefusal();
  };
  const grantStill = confirmGrant && data ? confirmGrant.stamp === stamp(data) : false;
  const live = revoking && data ? data.data.find((item) => item.restrictionId === revoking.restriction.restrictionId) : null;
  const revokeStill = allowed && live !== null && live !== undefined && live.active && revoking.stamp === stamp(data);
  const asked = confirmGrant?.draft;
  const days = asked ? checkDuration(asked.days).value : null;
  return (
    <>
      <RestrictionsPage
        userId={userId}
        read={read}
        act={act}
        draft={draft}
        onDraft={(patch) => { setProblems({}); setDraft((now) => ({ ...now, ...patch })); }}
        problems={problems}
        canWrite={allowed}
        onReviewGrant={reviewGrant}
        onRevoke={(restriction) => { act.clearNotice(); act.clearRefusal(); setRevoking({ restriction, stamp: stamp(data) }); }}
        showRefusal={confirmGrant === null && revoking === null}
      />
      {confirmGrant && data ? (
        <ConfirmDialog
          title={t('grant.title', { name: maskUsername(data.username) })}
          description={t('dialog.text')}
          facts={[{ label: t('grant.user'), value: `${maskUsername(data.username)} · ID ${data.userId}` }, { label: t('grant.what'), value: scopeWord(asked.scope, language) }, { label: t('grant.length'), value: days === null ? t('grant.open') : t('grant.days', { days }) }]}
          consequences={[t(`scopeEffect.${asked.scope}`), days === null ? t('grant.endsOpen') : t('grant.endsDays', { days }), t('grant.told')]}
          confirmLabel={t('grant.confirm')}
          warning={t('warning')}
          allowed={allowed && grantStill}
          notAllowedText={t(allowed ? 'grant.changed' : 'moderatorGone')}
          submitting={act.running === 'grant'}
          refusal={act.refusal?.kind === 'grant' ? act.refusal : null}
          onConfirm={sendGrant}
          onClose={closeGrant}
          onRefresh={() => { setConfirmGrant(null); act.clearRefusal(); read.retry(); }}
          returnFocusId={RESTRICTIONS_HEADING_ID}
        >
          <Quote label={t('dialog.reason')}>{asked.reason.trim()}</Quote>
        </ConfirmDialog>
      ) : null}
      {revoking && data ? (
        <RevokeDialog
          restriction={revoking.restriction}
          username={data.username}
          userId={data.userId}
          reason={revokeReason}
          onReasonChange={setRevokeReason}
          allowed={revokeStill}
          submitting={act.running === 'revoke'}
          problem={act.problems.reason}
          refusal={act.refusal?.kind === 'revoke' ? act.refusal : null}
          onSubmit={sendRevoke}
          onClose={closeRevoke}
          onRefresh={() => { setRevoking(null); act.clearRefusal(); read.retry(); }}
          returnFocusId={RESTRICTIONS_HEADING_ID}
        />
      ) : null}
    </>
  );
}
