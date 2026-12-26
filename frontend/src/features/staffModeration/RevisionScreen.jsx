import { useState } from 'react';
import { useLanguage, useT } from '../../i18n/index.js';
import { ConfirmDialog, Quote } from '../staff/StaffParts.jsx';
import { MODERATION_MESSAGES } from './messages.js';
import { REVISION_HEADING_ID, RevisionPage } from './RevisionPage.jsx';
import { useModerationRevision } from './useStaffModerationReads.js';
import { useModerationActions } from './useStaffModerationWrites.js';
import { useAttachmentDownload } from './useAttachmentDownload.js';
import { checkDecisionDraft, describeConsequences, DESTRUCTIVE_ACTIONS, EMPTY_DRAFT, revisionStamp, scopeWord, statusWord } from './staffModerationModel.js';
import { decisionsFor, canUseStaffModeration } from '../../utils/staffModerationPermissions.js';

/**
 * Tinjau revisi with its hooks: the revision (one read, manual refresh), the attachment download, and the decision (one explicit action, one POST, never repeated by the app). The grant is read from the profile on EVERY render, so a grant
 * that is taken away turns the form into plain text and switches the confirmation off. The draft (choice, reason, restriction) lives here in memory only: it survives a closed dialog after a refusal or an uncertain outcome and goes away with
 * the session and with the revision (the route keys this screen). A confirmation is opened on a STAMP of what the moderator looked at (status, current revision, reports, decisions): when a re-read changes it, the confirmation can no longer send,
 * and a decision that is no longer possible is dropped from the draft, so a new explicit choice and a new confirmation are needed.
 * @param {{ user: object | null, postRevisionId: number }} props
 */
export function RevisionScreen({ user, postRevisionId }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  const allowed = canUseStaffModeration(user);
  const read = useModerationRevision({ enabled: allowed, postRevisionId });
  const act = useModerationActions({ onApplied: () => read.retry() });
  const download = useAttachmentDownload({ postRevisionId, reload: read.retry });
  const [draft, setDraft] = useState(EMPTY_DRAFT);
  const [problems, setProblems] = useState({});
  const [confirm, setConfirm] = useState(null); // { stamp, draft } the draft as it was when the dialog was opened
  const gone = read.error?.status === 404;
  const revision = read.data && !gone ? read.data : null;
  const available = revision ? decisionsFor(revision).find((item) => item.action === draft.action)?.available === true : false;
  const effective = available ? draft : { ...draft, action: null };

  const review = () => {
    const found = checkDecisionDraft(effective, language);
    setProblems(found);
    if (Object.keys(found).length > 0) return;
    act.clearNotice();
    act.clearRefusal();
    setConfirm({ stamp: revisionStamp(revision), draft: effective });
  };
  const send = async () => {
    const { draft: asked } = confirm;
    const outcome = await act.decide({ postRevisionId, action: asked.action, reason: asked.reason, ...(asked.reportId === '' ? {} : { reportId: Number(asked.reportId) }), scope: asked.scope, durationDays: asked.days });
    if (outcome === 'success') {
      setConfirm(null);
      setDraft(EMPTY_DRAFT);
    } else if (outcome === 'uncertain') setConfirm(null);
  };
  const close = () => {
    if (act.running !== null) return;
    setConfirm(null);
    act.clearRefusal();
  };
  const still = confirm && revision ? confirm.stamp === revisionStamp(revision) && decisionsFor(revision).find((item) => item.action === confirm.draft.action)?.available === true : false;
  const asked = confirm?.draft;
  return (
    <>
      <RevisionPage
        read={read}
        act={act}
        download={download}
        draft={effective}
        onDraft={(patch) => { setProblems({}); setDraft((now) => ({ ...now, ...patch })); }}
        problems={problems}
        canDecide={allowed}
        onReview={review}
        showRefusal={confirm === null}
      />
      {confirm && revision ? (
        <ConfirmDialog
          title={t('dialog.title', { action: t(`action.${asked.action}`) })}
          description={t('dialog.text')}
          facts={[
            { label: t(revision.post.parentPostId === null ? 'rev.post' : 'dialog.reply'), value: `#${revision.postId}` },
            { label: t('dialog.revision'), value: t('dialog.revisionOf', { revision: revision.revisionNo, newest: revision.post.currentRevisionNo, id: revision.postRevisionId }) },
            { label: t('dialog.status'), value: statusWord(revision.post.status, language) },
            { label: t('author'), value: t('dialog.author', { handle: revision.author.handle, id: revision.author.userId }) },
            ...(asked.action === 'RESTRICT' ? [{ label: t('grant.what'), value: scopeWord(asked.scope, language) }] : []),
          ]}
          consequences={describeConsequences(asked, revision, language)}
          confirmLabel={t(`confirm.${asked.action}`)}
          warning={DESTRUCTIVE_ACTIONS.includes(asked.action) ? t('warning') : null}
          allowed={allowed && still}
          notAllowedText={t(allowed ? 'dialog.changed' : 'moderatorGone')}
          submitting={act.running === 'decide'}
          refusal={act.refusal?.kind === 'decide' ? act.refusal : null}
          onConfirm={send}
          onClose={close}
          onRefresh={() => { setConfirm(null); act.clearRefusal(); read.retry(); }}
          returnFocusId={REVISION_HEADING_ID}
        >
          <Quote label={t('dialog.reason')}>{asked.reason.trim()}</Quote>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
