import { Button, EmptyState, ErrorState, LoadingState, StaleNotice } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { OutboxEventCard } from './OutboxEventCard.jsx';
import { ReplayNotice } from './WriteNotice.jsx';

export const OUTBOX_HEADING_ID = 'staff-dead-outbox-heading';

/**
 * The dead outbox queue (FigCraft s75): the events the worker gave up on, newest first, one page at a time, with a manual refresh. It shows the contract's fields only and never a payload. A card has a replay button only when the user may replay.
 * @param {{ read: object, page: number, pageSize: number, canReplay: boolean, writing: boolean, notice: object | null, onPage: (page: number) => void, onReplay: (event: object) => void, onDismissNotice: () => void }} props
 */
export function DeadOutboxSection({ read, page, pageSize, canReplay, writing, notice, onPage, onReplay, onDismissNotice }) {
  const total = read.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <section aria-labelledby={OUTBOX_HEADING_ID} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id={OUTBOX_HEADING_ID} tabIndex={-1} className="text-section font-bold text-ink focus:outline-none">Tugas sistem yang gagal</h2>
          <p className="mt-1 text-body text-ink-2">Pekerjaan yang ditinggalkan pekerja setelah percobaan berulang. Isi pekerjaan tidak ditampilkan.</p>
        </div>
        {read.status === 'ready' ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang daftar</Button> : null}
      </div>
      <ReplayNotice notice={notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={onDismissNotice} />
      {read.status === 'loading' ? <LoadingState label="Memuat antrean gagal…" shape="text" rows={3} /> : null}
      {read.status === 'error' ? <ErrorState title="Antrean gagal tidak dapat dimuat" message={describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
      {read.status === 'ready' && read.stale ? <StaleNotice message="Pembaruan terakhir gagal. Daftar di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
      {read.status === 'ready' && read.data.items.length === 0 ? (
        <EmptyState embedded title={page > 1 ? 'Halaman ini sudah kosong' : 'Tidak ada pekerjaan yang gagal permanen'} description={page > 1 ? 'Daftar berubah sejak halaman ini dimuat.' : 'Antrean tidak memuat pekerjaan yang ditinggalkan pekerja.'} action={page > 1 ? <Button variant="secondary" onClick={() => onPage(1)}>Ke halaman pertama</Button> : null} />
      ) : null}
      {read.status === 'ready' && read.data.items.length > 0 ? (
        <>
          <ul aria-label="Tugas yang gagal permanen" className="grid gap-4 xl:grid-cols-2">
            {read.data.items.map((event) => (
              <OutboxEventCard key={event.outboxEventId} event={event} canReplay={canReplay} disabled={writing} onReplay={onReplay} />
            ))}
          </ul>
          <nav aria-label="Halaman antrean gagal" className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-label text-ink-2">Halaman {read.data.page} dari {pages}, {total} pekerjaan</p>
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" disabled={page <= 1 || read.refreshing} onClick={() => onPage(page - 1)}>Sebelumnya</Button>
              <Button variant="secondary" disabled={page >= pages || read.refreshing} onClick={() => onPage(page + 1)}>Berikutnya</Button>
            </div>
          </nav>
        </>
      ) : null}
    </section>
  );
}
