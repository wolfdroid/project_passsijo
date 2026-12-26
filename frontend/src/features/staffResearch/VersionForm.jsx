import { Button, ErrorState, FormField, LoadingState } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { AuthorPicker } from './AuthorPicker.jsx';
import { FIELD } from './ResearchParts.jsx';
import { UploadField } from './UploadField.jsx';

/**
 * The form of a version, for a new one and for changing one that is still DRAFT or CHANGES_REQUESTED: the PDF (upload, scan state), the reporting period and the authors. It sends nothing itself: `onSubmit` is the screen's, once per press. Trading
 * ideas are not edited here: the ones a version has stay as the server keeps them (shown on the version, read only).
 * @param {{ mode: 'create' | 'edit', draft: { fileId: string, reportingPeriod: string, authors: object[] }, onDraft: (patch: object) => void, problems: Record<string, unknown>, authorsRead: object, upload: object, disabled: boolean, submitting: boolean, onSubmit: () => void, onCancel: () => void }} props
 */
export function VersionForm({ mode, draft, onDraft, problems, authorsRead, upload, disabled, submitting, onSubmit, onCancel }) {
  return (
    <form noValidate className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6" aria-label={mode === 'create' ? 'Versi baru' : 'Ubah versi'} onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      <h3 className="text-section font-bold text-ink">{mode === 'create' ? 'Buat versi baru' : 'Ubah versi'}</h3>
      {problems.form ? <p role="alert" className="text-label text-loss">{problems.form}</p> : null}
      <UploadField idValue={draft.fileId} onId={(fileId) => onDraft({ fileId })} idProblem={problems.fileId} fileProblem={problems.file} uploading={upload.uploading} disabled={disabled} onUpload={upload.onUpload} uploaded={upload.uploaded} tools={upload.tools} />
      <FormField label="Periode laporan (opsional)" error={problems.reportingPeriod} hint="Misalnya Kuartal IV 2026. Paling banyak 48 karakter.">
        {({ invalid, ...control }) => <input {...control} value={draft.reportingPeriod} onChange={(event) => onDraft({ reportingPeriod: event.target.value })} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
      </FormField>
      {authorsRead.status === 'loading' ? <LoadingState label="Memuat penulis…" shape="text" rows={2} /> : null}
      {authorsRead.status === 'error' ? <ErrorState title="Penulis tidak dapat dimuat" message={describeStaffReadError(authorsRead.error)} onRetry={authorsRead.retry} retrying={authorsRead.retrying} /> : null}
      {authorsRead.status === 'ready' ? <AuthorPicker rows={draft.authors} onRows={(authors) => onDraft({ authors })} authors={authorsRead.data.data} disabled={disabled} problems={problems.authors ?? []} /> : null}
      <div className="flex flex-wrap gap-3">
        <Button type="submit" loading={submitting} loadingLabel="Menyimpan…" disabled={disabled || authorsRead.status !== 'ready'}>{mode === 'create' ? 'Buat versi' : 'Simpan perubahan versi'}</Button>
        <Button variant="secondary" onClick={onCancel} disabled={submitting}>Batal</Button>
      </div>
    </form>
  );
}
