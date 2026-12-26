import { InlineNotice } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { IconButton } from '../staff/StaffParts.jsx';
import { EvidenceCard } from './EvidenceCard.jsx';
import { MODERATION_MESSAGES } from './messages.js';

const known = (key) => Object.hasOwn(MODERATION_MESSAGES.id, key);

/**
 * The attachments of one revision with their scan status. Only a file that passed the scan (CLEAN, and still stored) has a button, and the button SAVES it as a download: nothing is ever shown inside the page or opened by the app, because it is
 * a file from a user. Any other status is told in words and has no button. An unknown status or type is shown as it is, without a button.
 * @param {{ attachments: object[], download: { busy: number | null, notice: { tone: string, text: string } | null, download: (id: number) => void, clearNotice: () => void } }} props
 */
export function AttachmentList({ attachments, download }) {
  const t = useT(MODERATION_MESSAGES);
  const size = (bytes) => (bytes === null ? t('file.noSize') : bytes < 1024 ? `${bytes} byte` : `${Math.round(bytes / 1024)} KB`);
  return (
    <EvidenceCard id="mod-attachments" icon="image" title={t('ev.attachments')} count={attachments.length}>
      {download.notice ? <InlineNotice tone={download.notice.tone === 'success' ? 'success' : 'error'} onDismiss={download.clearNotice}>{download.notice.text}</InlineNotice> : null}
      {attachments.length > 0 ? (
        <ul className="mo-rows flex flex-col divide-y divide-line">
          {attachments.map((attachment) => {
            const downloadable = attachment.status === 'CLEAN' && attachment.fileId !== null;
            const id = attachment.attachmentId;
            return (
              <li key={id} className="flex min-w-0 items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
                <div className="min-w-0">
                  <p className="break-words text-label font-bold text-ink">{t('file.one', { id, type: known(`type.${attachment.type}`) ? t(`type.${attachment.type}`) : attachment.type })}</p>
                  <p className="break-words text-caption text-ink-2">{known(`file.${attachment.status}`) ? t(`file.${attachment.status}`) : t('status.other', { code: attachment.status })} · {size(attachment.sizeBytes)}</p>
                  {!downloadable ? <p className="text-caption text-ink-2">{t('file.locked')}</p> : null}
                </div>
                {downloadable ? <IconButton icon="download" label={t('file.download', { id })} onClick={() => download.download(id)} busy={download.busy === id} disabled={download.busy !== null && download.busy !== id} /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </EvidenceCard>
  );
}
