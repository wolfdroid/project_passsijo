import { useState } from 'react';
import { Button, Disclosure, TextInput } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { parseUserIdInput } from '../../utils/staffModerationContract.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { formatCount, pagesOf } from '../staff/staffModel.js';
import { EmptyList, LIST, PAGE, Pager, PageTop, ReadState } from '../staff/StaffParts.jsx';
import { MODERATION_MESSAGES } from './messages.js';
import { QueueRow } from './QueueRow.jsx';

export const QUEUE_HEADING_ID = 'staff-moderation-heading';

/** The way to the restrictions of ONE user by an EXACT id. It is not a search: nothing is looked up or guessed, the id goes to the page of that user and the server decides whether the user exists. */
function OpenUser({ onOpenUser }) {
  const t = useT(MODERATION_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  const [idText, setIdText] = useState('');
  const userId = parseUserIdInput(idText);
  return (
    <Disclosure label={t('byUser')}>
      <form className="flex max-w-md flex-col gap-2" onSubmit={(event) => { event.preventDefault(); if (userId !== null) onOpenUser(userId); }}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <TextInput id="staff-moderation-user-id" aria-label={t('byUser')} inputMode="numeric" autoComplete="off" value={idText} onChange={(event) => setIdText(event.target.value)} aria-describedby="staff-moderation-user-id-hint" />
          <Button type="submit" variant="secondary" disabled={userId === null} className="min-w-24">{shared('open')}</Button>
        </div>
        <p id="staff-moderation-user-id-hint" className="text-caption text-ink-2">{t('byUserHint')}</p>
      </form>
    </Disclosure>
  );
}

/**
 * Moderasi (FigCraft s65): the revisions the server says wait for a decision, in the server's order (held posts first, then the longest waiting: nothing is sorted or scored here), with pages and a manual refresh. A card has no post text.
 * @param {{ read: object, page: number, onPage: (page: number) => void, onOpenUser: (userId: number) => void }} props
 */
export function ModerationQueuePage({ read, page, onPage, onOpenUser }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  const ready = read.status === 'ready';
  return (
    <div className={PAGE}>
      <PageTop headingId={QUEUE_HEADING_ID} title={t('title')} lead={t('lead')} read={ready ? read : null} />
      <ReadState read={read} loadingLabel={t('loading')} title={t('error')} />
      {ready && read.data.items.length === 0 ? <EmptyList page={page} onPage={onPage} title={t('empty')} description={t('emptyText')} /> : null}
      {ready && read.data.items.length > 0 ? (
        <>
          <ul aria-label={t('list')} className={LIST}>{read.data.items.map((item) => <QueueRow key={item.postRevisionId} item={item} />)}</ul>
          <Pager label={t('pages')} summary={t('summary', { page: read.data.page, pages: pagesOf(read.data.total), count: formatCount(read.data.total, language) })} page={page} total={read.data.total} busy={read.refreshing} onPage={onPage} />
        </>
      ) : null}
      <OpenUser onOpenUser={onOpenUser} />
    </div>
  );
}
