import { Button, EmptyState, ErrorState, LoadingState, StaleNotice } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { DocumentRow } from './DocumentRow.jsx';
import { ResearchRoleLine } from './ResearchParts.jsx';
import { DOCUMENT_STATUS_WORDS } from './staffResearchModel.js';
import { DOCUMENT_STATUSES } from '../../utils/staffResearchContract.js';

export const LIST_HEADING_ID = 'staff-research-heading';
const FILTERS = [null, ...DOCUMENT_STATUSES];

/**
 * Penerbitan riset (FigCraft s72): the documents the server lists, newest first (nothing is sorted here), with the filter the contract has (the status of the DOCUMENT: Draf, Tayang, Ditarik; a version's state is not a filter and is never sent),
 * pages and a manual refresh. A card has no PDF text. Links: a new document, the authors.
 * @param {{ read: object, status: string | null, page: number, pageSize: number, onStatus: (status: string | null) => void, onPage: (page: number) => void }} props
 */
export function ResearchListPage({ read, status, page, pageSize, onStatus, onPage }) {
  const total = read.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id={LIST_HEADING_ID} tabIndex={-1} className="sr-only focus:outline-none">Penerbitan Riset</h1>
          <p className="text-body text-ink-2">Dokumen riset, versinya, dan persetujuan dua orang sebelum terbit.</p>
        </div>
        {read.status === 'ready' ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      <ResearchRoleLine>Peran Anda: Penerbit riset (staf). Hanya peran ini yang membuka Penerbitan Riset; peran Admin saja tidak cukup.</ResearchRoleLine>
      <div className="flex flex-wrap gap-x-4">
        <StaffLink to="/staff/riset/baru">Buat dokumen baru</StaffLink>
        <StaffLink to="/staff/riset/penulis">Kelola penulis</StaffLink>
      </div>
      <div role="group" aria-label="Status dokumen" className="flex flex-wrap gap-2">
        {FILTERS.map((item) => <Button key={item ?? 'all'} variant={item === status ? 'primary' : 'secondary'} aria-pressed={item === status} onClick={() => onStatus(item)}>{item === null ? 'Semua' : DOCUMENT_STATUS_WORDS[item]}</Button>)}
      </div>
      <p className="text-caption text-ink-2">Filter memakai status dokumen. Status versi dan pencarian teks tidak tersedia di server.</p>
      {read.status === 'loading' ? <LoadingState label="Memuat dokumen…" shape="text" rows={4} /> : null}
      {read.status === 'error' ? <ErrorState title="Dokumen tidak dapat dimuat" message={describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
      {read.status === 'ready' && read.stale ? <StaleNotice message="Pembaruan terakhir gagal. Daftar di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
      {read.status === 'ready' && read.data.items.length === 0 ? (
        <EmptyState embedded title={page > 1 ? 'Halaman ini sudah kosong' : 'Tidak ada dokumen'} description={page > 1 ? 'Daftar berubah sejak halaman ini dimuat.' : 'Tidak ada dokumen dengan status ini.'} action={page > 1 ? <Button variant="secondary" onClick={() => onPage(1)}>Ke halaman pertama</Button> : null} />
      ) : null}
      {read.status === 'ready' && read.data.items.length > 0 ? (
        <>
          <ul aria-label="Dokumen riset" className="grid gap-4 xl:grid-cols-2">{read.data.items.map((document) => <DocumentRow key={document.documentId} document={document} />)}</ul>
          <nav aria-label="Halaman daftar dokumen" className="flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-label text-ink-2">Halaman {read.data.page} dari {pages}, {total} dokumen</p>
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" disabled={page <= 1 || read.refreshing} onClick={() => onPage(page - 1)}>Sebelumnya</Button>
              <Button variant="secondary" disabled={page >= pages || read.refreshing} onClick={() => onPage(page + 1)}>Berikutnya</Button>
            </div>
          </nav>
        </>
      ) : null}
    </div>
  );
}
