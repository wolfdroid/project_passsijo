import { Button, Disclosure, Icon, InlineNotice, StatusBadge, Timestamp } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { RevealableUsername } from '../staff/RevealableUsername.jsx';
import { CARD, CardHead, Fact, FactRows, GOLDEN, PAGE, PageTop, ReadState, RefusalAlert, UncertainNotice } from '../staff/StaffParts.jsx';
import { CaseMessage } from './CaseMessage.jsx';
import { InternalNotes } from './InternalNotes.jsx';
import { SUPPORT_MESSAGES } from './messages.js';
import { ReplyComposer } from './ReplyComposer.jsx';
import { priorityWord, STATUS_TONES } from './staffSupportModel.js';

export const CASE_HEADING_ID = 'staff-support-case-heading';

/** What came of the last write, next to the thing it was about. "Berhasil" only after the server confirmed; "Belum pasti" is never worded as done or as failed, and offers the one safe action: read again. */
function Notice({ notice, caseNumber, ...rest }) {
  const t = useT(SUPPORT_MESSAGES);
  if (!notice) return null;
  const key = notice.action === 'message' && notice.visibility === 'INTERNAL' ? 'note' : notice.action;
  if (notice.kind === 'success') return <InlineNotice tone="success" onDismiss={rest.onDismiss}>{t(`done.${key}`, { number: caseNumber })}</InlineNotice>;
  return <UncertainNotice {...rest} label={t('uncertain.reload')}>{t(`uncertain.${key}`)}</UncertainNotice>;
}

/** The subject, the state and the four facts an agent needs first; the rest is one press away. */
function CaseFacts({ supportCase }) {
  const t = useT(SUPPORT_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  const language = useLanguage();
  const more = [
    { label: t('opened'), value: <Timestamp value={supportCase.openedAt} /> },
    { label: t('firstReply'), value: <Timestamp value={supportCase.firstRespondedAt} placeholder={t('notYet')} /> },
    supportCase.resolvedAt ? { label: t('resolvedAt'), value: <Timestamp value={supportCase.resolvedAt} /> } : null,
    supportCase.orderId !== null ? { label: t('order'), value: `#${supportCase.orderId}` } : null,
    supportCase.paperTransferId !== null ? { label: t('transfer'), value: `#${supportCase.paperTransferId}` } : null,
  ].filter(Boolean);
  return (
    <section aria-label={t('facts')} className={`${CARD} flex flex-col gap-4`}>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusBadge tone={STATUS_TONES[supportCase.status]}>{t(`status.${supportCase.status}`)}</StatusBadge>
        <span className="text-label text-ink-2">{t(`category.${supportCase.category}`)} · {t('priority.of', { priority: priorityWord(supportCase.priority, language) })}</span>
      </div>
      <p className="min-w-0 break-words text-sub font-bold text-ink">{supportCase.subject}</p>
      <dl className="m-0 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Fact icon="person" label={t('customer')}><RevealableUsername user={supportCase.customer} source="SUPPORT_CASE" sourceId={supportCase.caseId} label={t('customerName')} /></Fact>
        <Fact icon="support-agent" label={t('agent')}>{supportCase.assignedTo ? supportCase.assignedTo.username : t('noAgent')}</Fact>
        <Fact icon="schedule" label={t('due')}><Timestamp value={supportCase.firstResponseDueAt} placeholder={t('noDue')} /></Fact>
        <Fact icon="check-circle" label={t('resolveDue')}><Timestamp value={supportCase.resolutionDueAt} placeholder={t('noDue')} /></Fact>
      </dl>
      <div className="border-t border-line pt-1"><Disclosure label={shared('details')}><FactRows rows={more} /></Disclosure></div>
    </section>
  );
}

/**
 * Detail kasus (FigCraft s70), drawn from what it is given: the case, who it belongs to, the conversation (customer messages, staff replies the customer can read, and INTERNAL notes, told apart in words), and the one panel of actions this person
 * has NOW (take it, write and resolve, or read only). Nothing is fetched here and nothing is sent: the buttons call the functions it is given.
 *
 * @param {{ read: object, access: { canAssign: boolean, canWork: boolean, why: string } | null, act: object, onOpenResolve: () => void }} props
 */
export function SupportCasePage({ read, access, act, onOpenResolve }) {
  const t = useT(SUPPORT_MESSAGES);
  // a read that now says 404 (the case became another agent's, or is gone) shows NOTHING of the older answer: its messages and internal notes are not shown on to somebody who may no longer read them
  const gone = read.error?.status === 404;
  const supportCase = gone ? null : read.data;
  const ready = read.status === 'ready' && !gone;
  const submitting = act.running !== null;
  // the customer-visible messages and the INTERNAL notes are told apart by the contract's `visibility` and drawn in two places: nothing internal sits in the conversation the customer reads
  const visibleMessages = supportCase ? supportCase.messages.filter((message) => message.visibility !== 'INTERNAL') : [];
  const internalNotes = supportCase ? supportCase.messages.filter((message) => message.visibility === 'INTERNAL') : [];
  return (
    <div className={PAGE}>
      <PageTop headingId={CASE_HEADING_ID} title={supportCase ? t('case', { number: supportCase.caseNumber }) : t('detail')} back={{ to: '/staff/dukungan', label: t('back') }} read={ready ? read : null} />
      <ReadState read={gone ? { ...read, status: 'error' } : read} loadingLabel={t('loadingList')} title={t(gone ? 'notFound' : 'listError')} message={gone ? t('notFoundText') : undefined} rows={5} />
      {ready ? (
        <>
          <Notice notice={act.notice} caseNumber={supportCase.caseNumber} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={act.clearNotice} />
          <CaseFacts supportCase={supportCase} />
          <div className={GOLDEN}>
            <div className="flex min-w-0 flex-col gap-5">
              <section aria-labelledby="staff-support-conversation" className={`${CARD} flex flex-col gap-4`}>
                <CardHead icon="inbox" id="staff-support-conversation" title={t('conversation')} />
                <ul aria-label={t('conversationList')} className="flex flex-col gap-3">{visibleMessages.map((message) => <CaseMessage key={message.messageId} message={message} />)}</ul>
              </section>
              <section aria-labelledby="staff-support-actions" className={`${CARD} flex flex-col gap-4`}>
                <CardHead icon="send" id="staff-support-actions" title={t('actions')} />
                <RefusalAlert refusal={act.refusal} onRefresh={read.retry} refreshLabel={t('reload')} />
                {access?.canAssign ? (
                  <>
                    <p className="text-label text-ink-2">{t('assignText')}</p>
                    <Button onClick={act.assign} loading={act.running === 'assign'} loadingLabel={t('assigning')} disabled={submitting} className="sm:min-w-52 sm:self-start">{t('assign')}</Button>
                  </>
                ) : null}
                {access?.canWork ? (
                  <>
                    <ReplyComposer submitting={act.running === 'message' && act.runningVisibility === 'CUSTOMER'} busy={submitting} problems={act.problems} onSubmit={act.postMessage} />
                    <div className="flex flex-col gap-2 border-t border-line pt-4 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-label text-ink-2">{t('resolveText')}</p>
                      <Button variant="secondary" onClick={onOpenResolve} disabled={submitting} className="sm:min-w-52">{t('resolveOpen')}</Button>
                    </div>
                  </>
                ) : null}
                {access && !access.canAssign && !access.canWork ? <p className="flex items-start gap-2 text-label text-ink-2"><Icon name="lock" size={20} />{t(`readOnly.${access.why === 'resolved' || access.why === 'closed' ? access.why : 'other'}`)}</p> : null}
              </section>
            </div>
            <InternalNotes notes={internalNotes} canAdd={access?.canWork === true} submitting={act.running === 'message' && act.runningVisibility === 'INTERNAL'} busy={submitting} problems={act.problems} onSubmit={act.postMessage} />
          </div>
        </>
      ) : null}
    </div>
  );
}
