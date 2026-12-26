import { Button, ErrorState, InlineNotice, LoadingState, MaskedValue, StaleNotice, StatusBadge, Timestamp } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { AttachmentList } from './AttachmentList.jsx';
import { DecisionPanel } from './DecisionPanel.jsx';
import { Fact, RefusalAlert } from './ModerationParts.jsx';
import { PostText } from './PostText.jsx';
import { RevisionEvidence } from './RevisionEvidence.jsx';
import { ACTION_WORDS, scopeWord, statusTone, statusWord, UNCERTAIN_WORDS } from './staffModerationModel.js';

export const REVISION_HEADING_ID = 'staff-moderation-revision-heading';

/** What came of the last write, next to the thing it was about. "Berhasil" only after the server confirmed; "Belum pasti" is never worded as done or as failed, and offers the one safe action: read again. */
function Notice({ notice, onRefresh, refreshing, onDismiss }) {
  if (!notice) return null;
  if (notice.kind === 'success') return <InlineNotice tone="success" onDismiss={onDismiss}>Keputusan "{ACTION_WORDS[notice.detail.action].short}" tercatat (dikonfirmasi server). Revisi dimuat ulang.</InlineNotice>;
  return <InlineNotice tone="uncertain" action={{ label: refreshing ? 'Memuat ulang…' : 'Muat ulang revisi (hanya baca)', onClick: onRefresh, disabled: refreshing }} onDismiss={onDismiss}>{UNCERTAIN_WORDS.decide}</InlineNotice>;
}

/**
 * Tinjau revisi (FigCraft s66), drawn from what it is given: the exact revision (not "the latest"), who wrote it, the text as plain text, the reports, flags and earlier decisions, the author's restrictions, the attachments, and the decision
 * form. A revision that is not the newest says so and links to the newest. Nothing is fetched here and nothing is sent: the buttons call the functions it is given.
 *
 * @param {{ read: object, act: object, download: object, draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, canDecide: boolean, onReview: () => void, showRefusal?: boolean }} props `showRefusal` false while the confirmation shows the refusal itself
 */
export function RevisionPage({ read, act, download, draft, onDraft, problems, canDecide, onReview, showRefusal = true }) {
  // a read that now says 404 shows NOTHING of the older answer: the text, the reports and the reporters are not shown on once the server says the revision is not there
  const gone = read.error?.status === 404;
  const revision = gone ? null : read.data;
  const newest = revision ? revision.revisions.reduce((best, item) => (item.revisionNo > best.revisionNo ? item : best), revision.revisions[0]) : null;
  const activeScopes = revision ? [...new Set(revision.authorRestrictions.filter((item) => item.active).map((item) => item.scope))] : [];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <StaffLink to="/staff/moderasi">← Kembali ke antrean moderasi</StaffLink>
          <h1 id={REVISION_HEADING_ID} tabIndex={-1} className="mt-1 break-words text-page font-bold text-ink focus:outline-none">{revision ? `Tinjau revisi ${revision.revisionNo} dari postingan #${revision.postId}` : 'Tinjau revisi'}</h1>
        </div>
        {read.status === 'ready' && !gone ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      {read.status === 'loading' ? <LoadingState label="Memuat revisi…" shape="text" rows={5} /> : null}
      {read.status === 'error' || gone ? (
        <ErrorState
          title={read.error?.status === 404 ? 'Revisi tidak ditemukan' : 'Revisi tidak dapat dimuat'}
          message={read.error?.status === 404 ? 'Revisi ini tidak ada.' : describeStaffReadError(read.error)}
          requestId={read.error?.requestId ?? null}
          onRetry={read.retry}
          retrying={read.retrying}
        />
      ) : null}
      {read.status === 'ready' && !gone ? (
        <>
          {read.stale ? <StaleNotice message="Pembaruan terakhir gagal. Revisi di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
          <Notice notice={act.notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={act.clearNotice} />
          <RefusalAlert refusal={showRefusal && act.refusal?.kind === 'decide' ? act.refusal : null} onRefresh={read.retry} refreshLabel="Muat ulang revisi" />
          {!revision.isCurrentRevision ? (
            <p role="status" className="min-w-0 break-words rounded-md border-2 border-dashed border-warning bg-warning-soft px-4 py-3 text-label text-warning">
              Ini bukan revisi terbaru: Anda melihat revisi {revision.revisionNo}, sedangkan revisi terbaru adalah nomor {newest.revisionNo}. Keputusan di halaman ini hanya berlaku untuk revisi {revision.revisionNo}.{' '}
              <StaffLink to={`/staff/moderasi/revisi/${newest.postRevisionId}`}>Buka revisi terbaru ({newest.revisionNo})</StaffLink>
            </p>
          ) : null}
          <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <div className="flex min-w-0 flex-col gap-6">
          <section aria-label="Ringkasan revisi" className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6">
            <div className="flex flex-wrap items-center gap-2">
              <StatusBadge tone={statusTone(revision.post.status)}>{statusWord(revision.post.status)}</StatusBadge>
              <span className="text-caption text-ink-2">{revision.post.parentPostId === null ? 'Postingan' : `Balasan pada postingan #${revision.post.parentPostId}`} · {revision.isCurrentRevision ? 'Revisi terbaru' : 'Revisi lama'}</span>
            </div>
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Fact label="Penulis">{revision.author.displayName} (@{revision.author.handle})</Fact>
              <Fact label="Akun penulis"><MaskedValue value={revision.author.username} kind="username" label="nama akun penulis" /> · ID {revision.author.userId}</Fact>
              <Fact label="Revisi">{revision.revisionNo} dari {revision.post.currentRevisionNo} · ID revisi {revision.postRevisionId}</Fact>
              <Fact label="Ditulis"><Timestamp value={revision.createdAt} /></Fact>
              <Fact label="Pembatasan aktif pada penulis">{activeScopes.length === 0 ? 'Tidak ada' : activeScopes.map(scopeWord).join(', ')}</Fact>
            </dl>
            <div className="flex flex-wrap gap-x-4">
              <StaffLink to={`/staff/moderasi/pengguna/${revision.author.userId}`}>Lihat dan kelola pembatasan penulis</StaffLink>
            </div>
            {revision.revisions.length > 1 ? (
              <nav aria-label="Revisi lain dari postingan ini" className="flex flex-wrap items-center gap-x-4">
                <span className="text-caption text-ink-2">Revisi:</span>
                {revision.revisions.map((item) => (item.postRevisionId === revision.postRevisionId ? <span key={item.postRevisionId} className="text-label font-bold text-ink" aria-current="page">{item.revisionNo} (ini)</span> : <StaffLink key={item.postRevisionId} to={`/staff/moderasi/revisi/${item.postRevisionId}`}>{`Revisi ${item.revisionNo}`}</StaffLink>))}
              </nav>
            ) : null}
          </section>
          <section aria-labelledby="mod-content" className="flex min-w-0 flex-col gap-3 rounded-card bg-panel p-5 shadow-card sm:p-6">
            <h2 id="mod-content" className="text-section font-bold text-ink">Isi revisi</h2>
            <PostText label="Judul" value={revision.content.title} />
            <PostText label="Isi" value={revision.content.body} />
            <PostText label="Tesis" value={revision.content.thesis} />
            <PostText label="Pernyataan risiko" value={revision.content.riskStatement} />
            <PostText label="Bukti" value={revision.content.evidenceText} />
            <PostText label="Horizon investasi" value={revision.content.investmentHorizon} />
            <PostText label="Pengungkapan benturan kepentingan" value={revision.content.conflictDisclosure} />
          </section>
          <RevisionEvidence revision={revision} />
          <AttachmentList attachments={revision.attachments} download={download} />
          </div>
          <div className="min-w-0">
          {canDecide ? <DecisionPanel revision={revision} draft={draft} onDraft={onDraft} problems={problems} disabled={act.running !== null} onReview={onReview} /> : <p className="text-body text-ink-2">Anda tidak lagi memiliki peran Moderator, jadi tidak ada keputusan yang dapat dibuat.</p>}
          </div>
          </div>
        </>
      ) : null}
    </div>
  );
}
