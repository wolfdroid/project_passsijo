import { useState } from 'react';
import { Button, EmptyState, ErrorState, LoadingState, StaleNotice, TextInput } from '../../components/index.js';
import { formatCount } from '../staff/overviewModel.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { CaseRow } from './CaseRow.jsx';
import { TABS, TAB_WORDS } from './staffSupportModel.js';

export const QUEUE_HEADING_ID = 'staff-support-heading';

/** The count of one read, only when it is a fresh, ready answer: while it loads, after a failure, or when the last refresh failed (stale) there is NO number (never a zero, never an older number). */
const countOf = (read) => (read.status === 'ready' && read.data !== null && !read.stale ? formatCount(read.data.total) : null);

function Metric({ label, read }) {
  const count = countOf(read);
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-md bg-bg p-4">
      <dt className="break-words text-label font-bold text-ink-2">{label}</dt>
      <dd className="m-0">
        {count !== null ? <span className="text-section font-bold text-ink">{count}</span> : null}
        {count === null && read.status === 'loading' ? (<><span aria-hidden="true" className="mo-bone block h-7 w-12" /><span className="sr-only">Memuat…</span></>) : null}
        {count === null && read.status !== 'loading' ? <span className="text-label text-warning">{read.status === 'error' ? 'Gagal dimuat' : 'Belum pasti'}</span> : null}
      </dd>
    </div>
  );
}

/**
 * Dukungan (FigCraft "Dukungan · Antrean" and "Kasus saya"): two counts, two tabs (Kasus saya, Antrean) and the cases of the active tab in the server's order (most urgent first: nothing is sorted here), with pages and one manual refresh. A card has no
 * message text. Every number is the `total` of a fresh answer. An ADMIN can read any case but the lists never hold other agents' cases, so an ADMIN gets a small way to open a case by its number (`onOpenById`); it only goes to the page of that case,
 * where the server decides.
 * @param {{ reads: { queue: object, mine: object }, tab: 'queue' | 'mine', pages: { queue: number, mine: number }, pageSize: number, onTab: (tab: string) => void, onPage: (page: number) => void, onOpenById?: (caseId: number) => void }} props
 */
export function SupportQueuePage({ reads, tab, pages, pageSize, onTab, onPage, onOpenById }) {
  const [idText, setIdText] = useState('');
  const read = reads[tab];
  const page = pages[tab];
  const total = read.data?.total ?? 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const idValid = /^[1-9]\d{0,15}$/.test(idText.trim());
  const refreshAll = () => { for (const item of Object.values(reads)) item.retry?.(); };
  const anyReady = Object.values(reads).some((item) => item.status === 'ready');
  const refreshing = Object.values(reads).some((item) => item.refreshing);
  const labelOf = (item) => (countOf(reads[item]) === null ? TAB_WORDS[item].label : `${TAB_WORDS[item].label} (${countOf(reads[item])})`);
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          {/* The visible title of the page is the one in the Staff header ("Dukungan Nasabah"); the h1 keeps the same words for assistive technology and for the focus after a navigation, so the title is not drawn twice. */}
          <h1 id={QUEUE_HEADING_ID} tabIndex={-1} className="sr-only focus:outline-none">Dukungan Nasabah</h1>
          <p className="text-body text-ink-2">Kasus Anda dan antrean yang belum diambil. Admin tidak otomatis melihat semua kasus.</p>
        </div>
        {anyReady ? <Button variant="secondary" onClick={refreshAll} loading={refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      <dl aria-label="Jumlah kasus" className="m-0 grid gap-4 sm:grid-cols-2">
        {TABS.map((item) => <Metric key={item} label={TAB_WORDS[item].metric} read={reads[item]} />)}
      </dl>
      {onOpenById ? (
        <form className="flex max-w-md flex-col gap-2" onSubmit={(event) => { event.preventDefault(); if (idValid) onOpenById(Number(idText.trim())); }}>
          <label htmlFor="staff-support-open-id" className="text-label font-bold text-ink">Buka kasus menurut ID (Admin)</label>
          <div className="flex flex-wrap gap-2">
            <TextInput id="staff-support-open-id" inputMode="numeric" autoComplete="off" value={idText} onChange={(event) => setIdText(event.target.value)} />
            <Button type="submit" variant="secondary" disabled={!idValid}>Buka</Button>
          </div>
          <p className="text-caption text-ink-2">Admin dapat membaca kasus siapa pun, tetapi hanya petugas yang ditugaskan yang dapat membalas atau menyelesaikannya.</p>
        </form>
      ) : null}
      <div role="tablist" aria-label="Daftar kasus" className="flex flex-wrap gap-2">
        {TABS.map((item) => (
          <Button key={item} role="tab" id={`staff-support-tab-${item}`} aria-selected={item === tab} aria-controls="staff-support-panel" tabIndex={item === tab ? 0 : -1} variant={item === tab ? 'primary' : 'secondary'} onClick={() => onTab(item)}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return;
              event.preventDefault();
              const next = TABS[(TABS.indexOf(item) + (event.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length];
              onTab(next);
              document.getElementById(`staff-support-tab-${next}`)?.focus();
            }}>{labelOf(item)}</Button>
        ))}
      </div>
      <div role="tabpanel" id="staff-support-panel" aria-labelledby={`staff-support-tab-${tab}`} className="flex min-w-0 flex-col gap-4">
        <p className="text-label text-ink-2">{TAB_WORDS[tab].about}</p>
        {read.status === 'loading' ? <LoadingState label="Memuat kasus…" shape="text" rows={4} /> : null}
        {read.status === 'error' ? <ErrorState title="Kasus tidak dapat dimuat" message={describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
        {read.status === 'ready' && read.stale ? <StaleNotice message="Pembaruan terakhir gagal. Daftar di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
        {read.status === 'ready' && read.data.items.length === 0 ? (
          <EmptyState embedded title={page > 1 ? 'Halaman ini sudah kosong' : 'Tidak ada kasus'} description={page > 1 ? 'Daftar berubah sejak halaman ini dimuat.' : 'Tidak ada kasus pada cakupan ini sekarang.'} action={page > 1 ? <Button variant="secondary" onClick={() => onPage(1)}>Ke halaman pertama</Button> : null} />
        ) : null}
        {read.status === 'ready' && read.data.items.length > 0 ? (
          <>
            <ul aria-label={TAB_WORDS[tab].label} className="grid gap-4 xl:grid-cols-2">{read.data.items.map((supportCase) => <CaseRow key={supportCase.caseId} supportCase={supportCase} />)}</ul>
            <nav aria-label="Halaman daftar kasus" className="flex flex-wrap items-center justify-between gap-3">
              <p role="status" className="text-label text-ink-2">Halaman {read.data.page} dari {pageCount}, {total} kasus</p>
              <div className="flex flex-wrap gap-3">
                <Button variant="secondary" disabled={page <= 1 || read.refreshing} onClick={() => onPage(page - 1)}>Sebelumnya</Button>
                <Button variant="secondary" disabled={page >= pageCount || read.refreshing} onClick={() => onPage(page + 1)}>Berikutnya</Button>
              </div>
            </nav>
          </>
        ) : null}
      </div>
    </div>
  );
}
