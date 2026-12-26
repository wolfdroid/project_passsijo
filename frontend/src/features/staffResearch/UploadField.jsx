import { useId, useState } from 'react';
import { Button, FormField, InlineNotice } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatFileSize } from '../staff/staffModel.js';
import { FIELD } from '../staff/StaffParts.jsx';
import { FileStatusLine } from './FileStatusLine.jsx';
import { RESEARCH_MESSAGES } from './messages.js';

/**
 * The PDF of a version: choose ONE PDF (its name and size are shown), press "Unggah PDF" (one press, one upload, the button is off while it is on the wire; there is no progress bar because nothing here reports real progress), then read the scan
 * state when you want to ("Periksa status berkas": a manual read, never a timer). The uploaded file's ID goes into the ID field; a file of an earlier upload is used by typing its ID. The PDF is never shown or opened here, never read into text and never
 * kept in the browser's storage. A PENDING file is NOT safe and is told so.
 * @param {{ idValue: string, onId: (value: string) => void, idProblem?: string, fileProblem?: string, uploading: boolean, disabled: boolean, onUpload: (file: File) => Promise<{ outcome: string }>, uploaded: object | null, tools: { files: object, fileError: object | null, checking: number | null, checkFile: (id: number) => void } }} props
 */
export function UploadField({ idValue, onId, idProblem, fileProblem, uploading, disabled, onUpload, uploaded, tools }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const inputId = useId();
  const [file, setFile] = useState(null);
  const shown = uploaded ? (tools.files[uploaded.fileId] ?? uploaded) : null;
  const typed = /^[1-9]\d{0,15}$/.test(String(idValue).trim()) ? Number(String(idValue).trim()) : null;
  const known = typed === null || typed === uploaded?.fileId ? null : (tools.files[typed] ?? null);
  const press = async () => {
    const { outcome } = await onUpload(file);
    if (outcome === 'success') setFile(null);
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-md border border-line p-4">
      <legend className="px-1 text-label font-bold text-ink">{t('pick.legend')}</legend>
      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor={inputId} className="text-label font-bold text-ink">{t('pick.label')}</label>
        <input id={inputId} type="file" accept="application/pdf,.pdf" disabled={disabled || uploading} onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="min-h-11 w-full min-w-0 text-label text-ink" aria-describedby={`${inputId}-hint`} />
        <p id={`${inputId}-hint`} className="text-caption text-ink-2">{t('pick.hint')}</p>
        {file ? <p className="min-w-0 break-words text-label text-ink">{t('pick.chosen', { name: file.name, size: formatFileSize(file.size, language) })}</p> : null}
        {fileProblem ? <p role="alert" className="text-label text-loss">{fileProblem}</p> : null}
        <Button variant="secondary" onClick={press} loading={uploading} loadingLabel={t('pick.uploading')} disabled={disabled || uploading || file === null} className="sm:min-w-44 sm:self-start">{t('pick.upload')}</Button>
      </div>
      {shown ? <FileStatusLine file={shown} /> : null}
      <FormField label={t('pick.id')} required error={idProblem} hint={t('pick.idHint')}>
        {({ invalid, ...control }) => <input {...control} inputMode="numeric" autoComplete="off" value={idValue} onChange={(event) => onId(event.target.value)} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
      </FormField>
      {typed !== null ? (
        <div className="flex min-w-0 flex-col items-start gap-2">
          {known ? <FileStatusLine file={known} /> : null}
          <Button variant="link" onClick={() => tools.checkFile(typed)} disabled={disabled || tools.checking !== null}>{tools.checking === typed ? t('pdf.checking') : t('pdf.check', { id: typed })}</Button>
          {tools.fileError && tools.fileError.fileId === typed ? <InlineNotice tone="error">{tools.fileError.text}</InlineNotice> : null}
        </div>
      ) : null}
    </fieldset>
  );
}
