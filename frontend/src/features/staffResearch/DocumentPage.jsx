import { Button, ErrorState, InlineNotice, LoadingState, StaleNotice, StatusBadge, Timestamp } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { DocumentForm } from './DocumentForm.jsx';
import { GrantsSection } from './GrantsSection.jsx';
import { Fact, RefusalAlert, ResearchRoleLine, TabBar } from './ResearchParts.jsx';
import { VersionStageGuide } from './VersionStageGuide.jsx';
import { VersionCard } from './VersionCard.jsx';
import { VersionForm } from './VersionForm.jsx';
import { ACCESS_WORDS, DOCUMENT_STATUS_TONES, DOCUMENT_TABS, EVENT_WORDS, SUCCESS_WORDS, UNCERTAIN_WORDS, accessWord, docStatusWord, historyOf, stageGuideOf, typeWord, versionStatusWord } from './staffResearchModel.js';
import { openVersionOf, workflowStepsFor } from '../../utils/staffResearchPermissions.js';

export const DOCUMENT_HEADING_ID = 'staff-research-document-heading';
const TABS_ID = 'research-doc';

/** What came of the last write, next to the thing it was about. "Tercatat" only after the server confirmed; "Belum pasti" is never worded as done or as failed, and offers the one safe action: read again. */
function Notice({ notice, onRefresh, refreshing, onDismiss }) {
  if (!notice) return null;
  if (notice.kind === 'success') return <InlineNotice tone="success" onDismiss={onDismiss}>{SUCCESS_WORDS[notice.action]} Halaman dimuat ulang.</InlineNotice>;
  return <InlineNotice tone="uncertain" action={{ label: refreshing ? 'Memuat ulang…' : 'Muat ulang (hanya baca)', onClick: onRefresh, disabled: refreshing }} onDismiss={onDismiss}>{UNCERTAIN_WORDS[notice.action]}</InlineNotice>;
}

/**
 * Dokumen riset (FigCraft s73 and s74), drawn from what it is given: the document and its details (and the form to change them), every version with its workflow, the form of a new or changed version, and the access grants. Nothing is fetched here
 * and nothing is sent: the buttons call the functions it is given. A read that now says 404 shows NOTHING of the older answer.
 * @param {{ read: object, user: object | null, canWrite: boolean, act: object, tools: object, authorsRead: object, grantsRead: object, doc: { draft: object, onDraft: (patch: object) => void, open: boolean, onOpen: () => void, onClose: () => void, onSubmit: () => void, accessChanged: boolean }, version: { form: object | null, onDraft: (patch: object) => void, onOpenCreate: () => void, onOpenEdit: (version: object) => void, onClose: () => void, onSubmit: () => void, upload: object }, onStep: (versionNo: number, action: string) => void, grant: { draft: object, onDraft: (patch: object) => void, onReview: () => void, onRevoke: (grant: object) => void }, showRefusal: boolean, tab: string, onTab: (key: string) => void }} props
 */
export function DocumentPage({ read, user, canWrite, act, tools, authorsRead, grantsRead, doc, version, onStep, grant, showRefusal, tab = 'ringkasan', onTab = () => {} }) {
  const gone = read.error?.status === 404;
  const document = gone ? null : read.data;
  const busy = act.running !== null;
  const open = document ? openVersionOf(document) : null;
  const focus = document ? (open ?? document.versions[document.versions.length - 1] ?? null) : null;
  const guide = focus ? stageGuideOf(focus, user, { steps: workflowStepsFor(focus, user), submitter: focus.events.find((event) => event.eventType === 'SUBMITTED')?.actorUsername ?? null }) : null;
  const history = document ? historyOf(document) : [];
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <StaffLink to="/staff/riset">← Kembali ke daftar dokumen</StaffLink>
          <h1 id={DOCUMENT_HEADING_ID} tabIndex={-1} className="mt-1 break-words text-page font-bold text-ink focus:outline-none">{document ? document.title : 'Dokumen riset'}</h1>
          {document ? <p className="mt-1 text-caption text-ink-2">Penerbitan Riset / Dokumen #{document.documentId} · {docStatusWord(document.status)} · {accessWord(document.accessClass)}</p> : null}
        </div>
        {read.status === 'ready' && !gone ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      {read.status === 'loading' ? <LoadingState label="Memuat dokumen…" shape="text" rows={5} /> : null}
      {read.status === 'error' || gone ? <ErrorState title={gone ? 'Dokumen tidak ditemukan' : 'Dokumen tidak dapat dimuat'} message={gone ? 'Dokumen ini tidak ada.' : describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
      {read.status === 'ready' && !gone ? (
        <>
          {read.stale ? <StaleNotice message="Pembaruan terakhir gagal. Dokumen di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
          <Notice notice={act.notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={act.clearNotice} />
          {tools.notice ? <InlineNotice tone={tools.notice.tone === 'success' ? 'success' : 'error'} onDismiss={tools.clearNotice}>{tools.notice.text}</InlineNotice> : null}
          <RefusalAlert refusal={showRefusal && act.refusal ? act.refusal : null} onRefresh={read.retry} refreshLabel="Muat ulang dokumen" />
          <TabBar tabs={DOCUMENT_TABS} active={tab} onChange={onTab} idBase={TABS_ID} label="Bagian dokumen" />
          <div role="tabpanel" id={`${TABS_ID}-panel-${tab}`} aria-labelledby={`${TABS_ID}-tab-${tab}`} tabIndex={0} className="flex min-w-0 flex-col gap-6 focus:outline-none">
            {tab === 'ringkasan' ? (
              <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-6">
                  <ResearchRoleLine>{canWrite ? 'Peran Anda: Penerbit riset (staf). Izin ini untuk menyiapkan dan menerbitkan riset; peran Admin saja tidak cukup. Izin baca nasabah adalah hal yang berbeda dan diatur per dokumen di tab Akses baca.' : 'Anda tidak lagi memiliki peran Penerbit riset, jadi halaman ini hanya dapat dibaca.'}</ResearchRoleLine>
                  <section aria-labelledby="research-stage" className="flex min-w-0 flex-col gap-3 rounded-card bg-panel p-5 shadow-card sm:p-6">
                    <h2 id="research-stage" className="text-section font-bold text-ink">Tahap versi ini</h2>
                    {focus ? (
                      <>
                        <p className="text-caption text-ink-2">Versi {focus.versionNo} ({versionStatusWord(focus.status)}){open === null ? ', versi terbaru' : ', versi dalam persiapan'}.</p>
                        {guide ? <VersionStageGuide guide={guide} /> : <p className="text-body text-ink-2">Versi ini {versionStatusWord(focus.status).toLowerCase()}. Tidak ada tahap berikutnya.</p>}
                        <div><Button variant="secondary" onClick={() => onTab('versi')}>Buka versi {focus.versionNo} di tab Versi</Button></div>
                      </>
                    ) : <p className="text-body text-ink-2">Dokumen ini belum punya versi. Buat versi pertama dari PDF yang Anda unggah, di tab Versi.</p>}
                  </section>
                </div>
                <section aria-label="Ringkasan dokumen" className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6">
                  <h2 className="text-section font-bold text-ink">Detail dokumen</h2>
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge tone={DOCUMENT_STATUS_TONES[document.status] ?? 'netral'}>{docStatusWord(document.status)}</StatusBadge>
                    <span className="text-caption text-ink-2">Dokumen #{document.documentId}</span>
                  </div>
                  <dl className="grid gap-3 sm:grid-cols-2">
                    <Fact label="Jenis">{typeWord(document.documentType)}</Fact>
                    <Fact label="Siapa yang boleh membaca">{accessWord(document.accessClass)}</Fact>
                    <Fact label="Penerbit">{document.publisher}</Fact>
                    <Fact label="Referensi lisensi">{document.licenseReference}</Fact>
                    <Fact label="Kode saham">{document.symbols.length === 0 ? 'Tidak ada' : document.symbols.join(', ')}</Fact>
                    <Fact label="Dibuat"><Timestamp value={document.createdAt} /></Fact>
                    {document.canonicalUrl ? <Fact label="Alamat sumber (teks, bukan tautan)">{document.canonicalUrl}</Fact> : null}
                  </dl>
                  {canWrite ? (doc.open ? (
                    <div className="flex min-w-0 flex-col gap-3 border-t border-line pt-4">
                      <h3 className="text-label font-bold text-ink">Ubah detail dokumen</h3>
                      <DocumentForm draft={doc.draft} onDraft={doc.onDraft} problems={act.problems} disabled={busy} submitting={act.running === 'document'} submitLabel="Simpan perubahan" onSubmit={doc.onSubmit} accessChanged={doc.accessChanged} />
                      <div><Button variant="secondary" onClick={doc.onClose} disabled={busy}>Tutup formulir</Button></div>
                    </div>
                  ) : <div><Button variant="secondary" onClick={doc.onOpen} disabled={busy}>Ubah detail dokumen</Button></div>) : null}
                </section>
              </div>
            ) : null}
            {tab === 'versi' ? (
              <section aria-labelledby="research-versions" className="flex min-w-0 flex-col gap-3">
                <h2 id="research-versions" className="text-section font-bold text-ink">Versi ({document.versions.length})</h2>
                <p className="text-caption text-ink-2">Terbaru lebih dulu. Satu dokumen hanya boleh punya satu versi dalam persiapan.</p>
                <p className="text-caption text-ink-2">Status dokumen ({docStatusWord(document.status)}) menunjukkan apakah ada versi yang tayang. Status versi menunjukkan tahap kerja tiap versi.</p>
                {document.versions.length === 0 ? <p className="text-body text-ink-2">Dokumen ini belum punya versi. Buat versi pertama dari PDF yang Anda unggah.</p> : null}
                <ul className="flex flex-col gap-3">
                  {[...document.versions].reverse().map((item) => (
                    <VersionCard key={item.versionNo} version={item} user={user} onStep={(action) => onStep(item.versionNo, action)} onEdit={() => version.onOpenEdit(item)} onDownload={() => tools.download({ documentId: document.documentId, versionNo: item.versionNo, sha256: item.sha256 })} onCheckFile={() => tools.checkFile(item.file.fileId)} downloading={tools.busy === `${document.documentId}:${item.versionNo}`} checking={tools.checking === item.file?.fileId} checked={item.file ? (tools.files[item.file.fileId] ?? null) : null} disabled={!canWrite || busy} />
                  ))}
                </ul>
                {tools.fileError && document.versions.some((item) => item.file?.fileId === tools.fileError.fileId) ? <InlineNotice tone="error">{tools.fileError.text}</InlineNotice> : null}
                {canWrite && version.form === null ? (
                  open ? <p className="text-body text-ink-2">Versi {open.versionNo} masih disiapkan ({open.status}). Selesaikan itu dulu: satu dokumen hanya punya satu versi dalam persiapan.</p> : <div><Button variant="secondary" onClick={version.onOpenCreate} disabled={busy}>Buat versi baru…</Button></div>
                ) : null}
                {canWrite && version.form !== null ? (
                  <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
                    <VersionForm mode={version.form.mode} draft={version.form.draft} onDraft={version.onDraft} problems={act.problems} authorsRead={authorsRead} upload={version.upload} disabled={busy} submitting={act.running === 'version'} onSubmit={version.onSubmit} onCancel={version.onClose} />
                    <section aria-labelledby="research-version-notes" className="flex min-w-0 flex-col gap-2 rounded-card bg-panel p-5 shadow-card sm:p-6">
                      <h3 id="research-version-notes" className="text-section font-bold text-ink">Yang perlu diketahui</h3>
                      <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink-2">
                        <li>Versi baru berstatus Draf dan belum terlihat nasabah.</li>
                        <li>Versi dapat disimpan sebelum pemindaian selesai, tetapi hanya dapat diajukan setelah berkas lolos pemindaian.</li>
                        <li>Ide trading tidak diubah di aplikasi ini; yang sudah tersimpan tampil di versi (hanya baca).</li>
                        <li>Mengunggah ulang setelah hasil yang tidak pasti adalah unggahan baru dan dapat meninggalkan berkas ganda.</li>
                      </ul>
                    </section>
                  </div>
                ) : null}
              </section>
            ) : null}
            {tab === 'akses' ? (
              <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-6">
                  <section aria-labelledby="research-who" className="flex min-w-0 flex-col gap-2 rounded-card bg-panel p-5 shadow-card sm:p-6">
                    <h2 id="research-who" className="text-section font-bold text-ink">Siapa yang boleh membaca</h2>
                    <p className="text-label font-bold text-ink">{accessWord(document.accessClass)}</p>
                    <p className="text-body text-ink-2">{ACCESS_WORDS[document.accessClass]?.about ?? 'Pengaturan ini tidak dikenal aplikasi.'} Berlaku untuk semua versi dokumen.</p>
                  </section>
                  <GrantsSection accessClass={document.accessClass} read={grantsRead} draft={grant.draft} onDraft={grant.onDraft} problems={act.problems} canWrite={canWrite} disabled={busy} onReview={grant.onReview} onRevoke={grant.onRevoke} />
                </div>
                <section aria-labelledby="research-two-permissions" className="flex min-w-0 flex-col gap-2 rounded-card bg-panel p-5 shadow-card sm:p-6">
                  <h2 id="research-two-permissions" className="text-section font-bold text-ink">Dua izin yang berbeda</h2>
                  <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink-2">
                    <li>Peran Penerbit riset: izin staf untuk menyiapkan dan menerbitkan riset.</li>
                    <li>Izin baca dokumen: izin seorang nasabah untuk membaca satu dokumen ini. Memberi izin baca tidak memberi peran staf apa pun.</li>
                  </ul>
                </section>
              </div>
            ) : null}
            {tab === 'riwayat' ? (
              <section aria-labelledby="research-history" className="flex min-w-0 flex-col gap-3 rounded-card bg-panel p-5 shadow-card sm:p-6">
                <h2 id="research-history" className="text-section font-bold text-ink">Riwayat dokumen</h2>
                <p className="text-caption text-ink-2">Peristiwa alur kerja dari server, terbaru lebih dulu. Log Audit lengkap belum tersedia.</p>
                {history.length === 0 ? <p className="text-body text-ink-2">Belum ada peristiwa alur kerja.</p> : (
                  <ol className="flex flex-col gap-2">
                    {history.map((event) => (
                      <li key={`${event.versionNo}-${event.eventType}-${event.order}`} className="min-w-0 break-words rounded-md border border-line p-3 text-label text-ink">
                        <span className="font-bold">Versi {event.versionNo} · {EVENT_WORDS[event.eventType] ?? event.eventType}</span>
                        <span className="block text-caption text-ink-2">oleh {event.actorUsername} (ID {event.actorUserId}) · <Timestamp value={event.occurredAt} />{event.reason ? `: ${event.reason}` : ''}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
