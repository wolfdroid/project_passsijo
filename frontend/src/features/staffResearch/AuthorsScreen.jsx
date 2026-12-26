import { useState } from 'react';
import { Button, ErrorState, FormField, InlineNotice, LoadingState } from '../../components/index.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { describeStaffReadError } from '../staff/staffModel.js';
import { FIELD, RefusalAlert } from './ResearchParts.jsx';
import { AUTHOR_TYPE_WORDS, EMPTY_AUTHOR_DRAFT, SUCCESS_WORDS, UNCERTAIN_WORDS } from './staffResearchModel.js';
import { useResearchAuthors } from './useStaffResearchReads.js';
import { useResearchActions } from './useStaffResearchWrites.js';
import { AUTHOR_TYPES } from '../../utils/staffResearchContract.js';
import { canUseStaffResearch } from '../../utils/staffResearchPermissions.js';

export const AUTHORS_HEADING_ID = 'staff-research-authors-heading';

/**
 * Penulis riset: the authors the server lists (there is no author search: the list is the whole list) and the form to add one. An author is chosen BY ID for a version; a free-text name is never used in its place. One POST per press, never repeated by
 * the app; the form and its draft stay after a refusal or an outcome that can not be established.
 * @param {{ user: object | null }} props
 */
export function AuthorsScreen({ user }) {
  const allowed = canUseStaffResearch(user);
  const read = useResearchAuthors({ enabled: allowed });
  const act = useResearchActions({ onApplied: () => read.retry() });
  const [draft, setDraft] = useState(EMPTY_AUTHOR_DRAFT);
  const submit = async () => {
    const { outcome } = await act.createAuthor(draft);
    if (outcome === 'success') setDraft(EMPTY_AUTHOR_DRAFT);
  };
  const patch = (change) => { act.clearRefusal(); setDraft((now) => ({ ...now, ...change })); };
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <StaffLink to="/staff/riset">← Kembali ke daftar dokumen</StaffLink>
          <h1 id={AUTHORS_HEADING_ID} tabIndex={-1} className="mt-1 break-words text-page font-bold text-ink focus:outline-none">Penulis riset</h1>
        </div>
        {read.status === 'ready' ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      {act.notice?.kind === 'success' ? <InlineNotice tone="success" onDismiss={act.clearNotice}>{SUCCESS_WORDS.author} Daftar dimuat ulang.</InlineNotice> : null}
      {act.notice?.kind === 'uncertain' ? <InlineNotice tone="uncertain" action={{ label: read.refreshing ? 'Memuat ulang…' : 'Muat ulang daftar (hanya baca)', onClick: read.retry, disabled: read.refreshing }} onDismiss={act.clearNotice}>{UNCERTAIN_WORDS.author}</InlineNotice> : null}
      <RefusalAlert refusal={act.refusal?.kind === 'author' ? act.refusal : null} />
      {read.status === 'loading' ? <LoadingState label="Memuat penulis…" shape="text" rows={3} /> : null}
      {read.status === 'error' ? <ErrorState title="Penulis tidak dapat dimuat" message={describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)]">
      {read.status === 'ready' ? (
        <section aria-labelledby="authors-list" className="flex min-w-0 flex-col gap-3">
          <h2 id="authors-list" className="text-section font-bold text-ink">Daftar penulis ({read.data.data.length})</h2>
          <ul className="grid gap-3">
            {read.data.data.map((author) => (
              <li key={author.authorId} className="flex min-w-0 flex-col gap-1 rounded-md border border-line bg-panel p-4">
                <p className="min-w-0 break-words text-label font-bold text-ink">{author.displayName} <span className="font-normal text-ink-2">(ID {author.authorId})</span></p>
                <p className="min-w-0 break-words text-caption text-ink-2">{AUTHOR_TYPE_WORDS[author.authorType]}{author.organization ? ` · ${author.organization}` : ''} · {author.status === 'ACTIVE' ? 'Aktif' : 'Nonaktif (tidak dapat dipilih untuk versi)'}</p>
                {author.credentialReference ? <p className="min-w-0 break-words text-caption text-ink-2">Kredensial: {author.credentialReference}{author.credentialVerifiedAt ? ' (terverifikasi)' : ' (belum diverifikasi)'}</p> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section aria-labelledby="authors-new" className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6">
        <h2 id="authors-new" className="text-section font-bold text-ink">Tambah penulis</h2>
        {allowed ? (
          <form noValidate className="flex flex-col gap-4" aria-label="Tambah penulis" onSubmit={(event) => { event.preventDefault(); submit(); }}>
            <FormField label="Nama tampilan" required error={act.problems.displayName} hint="Paling banyak 200 karakter.">
              {({ invalid, ...control }) => <input {...control} value={draft.displayName} onChange={(event) => patch({ displayName: event.target.value })} disabled={act.running !== null} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
            </FormField>
            <FormField label="Jenis penulis" required error={act.problems.authorType}>
              {({ invalid, ...control }) => (
                <select {...control} value={draft.authorType ?? ''} onChange={(event) => patch({ authorType: event.target.value === '' ? null : event.target.value })} disabled={act.running !== null} aria-invalid={invalid ? 'true' : undefined} className={FIELD}>
                  <option value="">Pilih jenis penulis</option>
                  {AUTHOR_TYPES.map((type) => <option key={type} value={type}>{AUTHOR_TYPE_WORDS[type]}</option>)}
                </select>
              )}
            </FormField>
            <FormField label="Organisasi (opsional)" error={act.problems.organization}>
              {({ invalid, ...control }) => <input {...control} value={draft.organization} onChange={(event) => patch({ organization: event.target.value })} disabled={act.running !== null} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
            </FormField>
            <FormField label="Referensi kredensial (opsional)" error={act.problems.credentialReference}>
              {({ invalid, ...control }) => <input {...control} value={draft.credentialReference} onChange={(event) => patch({ credentialReference: event.target.value })} disabled={act.running !== null} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
            </FormField>
            <div><Button type="submit" loading={act.running === 'author'} loadingLabel="Menyimpan…" disabled={act.running !== null}>Tambah penulis</Button></div>
          </form>
        ) : <p className="text-body text-ink-2">Anda tidak lagi memiliki peran Penerbit riset.</p>}
      </section>
      </div>
    </div>
  );
}
