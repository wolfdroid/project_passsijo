import { Button, FormField } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { CARD, CardHead, FIELD, ReadState } from '../staff/StaffParts.jsx';
import { AuthorPicker } from './AuthorPicker.jsx';
import { LessonFields } from './LessonFields.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { UploadField } from './UploadField.jsx';

/**
 * The form of a version, for a new one and for changing one that is still DRAFT or CHANGES_REQUESTED: the PDF (upload, scan state), the reporting period, the authors and, for an EDUCATION document (`withLessons`), the lessons of the assistant. It sends nothing itself: `onSubmit` is the screen's, once per press. Trading
 * ideas are not edited here: the ones a version has stay as the server keeps them (shown on the version, read only).
 * @param {{ mode: 'create' | 'edit', withLessons: boolean, draft: { fileId: string, reportingPeriod: string, authors: object[], lessons: object[] }, onDraft: (patch: object) => void, problems: Record<string, unknown>, authorsRead: object, upload: object, disabled: boolean, submitting: boolean, onSubmit: () => void, onCancel: () => void }} props
 */
export function VersionForm({ mode, withLessons, draft, onDraft, problems, authorsRead, upload, disabled, submitting, onSubmit, onCancel }) {
  const t = useT(RESEARCH_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  const creating = mode === 'create';
  return (
    <form noValidate className={`${CARD} flex flex-col gap-4`} aria-label={t(creating ? 'form.new' : 'form.edit')} onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      <CardHead icon="upload-file" title={t(creating ? 'form.new' : 'form.edit')} level="h3" />
      {problems.form ? <p role="alert" className="text-label text-loss">{problems.form}</p> : null}
      <UploadField idValue={draft.fileId} onId={(fileId) => onDraft({ fileId })} idProblem={problems.fileId} fileProblem={problems.file} uploading={upload.uploading} disabled={disabled} onUpload={upload.onUpload} uploaded={upload.uploaded} tools={upload.tools} />
      <FormField label={t('form.period')} error={problems.reportingPeriod} hint={t('form.periodHint')}>
        {({ invalid, ...control }) => <input {...control} value={draft.reportingPeriod} onChange={(event) => onDraft({ reportingPeriod: event.target.value })} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
      </FormField>
      <ReadState read={{ ...authorsRead, stale: false }} loadingLabel={t('authors.loading')} title={t('authors.error')} rows={2} />
      {authorsRead.status === 'ready' ? <AuthorPicker rows={draft.authors} onRows={(authors) => onDraft({ authors })} authors={authorsRead.data.data} disabled={disabled} problems={problems.authors ?? []} /> : null}
      {withLessons || draft.lessons.length > 0 ? <LessonFields rows={draft.lessons} onRows={(lessons) => onDraft({ lessons })} disabled={disabled} problems={problems.lessons} /> : null}
      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="submit" loading={submitting} loadingLabel={t('saving')} disabled={disabled || authorsRead.status !== 'ready'} className="sm:min-w-52">{t(creating ? 'form.create' : 'form.save')}</Button>
        <Button variant="secondary" onClick={onCancel} disabled={submitting} className="sm:min-w-32">{shared('cancel')}</Button>
      </div>
    </form>
  );
}
