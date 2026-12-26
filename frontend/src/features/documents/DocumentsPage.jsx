import { InlineNotice } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { DOCUMENT_MESSAGES } from './messages.js';
import { DocumentListCard } from './DocumentListCard.jsx';

/**
 * The customer "Dokumen" page (FigCraft s24), as presentation: the title, a sentence, the account box (information only), the result of the last download in words, and the list. It draws the
 * state of each read it is given and fetches nothing, writes nothing and decides nothing about who may see it. Asking for a monthly statement (POST /accounts/{id}/statements) is deferred.
 *
 * @param {object} props
 * @param {{ name: string, detail: string } | null} props.hero
 * @param {object} props.list see DocumentListCard
 * @param {number} props.page
 * @param {string | null} props.type
 * @param {boolean} [props.invalidType] the address held a type this screen does not know; it was ignored, and this says so
 * @param {{ busyId: number | null, notice: { tone: string, text: string } | null, download: (row: object) => void, clearNotice: () => void }} props.downloads
 * @param {(page: number) => void} props.onPageChange
 * @param {(type: string | null) => void} props.onTypeChange
 */
export function DocumentsPage({ hero, list, page, type, invalidType = false, downloads, onPageChange, onTypeChange }) {
  const t = useT(DOCUMENT_MESSAGES);
  return (
    <div className="flex flex-col gap-6">
      <header className="mt-2 flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
        <div>
          <h1 className="text-page font-bold text-ink">{t('title')}</h1>
          <p className="mt-1 text-body text-ink-2">{t('lead')}</p>
        </div>
        {hero ? (
          <div role="group" aria-label={t('account')} className="w-fit max-w-full rounded-md border border-ink-3 bg-panel px-4 py-2">
            <p className="text-body font-bold text-ink">{hero.name}</p>
            <p className="text-label text-ink-2">{hero.detail}</p>
          </div>
        ) : null}
      </header>
      {invalidType ? <p role="status" className="rounded-card bg-warning-soft px-5 py-4 text-label text-warning sm:px-8">{t('invalidType')}</p> : null}
      {downloads.notice ? <InlineNotice tone={downloads.notice.tone} onDismiss={downloads.clearNotice}>{downloads.notice.text}</InlineNotice> : null}
      <DocumentListCard section={list} page={page} type={type} busyId={downloads.busyId} onPageChange={onPageChange} onTypeChange={onTypeChange} onDownload={downloads.download} />
    </div>
  );
}
