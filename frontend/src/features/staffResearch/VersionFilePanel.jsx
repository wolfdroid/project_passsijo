import { Button } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { FileStatusLine } from './FileStatusLine.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { fileUsableWord } from './staffResearchModel.js';

/**
 * "Berkas PDF dan pemeriksaan" of one version (FigCraft Riset): the file, what its scan state means, whether it can be used, and the two things a person may do with it: read its scan state (a manual GET) and, ONLY when the server says it is CLEAN,
 * download it. Nothing here makes a file look safe: "Dapat dipakai" is "Ya" for CLEAN alone, and a state this app does not know counts as not safe. It sends nothing itself.
 * @param {{ version: object, file: object | null, onCheck: () => void, onDownload: () => void, checking: boolean, downloading: boolean, disabled: boolean }} props
 */
export function VersionFilePanel({ version, file, onCheck, onDownload, checking, downloading, disabled }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  return (
    <section aria-label={t('pdf.region', { version: version.versionNo })} className="flex min-w-0 flex-col gap-3 rounded-md bg-bg p-3">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <h4 className="text-label font-bold text-ink">{t('pdf.title')}</h4>
        {file ? <dl className="m-0 flex gap-1.5 text-label"><dt className="text-ink-2">{t('pdf.usable')}</dt><dd className="m-0 font-bold text-ink">{fileUsableWord(file.status, language)}</dd></dl> : null}
      </div>
      {file ? <FileStatusLine file={file} /> : <p className="text-label text-ink-2">{t('pdf.none')}</p>}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {file ? <Button variant="link" onClick={onCheck} disabled={disabled || checking}>{checking ? t('pdf.checking') : t('pdf.check', { id: file.fileId })}</Button> : null}
        {version.fileIsClean ? <Button variant="secondary" onClick={onDownload} loading={downloading} loadingLabel={t('pdf.downloading')} disabled={disabled || downloading} className="w-full sm:w-auto sm:min-w-60">{t('pdf.download', { version: version.versionNo })}</Button> : null}
      </div>
    </section>
  );
}
