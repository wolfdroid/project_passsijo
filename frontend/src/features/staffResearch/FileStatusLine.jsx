import { StatusBadge } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatFileSize } from '../staff/staffModel.js';
import { RESEARCH_MESSAGES } from './messages.js';
import { fileMeaning, fileStatusWord } from './staffResearchModel.js';

/** The scan state of a file, in words (never colour alone) and with what it means: only "Lolos pemindaian" is safe to use. An unknown state is shown as it is and counts as not safe. */
export function FileStatusLine({ file }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const tone = file.status === 'CLEAN' ? 'naik' : file.status === 'PENDING' ? 'menunggu' : 'turun';
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="flex flex-wrap items-center gap-2 text-label text-ink">
        <span className="font-bold">{t('pdf.file', { id: file.fileId })}</span>
        <StatusBadge tone={tone}>{fileStatusWord(file.status, language)}</StatusBadge>
        {file.sizeBytes === null || file.sizeBytes === undefined ? null : <span className="text-caption text-ink-2">{formatFileSize(file.sizeBytes, language)}</span>}
      </p>
      <p className="min-w-0 break-words text-caption text-ink-2">{fileMeaning(file.status, language)}{file.scan?.result ? ` ${t('pdf.result', { result: file.scan.result })}` : ''}</p>
    </div>
  );
}
