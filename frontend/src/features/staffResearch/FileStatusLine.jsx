import { StatusBadge, Timestamp } from '../../components/index.js';
import { FILE_STATUS_HELP, fileStatusWord } from './staffResearchModel.js';

/** The scan state of a file, in words (never colour alone) and with what it means: only "Lolos pemindaian" is safe to use. An unknown state is shown as it is and counts as not safe. */
export function FileStatusLine({ fileId, status, sizeBytes = null, scannedResult = null, uploadedAt = null, helpLabel = null }) {
  const tone = status === 'CLEAN' ? 'naik' : status === 'PENDING' ? 'menunggu' : 'turun';
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="flex flex-wrap items-center gap-2 text-label text-ink">
        <span className="font-bold">Berkas #{fileId}</span>
        <StatusBadge tone={tone}>{fileStatusWord(status)}</StatusBadge>
        {sizeBytes === null ? null : <span className="text-caption text-ink-2">{sizeBytes < 1024 ? `${sizeBytes} byte` : `${Math.round(sizeBytes / 1024)} KB`}</span>}
        {uploadedAt ? <span className="text-caption text-ink-2">diunggah <Timestamp value={uploadedAt} /></span> : null}
      </p>
      <p className="min-w-0 break-words text-caption text-ink-2">{helpLabel ? <span className="font-bold">{helpLabel}: </span> : null}{FILE_STATUS_HELP[status] ?? 'Berkas dengan status ini tidak dianggap aman dan tidak dapat dipakai.'}{scannedResult ? ` (hasil: ${scannedResult})` : ''}</p>
    </div>
  );
}
