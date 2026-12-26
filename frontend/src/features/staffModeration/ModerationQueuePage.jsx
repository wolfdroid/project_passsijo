import { useState } from 'react';
import { Button, EmptyState, ErrorState, LoadingState, StaleNotice, TextInput } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { parseUserIdInput } from '../../utils/staffModerationContract.js';
import { formatCount } from '../staff/overviewModel.js';
import { QueueRow } from './QueueRow.jsx';

export const QUEUE_HEADING_ID = 'staff-moderation-heading';

/**
 * Moderasi (FigCraft s65): the revisions the server says wait for a decision, in the server's order (held posts first, then the longest waiting: nothing is sorted or scored here), with pages and a manual refresh. A card has no post text.
 * Below the list is the way to open the restrictions of ONE user by an EXACT id. It is not a search: nothing is looked up or guessed, the id goes to the page of that user and the server decides whether the user exists.
 * @param {{ read: object, page: number, pageSize: number, onPage: (page: number) => void, onOpenUser: (userId: number) => void }} props
 */
export function ModerationQueuePage({ read, page, pageSize, onPage, onOpenUser }) {
  const [idText, setIdText] = useState('');
  const total = read.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const userId = parseUserIdInput(idText);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {/* The visible title is the one of the Staff header ("Moderasi Komunitas"); the h1 keeps the same words for assistive technology and for the focus after a navigation, so the title is not drawn twice. */}
          <h1 id={QUEUE_HEADING_ID} tabIndex={-1} className="sr-only focus:outline-none">Moderasi Komunitas</h1>
          <p className="text-body text-ink-2">Postingan dan balasan yang menunggu keputusan Anda. Yang ditahan tampil lebih dulu, lalu yang paling lama menunggu.</p>
        </div>
        {read.status === 'ready' ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      <dl aria-label="Jumlah antrean" className="m-0">
        <div className="flex min-w-0 flex-col gap-1 rounded-md bg-bg p-4 sm:max-w-xs">
          <dt className="text-label font-bold text-ink-2">Revisi menunggu keputusan</dt>
          <dd className="m-0">
            {read.status === 'ready' && !read.stale ? <span className="text-section font-bold text-ink">{formatCount(total)}</span> : null}
            {read.status === 'loading' ? (<><span aria-hidden="true" className="mo-bone block h-7 w-12" /><span className="sr-only">Memuat…</span></>) : null}
            {read.status === 'error' || (read.status === 'ready' && read.stale) ? <span className="text-label text-warning">{read.status === 'error' ? 'Gagal dimuat' : 'Belum pasti'}</span> : null}
          </dd>
        </div>
      </dl>
      {read.status === 'loading' ? <LoadingState label="Memuat antrean…" shape="text" rows={4} /> : null}
      {read.status === 'error' ? <ErrorState title="Antrean tidak dapat dimuat" message={describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
      {read.status === 'ready' && read.stale ? <StaleNotice message="Pembaruan terakhir gagal. Antrean di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
      {read.status === 'ready' && read.data.items.length === 0 ? (
        <EmptyState embedded title={page > 1 ? 'Halaman ini sudah kosong' : 'Antrean kosong'} description={page > 1 ? 'Antrean berubah sejak halaman ini dimuat.' : 'Tidak ada postingan yang menunggu keputusan sekarang.'} action={page > 1 ? <Button variant="secondary" onClick={() => onPage(1)}>Ke halaman pertama</Button> : null} />
      ) : null}
      {read.status === 'ready' && read.data.items.length > 0 ? (
        <>
          <ul aria-label="Revisi menunggu keputusan" className="grid gap-4 xl:grid-cols-2">{read.data.items.map((item) => <QueueRow key={item.postRevisionId} item={item} />)}</ul>
          <nav aria-label="Halaman antrean moderasi" className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-label text-ink-2">Halaman {read.data.page} dari {pages}, {total} revisi</p>
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" disabled={page <= 1 || read.refreshing} onClick={() => onPage(page - 1)}>Sebelumnya</Button>
              <Button variant="secondary" disabled={page >= pages || read.refreshing} onClick={() => onPage(page + 1)}>Berikutnya</Button>
            </div>
          </nav>
        </>
      ) : null}
      <form className="flex max-w-md flex-col gap-2 rounded-card bg-panel p-5 shadow-card" onSubmit={(event) => { event.preventDefault(); if (userId !== null) onOpenUser(userId); }}>
        <label htmlFor="staff-moderation-user-id" className="text-label font-bold text-ink">Pembatasan pengguna (ID persis)</label>
        <div className="flex flex-wrap gap-2">
          <TextInput id="staff-moderation-user-id" inputMode="numeric" autoComplete="off" value={idText} onChange={(event) => setIdText(event.target.value)} aria-describedby="staff-moderation-user-id-hint" />
          <Button type="submit" variant="secondary" disabled={userId === null}>Buka</Button>
        </div>
        <p id="staff-moderation-user-id-hint" className="text-caption text-ink-2">Ini bukan pencarian pengguna. Isi ID persis (bilangan bulat), misalnya dari halaman tinjau revisi. Server yang menentukan apakah ID itu ada dan dapat dibatasi.</p>
      </form>
    </div>
  );
}
