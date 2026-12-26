import { Button, ErrorState, InlineNotice, LoadingState, MaskedValue, StaleNotice, StatusBadge, Timestamp } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { maskUsername } from '../../utils/credentialMask.js';
import { CaseMessage } from './CaseMessage.jsx';
import { InternalNotes } from './InternalNotes.jsx';
import { ReplyComposer } from './ReplyComposer.jsx';
import { CATEGORY_WORDS, PRIORITY_WORDS, READ_ONLY_WORDS, STATUS_TONES, STATUS_WORDS, UNCERTAIN_WORDS } from './staffSupportModel.js';

export const CASE_HEADING_ID = 'staff-support-case-heading';

function Fact({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption text-ink-2">{label}</dt>
      <dd className="min-w-0 break-words text-label font-bold text-ink">{children}</dd>
    </div>
  );
}

/** What came of the last write, next to the thing it was about. "Berhasil" only after the server confirmed; "Belum pasti" is never worded as done or as failed, and offers the one safe action: read again. */
function Notice({ notice, caseNumber, onRefresh, refreshing, onDismiss }) {
  if (!notice) return null;
  if (notice.kind === 'success') {
    const text = { assign: `Kasus ${caseNumber} sekarang milik Anda (dikonfirmasi server). Anda dapat membalas nasabah dan menambah catatan internal.`, message: notice.visibility === 'INTERNAL' ? 'Catatan internal tersimpan (dikonfirmasi server).' : 'Balasan terkirim ke nasabah (dikonfirmasi server).', resolve: 'Kasus diselesaikan dan catatan terkirim ke nasabah (dikonfirmasi server).' }[notice.action];
    return <InlineNotice tone="success" onDismiss={onDismiss}>{text} Kasus dimuat ulang.</InlineNotice>;
  }
  const words = notice.action === 'message' ? (notice.visibility === 'INTERNAL' ? UNCERTAIN_WORDS.messageInternal : UNCERTAIN_WORDS.messageCustomer) : UNCERTAIN_WORDS[notice.action];
  return <InlineNotice tone="uncertain" action={{ label: refreshing ? 'Memuat ulang…' : 'Muat ulang kasus (hanya baca)', onClick: onRefresh, disabled: refreshing }} onDismiss={onDismiss}>{words}</InlineNotice>;
}

/**
 * Detail kasus (FigCraft s70), drawn from what it is given: the case, who it belongs to, the conversation (customer messages, staff replies the customer can read, and INTERNAL notes, told apart in words), and the one panel of actions this person
 * has NOW (take it, write and resolve, or read only). Nothing is fetched here and nothing is sent: the buttons call the functions it is given.
 *
 * @param {{ read: object, access: { canAssign: boolean, canWork: boolean, why: string } | null, act: object, onOpenResolve: () => void }} props
 */
export function SupportCasePage({ read, access, act, onOpenResolve }) {
  // a read that now says 404 (the case became another agent's, or is gone) shows NOTHING of the older answer: its messages and internal notes are not shown on to somebody who may no longer read them
  const gone = read.error?.status === 404;
  const supportCase = gone ? null : read.data;
  const submitting = act.running !== null;
  // the customer-visible messages and the INTERNAL notes are told apart by the contract's `visibility` and drawn in two places: nothing internal sits in the conversation the customer reads
  const visibleMessages = supportCase ? supportCase.messages.filter((message) => message.visibility !== 'INTERNAL') : [];
  const internalNotes = supportCase ? supportCase.messages.filter((message) => message.visibility === 'INTERNAL') : [];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <StaffLink to="/staff/dukungan">← Kembali ke daftar kasus</StaffLink>
          <h1 id={CASE_HEADING_ID} tabIndex={-1} className="mt-1 break-words text-page font-bold text-ink focus:outline-none">{supportCase ? `Kasus ${supportCase.caseNumber}` : 'Detail kasus'}</h1>
        </div>
        {read.status === 'ready' && !gone ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      {read.status === 'loading' ? <LoadingState label="Memuat kasus…" shape="text" rows={5} /> : null}
      {read.status === 'error' || gone ? (
        <ErrorState
          title={read.error?.status === 404 ? 'Kasus tidak ditemukan' : 'Kasus tidak dapat dimuat'}
          message={read.error?.status === 404 ? 'Kasus ini tidak ada, atau ditugaskan kepada petugas lain dan tidak dapat Anda buka.' : describeStaffReadError(read.error)}
          requestId={read.error?.requestId ?? null}
          onRetry={read.retry}
          retrying={read.retrying}
        />
      ) : null}
      {read.status === 'ready' && !gone ? (
        <>
          {read.stale ? <StaleNotice message="Pembaruan terakhir gagal. Kasus di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
          <Notice notice={act.notice} caseNumber={supportCase.caseNumber} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={act.clearNotice} />
          <section aria-label="Ringkasan kasus" className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={STATUS_TONES[supportCase.status]}>{STATUS_WORDS[supportCase.status]}</StatusBadge>
              <span className="text-caption text-ink-2">{CATEGORY_WORDS[supportCase.category]} · Prioritas {PRIORITY_WORDS[supportCase.priority]}</span>
            </div>
            <p className="min-w-0 break-words text-section text-ink">{supportCase.subject}</p>
            <p className="text-body text-ink-2">Kasus {supportCase.caseNumber} dibuka {maskUsername(supportCase.customer.username)} pada <Timestamp value={supportCase.openedAt} />. {supportCase.assignedTo ? (access?.canWork ? 'Ditugaskan kepada Anda.' : `Ditugaskan kepada ${supportCase.assignedTo.username}.`) : 'Belum diambil siapa pun.'}</p>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label="Nasabah"><MaskedValue value={supportCase.customer.username} kind="username" label="nama nasabah" /></Fact>
              <Fact label="Petugas">{supportCase.assignedTo ? supportCase.assignedTo.username : 'Belum ada'}</Fact>
              <Fact label="Dibuka"><Timestamp value={supportCase.openedAt} /></Fact>
              <Fact label="Jawaban pertama paling lambat"><Timestamp value={supportCase.firstResponseDueAt} placeholder="Tidak ditetapkan" /></Fact>
              <Fact label="Jawaban pertama diberikan"><Timestamp value={supportCase.firstRespondedAt} placeholder="Belum" /></Fact>
              <Fact label="Target penyelesaian"><Timestamp value={supportCase.resolutionDueAt} placeholder="Tidak ditetapkan" /></Fact>
              {supportCase.resolvedAt ? <Fact label="Selesai"><Timestamp value={supportCase.resolvedAt} /></Fact> : null}
              {supportCase.orderId !== null ? <Fact label="Order terkait">#{supportCase.orderId}</Fact> : null}
              {supportCase.paperTransferId !== null ? <Fact label="Transfer terkait">#{supportCase.paperTransferId}</Fact> : null}
            </dl>
          </section>
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
            <div className="flex min-w-0 flex-col gap-6">
              <section aria-labelledby="staff-support-conversation" className="flex min-w-0 flex-col gap-3">
                <h2 id="staff-support-conversation" className="text-section font-bold text-ink">Percakapan</h2>
                <ul aria-label="Pesan yang terlihat nasabah" className="flex flex-col gap-3">{visibleMessages.map((message) => <CaseMessage key={message.messageId} message={message} />)}</ul>
              </section>
              <section aria-labelledby="staff-support-actions" className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6">
                <h2 id="staff-support-actions" className="text-section font-bold text-ink">Tindakan</h2>
                {act.refusal ? (
                  <div role="alert" className="flex flex-col items-start gap-2 rounded-md bg-loss-soft px-4 py-3 text-label text-loss">
                    <p><span className="font-bold">Ditolak: </span>{act.refusal.message}</p>
                    {act.refusal.refreshHelps ? <Button variant="link" onClick={read.retry}>Muat ulang kasus</Button> : null}
                  </div>
                ) : null}
                {access?.canAssign ? (
                  <div className="flex flex-col items-start gap-2">
                    <p className="text-body text-ink-2">Kasus ini belum diambil siapa pun. Ambil kasus ini untuk membalas. Setelah Anda mengambilnya, hanya Anda yang dapat membalas dan menyelesaikannya, dan kasus pindah ke Kasus saya.</p>
                    <Button onClick={act.assign} loading={act.running === 'assign'} loadingLabel="Mengambil…" disabled={submitting}>Ambil kasus</Button>
                  </div>
                ) : null}
                {access?.canWork ? (
                  <>
                    <ReplyComposer submitting={act.running === 'message' && act.runningVisibility === 'CUSTOMER'} busy={submitting} problems={act.problems} onSubmit={act.postMessage} />
                    <div className="border-t border-line pt-4">
                      <p className="mb-2 text-body text-ink-2">Bila pertanyaan nasabah sudah terjawab, selesaikan kasus dengan catatan untuk nasabah.</p>
                      <Button variant="secondary" onClick={onOpenResolve} disabled={submitting}>Selesaikan kasus…</Button>
                    </div>
                  </>
                ) : null}
                {access && !access.canAssign && !access.canWork ? <p className="text-body text-ink-2">{READ_ONLY_WORDS[access.why === 'open' ? 'other' : access.why] ?? READ_ONLY_WORDS.other}</p> : null}
              </section>
            </div>
            <InternalNotes notes={internalNotes} canAdd={access?.canWork === true} submitting={act.running === 'message' && act.runningVisibility === 'INTERNAL'} busy={submitting} problems={act.problems} onSubmit={act.postMessage} />
          </div>
        </>
      ) : null}
    </div>
  );
}
