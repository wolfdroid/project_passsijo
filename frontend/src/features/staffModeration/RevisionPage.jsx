import { InlineNotice, StatusBadge, Timestamp } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { RevealableUsername } from '../staff/RevealableUsername.jsx';
import { CARD, CardHead, Fact, GOLDEN, PAGE, PageTop, ReadState, RefusalAlert, UncertainNotice } from '../staff/StaffParts.jsx';
import { DecisionPanel } from './DecisionPanel.jsx';
import { MODERATION_MESSAGES } from './messages.js';
import { PostText } from './PostText.jsx';
import { RevisionEvidence } from './RevisionEvidence.jsx';
import { scopeWord, statusTone, statusWord } from './staffModerationModel.js';

export const REVISION_HEADING_ID = 'staff-moderation-revision-heading';
const TEXTS = ['title', 'body', 'thesis', 'riskStatement', 'evidenceText', 'investmentHorizon', 'conflictDisclosure'];

/** What came of the last write, next to the thing it was about. "Berhasil" only after the server confirmed; "Belum pasti" is never worded as done or as failed, and offers the one safe action: read again. */
function Notice({ notice, ...rest }) {
  const t = useT(MODERATION_MESSAGES);
  if (!notice) return null;
  if (notice.kind === 'success') return <InlineNotice tone="success" onDismiss={rest.onDismiss}>{t('rev.done', { done: t(`done.${notice.detail.action}`) })}</InlineNotice>;
  return <UncertainNotice {...rest} label={t('rev.reloadOnly')}>{t('uncertain.decide')}</UncertainNotice>;
}

/** Which revision this is, who wrote it and what already stops the author. */
function RevisionFacts({ revision }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  const active = [...new Set(revision.authorRestrictions.filter((item) => item.active).map((item) => item.scope))];
  return (
    <section aria-label={t('rev.summary')} className={`${CARD} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge tone={statusTone(revision.post.status)}>{statusWord(revision.post.status, language)}</StatusBadge>
        <span className="text-label text-ink-2">{revision.post.parentPostId === null ? t('rev.post') : t('rev.reply', { id: revision.post.parentPostId })} · {t(revision.isCurrentRevision ? 'rev.newest' : 'rev.older')}</span>
      </div>
      <dl className="m-0 grid gap-4 sm:grid-cols-2">
        <Fact icon="person" label={t('author')}>{revision.author.displayName} (@{revision.author.handle})</Fact>
        <Fact icon="lock" label={t('rev.account')}><RevealableUsername user={revision.author} source="MODERATION_REVISION" sourceId={revision.postRevisionId} label={t('rev.accountName')} /> · {t('user.id', { id: revision.author.userId })}</Fact>
        <Fact icon="history" label={t('revision')}>{t('rev.number', { revision: revision.revisionNo, newest: revision.post.currentRevisionNo, id: revision.postRevisionId })}</Fact>
        <Fact icon="schedule" label={t('rev.written')}><Timestamp value={revision.createdAt} /></Fact>
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-line pt-3">
        <dl className="m-0"><Fact icon="block" label={t('rev.restrictions')}>{active.length === 0 ? t('none') : active.map((scope) => scopeWord(scope, language)).join(', ')}</Fact></dl>
        <StaffLink to={`/staff/moderasi/pengguna/${revision.author.userId}`}>{t('rev.manage')}</StaffLink>
      </div>
      {revision.revisions.length > 1 ? (
        <nav aria-label={t('rev.others')} className="flex flex-wrap items-center gap-x-4">
          {revision.revisions.map((item) => (item.postRevisionId === revision.postRevisionId ? <span key={item.postRevisionId} className="text-label font-bold text-ink" aria-current="page">{t('rev.this', { revision: item.revisionNo })}</span> : <StaffLink key={item.postRevisionId} to={`/staff/moderasi/revisi/${item.postRevisionId}`}>{t('rev.one', { revision: item.revisionNo })}</StaffLink>))}
        </nav>
      ) : null}
    </section>
  );
}

/**
 * Tinjau revisi (FigCraft s66), drawn from what it is given: the exact revision (not "the latest"), who wrote it, the text as plain text, the evidence (reports, flags, earlier decisions, attachments), and the decision form. A revision that is
 * not the newest says so and links to the newest. Nothing is fetched here and nothing is sent: the buttons call the functions it is given.
 *
 * @param {{ read: object, act: object, download: object, draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, canDecide: boolean, onReview: () => void, showRefusal?: boolean }} props `showRefusal` false while the confirmation shows the refusal itself
 */
export function RevisionPage({ read, act, download, draft, onDraft, problems, canDecide, onReview, showRefusal = true }) {
  const t = useT(MODERATION_MESSAGES);
  // a read that now says 404 shows NOTHING of the older answer: the text, the reports and the reporters are not shown on once the server says the revision is not there
  const gone = read.error?.status === 404;
  const ready = read.status === 'ready' && !gone;
  const revision = gone ? null : read.data;
  const newest = revision ? revision.revisions.reduce((best, item) => (item.revisionNo > best.revisionNo ? item : best), revision.revisions[0]) : null;
  return (
    <div className={PAGE}>
      <PageTop headingId={REVISION_HEADING_ID} title={revision ? t('rev.title', { revision: revision.revisionNo, id: revision.postId }) : t('rev.titleShort')} back={{ to: '/staff/moderasi', label: t('back') }} read={ready ? read : null} />
      <ReadState read={gone ? { ...read, status: 'error' } : read} loadingLabel={t('rev.loading')} title={t(gone ? 'rev.notFound' : 'rev.error')} message={gone ? t('rev.notFoundText') : undefined} rows={5} />
      {ready ? (
        <>
          <Notice notice={act.notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={act.clearNotice} />
          <RefusalAlert refusal={showRefusal && act.refusal?.kind === 'decide' ? act.refusal : null} onRefresh={read.retry} refreshLabel={t('rev.reload')} />
          {!revision.isCurrentRevision ? (
            <div role="status" className="min-w-0 break-words rounded-md border-2 border-dashed border-warning bg-warning-soft px-4 py-3 text-label text-warning">
              <p>{t('rev.old', { revision: revision.revisionNo, newest: newest.revisionNo })}</p>
              <StaffLink to={`/staff/moderasi/revisi/${newest.postRevisionId}`}>{t('rev.openNewest', { newest: newest.revisionNo })}</StaffLink>
            </div>
          ) : null}
          <div className={GOLDEN}>
            <div className="flex min-w-0 flex-col gap-5">
              <RevisionFacts revision={revision} />
              <section aria-labelledby="mod-content" className={`${CARD} flex flex-col gap-3`}>
                <CardHead icon="description" id="mod-content" title={t('rev.content')} />
                {TEXTS.map((field) => <PostText key={field} label={t(`text.${field}`)} value={revision.content[field]} />)}
              </section>
              <RevisionEvidence revision={revision} download={download} />
            </div>
            {canDecide ? <DecisionPanel revision={revision} draft={draft} onDraft={onDraft} problems={problems} disabled={act.running !== null} onReview={onReview} /> : <p className="text-body text-ink-2">{t('decide.noRole')}</p>}
          </div>
        </>
      ) : null}
    </div>
  );
}
