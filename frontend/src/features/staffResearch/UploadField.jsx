import { useId, useState } from 'react';
import { Button, FormField, InlineNotice } from '../../components/index.js';
import { FIELD } from './ResearchParts.jsx';
import { FileStatusLine } from './FileStatusLine.jsx';

const size = (bytes) => (bytes < 1024 ? `${bytes} byte` : bytes < 1024 * 1024 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);

/**
 * The PDF of a version: choose ONE PDF (its name and size are shown), press "Unggah PDF" (one press, one upload, the button is off while it is on the wire; there is no progress bar because nothing here reports real progress), then read the scan
 * state when you want to ("Periksa status berkas": a manual read, never a timer). The uploaded file's ID goes into the ID field; a file of an earlier upload is used by typing its ID. The PDF is never shown or opened here, never read into text and never
 * kept in the browser's storage. A PENDING file is NOT safe and is told so.
 * @param {{ idValue: string, onId: (value: string) => void, idProblem?: string, fileProblem?: string, uploading: boolean, disabled: boolean, onUpload: (file: File) => Promise<{ outcome: string }>, uploaded: object | null, tools: { files: object, fileError: object | null, checking: number | null, checkFile: (id: number) => void } }} props
 */
export function UploadField({ idValue, onId, idProblem, fileProblem, uploading, disabled, onUpload, uploaded, tools }) {
  const inputId = useId();
  const [file, setFile] = useState(null);
  const shown = uploaded ? (tools.files[uploaded.fileId] ?? uploaded) : null;
  const typed = /^[1-9]\d{0,15}$/.test(String(idValue).trim()) ? Number(String(idValue).trim()) : null;
  const known = typed === null ? null : (tools.files[typed] ?? (uploaded && uploaded.fileId === typed ? uploaded : null));
  const press = async () => {
    const { outcome } = await onUpload(file);
    if (outcome === 'success') setFile(null);
  };
  return (
    <fieldset className="flex min-w-0 flex-col gap-3 rounded-md border border-line p-4">
      <legend className="px-1 text-label font-bold text-ink">PDF versi</legend>
      <p className="text-caption text-ink-2">Satu versi memakai satu PDF milik Anda. Pilih, unggah, lalu pemindaian dimulai.</p>
      <div className="flex min-w-0 flex-col gap-2">
        <label htmlFor={inputId} className="text-label font-bold text-ink">Pilih berkas PDF</label>
        <input id={inputId} type="file" accept="application/pdf,.pdf" disabled={disabled || uploading} onChange={(event) => setFile(event.target.files?.[0] ?? null)} className="min-h-11 w-full min-w-0 text-body text-ink" aria-describedby={`${inputId}-hint`} />
        <p id={`${inputId}-hint`} className="text-caption text-ink-2">Hanya PDF, paling banyak sekitar 10 MB (server yang memutuskan). Berkas dikirim apa adanya sebagai PDF mentah dan dipindai dulu sebelum dapat dipakai. Tidak ada bilah kemajuan: aplikasi tidak melaporkan kemajuan unggahan.</p>
        {file ? <p className="min-w-0 break-words text-label text-ink">Dipilih: {file.name} ({size(file.size)})</p> : null}
        {fileProblem ? <p role="alert" className="text-label text-loss">{fileProblem}</p> : null}
        <div><Button variant="secondary" onClick={press} loading={uploading} loadingLabel="Mengunggah…" disabled={disabled || uploading || file === null}>Unggah PDF</Button></div>
      </div>
      {shown ? <FileStatusLine fileId={shown.fileId} status={shown.status} sizeBytes={shown.sizeBytes} uploadedAt={shown.uploadedAt} scannedResult={shown.scan?.result ?? null} /> : null}
      <FormField label="ID berkas yang dipakai" required error={idProblem} hint="Terisi otomatis setelah unggahan berhasil. Isi sendiri hanya untuk berkas yang Anda unggah sebelumnya. Ini ID persis, bukan pencarian.">
        {({ invalid, ...control }) => <input {...control} inputMode="numeric" autoComplete="off" value={idValue} onChange={(event) => onId(event.target.value)} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
      </FormField>
      {typed !== null ? (
        <div className="flex min-w-0 flex-col items-start gap-2">
          {known && known !== shown ? <FileStatusLine fileId={known.fileId} status={known.status} sizeBytes={known.sizeBytes} scannedResult={known.scan?.result ?? null} /> : null}
          <Button variant="link" onClick={() => tools.checkFile(typed)} disabled={disabled || tools.checking !== null}>{tools.checking === typed ? 'Memeriksa…' : `Periksa status berkas #${typed}`}</Button>
          {tools.fileError && tools.fileError.fileId === typed ? <InlineNotice tone="error">{tools.fileError.text}</InlineNotice> : null}
        </div>
      ) : null}
    </fieldset>
  );
}
