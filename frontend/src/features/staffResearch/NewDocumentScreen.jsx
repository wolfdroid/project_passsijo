import { useState } from 'react';
import { InlineNotice } from '../../components/index.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { DocumentForm } from './DocumentForm.jsx';
import { RefusalAlert } from './ResearchParts.jsx';
import { EMPTY_DOCUMENT_DRAFT, UNCERTAIN_WORDS } from './staffResearchModel.js';
import { useResearchActions } from './useStaffResearchWrites.js';
import { canUseStaffResearch } from '../../utils/staffResearchPermissions.js';

export const NEW_HEADING_ID = 'staff-research-new-heading';

/**
 * Dokumen riset baru: the form, one POST per press, never repeated by the app. The draft lives here in memory only and goes with the session. After a CONFIRMED creation the person goes to the page of the new document (`onCreated`, from the route);
 * after a refusal the form and its draft stay; after an outcome that can not be established the draft stays and the only way on is to LOOK at the list (a document with the same title there is a hint, not a proof).
 * @param {{ user: object | null, onCreated: (documentId: number) => void }} props
 */
export function NewDocumentScreen({ user, onCreated }) {
  const [draft, setDraft] = useState(EMPTY_DOCUMENT_DRAFT);
  const act = useResearchActions();
  const allowed = canUseStaffResearch(user);
  const submit = async () => {
    const { outcome, data } = await act.createDocument(draft);
    if (outcome === 'success') onCreated(data.documentId);
  };
  return (
    <div className="flex flex-col gap-6">
      <div className="min-w-0">
        <StaffLink to="/staff/riset">← Kembali ke daftar dokumen</StaffLink>
        <h1 id={NEW_HEADING_ID} tabIndex={-1} className="mt-1 break-words text-page font-bold text-ink focus:outline-none">Dokumen riset baru</h1>
        <p className="mt-1 text-body text-ink-2">Isi keterangan dokumen. PDF dan penulis ditambahkan nanti pada versi.</p>
      </div>
      {act.notice?.kind === 'uncertain' ? <InlineNotice tone="uncertain" onDismiss={act.clearNotice}>{UNCERTAIN_WORDS.document} <StaffLink to="/staff/riset">Buka daftar dokumen</StaffLink></InlineNotice> : null}
      <RefusalAlert refusal={act.refusal?.kind === 'document' ? act.refusal : null} />
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)]">
        <section aria-labelledby="research-new-details" className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6">
          <h2 id="research-new-details" className="text-section font-bold text-ink">Detail dokumen</h2>
          {allowed ? <DocumentForm draft={draft} onDraft={(patch) => { act.clearRefusal(); setDraft((now) => ({ ...now, ...patch })); }} problems={act.problems} disabled={act.running !== null} submitting={act.running === 'document'} submitLabel="Buat dokumen" onSubmit={submit} extraAction={<StaffLink to="/staff/riset" className="focus-ring inline-flex min-h-11 items-center rounded-sm px-2 text-label font-bold text-ink underline">Batal</StaffLink>} /> : <p className="text-body text-ink-2">Anda tidak lagi memiliki peran Penerbit riset, jadi dokumen tidak dapat dibuat.</p>}
        </section>
        <section aria-labelledby="research-new-after" className="flex min-w-0 flex-col gap-2 rounded-card bg-panel p-5 shadow-card sm:p-6">
          <h2 id="research-new-after" className="text-section font-bold text-ink">Setelah disimpan</h2>
          <ul className="flex list-disc flex-col gap-1 pl-5 text-body text-ink-2">
            <li>Dokumen berstatus Draf dan belum punya versi. Nasabah belum melihat apa pun.</li>
            <li>Langkah berikutnya: buat versi pertama dengan PDF dan penulis.</li>
            <li>Siapa yang boleh membaca dapat diubah lagi, tetapi berlaku untuk semua versi sekaligus.</li>
          </ul>
        </section>
      </div>
    </div>
  );
}
