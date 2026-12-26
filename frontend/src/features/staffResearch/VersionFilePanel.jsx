import { Button } from '../../components/index.js';
import { FileStatusLine } from './FileStatusLine.jsx';
import { fileMeaning, fileUsableWord } from './staffResearchModel.js';

/**
 * "Berkas PDF dan pemeriksaan" of one version (FigCraft Riset): the file, what its scan state means, whether it can be used, what comes next, the fingerprint, and the two things a person may do with it: read its scan state (a manual GET) and, ONLY when the server says it is CLEAN,
 * download it. Nothing here makes a file look safe: "Dapat dipakai" is "Ya" for CLEAN alone, and a state this app does not know counts as not safe. It sends nothing itself.
 * @param {{ version: object, file: object | null, checkedResult: string | null, onCheck: () => void, onDownload: () => void, checking: boolean, downloading: boolean, disabled: boolean }} props
 */
export function VersionFilePanel({ version, file, checkedResult, onCheck, onDownload, checking, downloading, disabled }) {
  return (
    <section aria-label={`Berkas PDF versi ${version.versionNo}`} className="flex min-w-0 flex-col gap-3 rounded-md bg-bg p-3">
      <h4 className="text-label font-bold text-ink">Berkas PDF dan pemeriksaan</h4>
      {file ? (
        <>
          <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-2">
            <div className="flex min-w-0 flex-col gap-0.5"><dt className="text-caption text-ink-2">Artinya</dt><dd className="min-w-0 break-words text-label text-ink">{fileMeaning(file.status)}</dd></div>
            <div className="flex min-w-0 flex-col gap-0.5"><dt className="text-caption text-ink-2">Dapat dipakai</dt><dd className="min-w-0 break-words text-label font-bold text-ink">{fileUsableWord(file.status)}</dd></div>
          </dl>
          <FileStatusLine fileId={file.fileId} status={file.status} sizeBytes={file.sizeBytes} scannedResult={checkedResult} helpLabel="Langkah berikutnya" />
          {version.sha256 ? <p className="min-w-0 break-all text-caption text-ink-2">Sidik jari (SHA-256): {version.sha256}</p> : null}
        </>
      ) : <p className="text-body text-ink-2">Versi ini tidak punya berkas.</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {file ? <Button variant="link" onClick={onCheck} disabled={disabled || checking}>{checking ? 'Memeriksa…' : `Periksa status berkas #${file.fileId}`}</Button> : null}
        {version.fileIsClean ? <Button variant="secondary" onClick={onDownload} loading={downloading} loadingLabel="Mengunduh…" disabled={disabled || downloading}>Unduh PDF versi {version.versionNo}</Button> : null}
      </div>
    </section>
  );
}
