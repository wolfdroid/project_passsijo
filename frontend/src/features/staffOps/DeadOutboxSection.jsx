import { IconButton } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatCount, pagesOf } from '../staff/staffModel.js';
import { EmptyList, LIST, Pager, ReadState } from '../staff/StaffParts.jsx';
import { OPS_MESSAGES } from './messages.js';
import { OutboxEventCard } from './OutboxEventCard.jsx';
import { ReplayNotice } from './WriteNotice.jsx';

export const OUTBOX_HEADING_ID = 'staff-dead-outbox-heading';

/**
 * The dead outbox queue (FigCraft s75): the events the worker gave up on, newest first, one page at a time, with a manual refresh. It shows the contract's fields only and never a payload. A card has a replay button only when the user may replay.
 * @param {{ read: object, page: number, canReplay: boolean, writing: boolean, notice: object | null, onPage: (page: number) => void, onReplay: (event: object) => void, onDismissNotice: () => void }} props
 */
export function DeadOutboxSection({ read, page, canReplay, writing, notice, onPage, onReplay, onDismissNotice }) {
  const t = useT(OPS_MESSAGES);
  const language = useLanguage();
  const ready = read.status === 'ready';
  return (
    <section aria-labelledby={OUTBOX_HEADING_ID} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id={OUTBOX_HEADING_ID} tabIndex={-1} className="text-section font-bold text-ink focus:outline-none">{t('dead.title')}</h2>
          <p className="text-label text-ink-2">{t('dead.lead')}</p>
        </div>
        {ready ? <IconButton variant="outline" icon="refresh" label={t('dead.reload')} busy={read.refreshing} onClick={read.retry} /> : null}
      </div>
      <ReplayNotice notice={notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={onDismissNotice} />
      <ReadState read={read} loadingLabel={t('dead.loading')} title={t('dead.error')} rows={3} />
      {ready && read.data.items.length === 0 ? <EmptyList page={page} onPage={onPage} title={t('dead.none')} description={t('dead.noneText')} /> : null}
      {ready && read.data.items.length > 0 ? (
        <>
          <ul aria-label={t('dead.list')} className={LIST}>
            {read.data.items.map((event) => <OutboxEventCard key={event.outboxEventId} event={event} canReplay={canReplay} disabled={writing} onReplay={onReplay} />)}
          </ul>
          <Pager label={t('dead.pages')} summary={t('dead.summary', { page: read.data.page, pages: pagesOf(read.data.total), count: formatCount(read.data.total, language) })} page={page} total={read.data.total} busy={read.refreshing} onPage={onPage} />
        </>
      ) : null}
    </section>
  );
}
