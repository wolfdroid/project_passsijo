import { useState } from 'react';
import { Button, Disclosure, TextInput } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { formatCount, pagesOf } from '../staff/staffModel.js';
import { EmptyList, LIST, PAGE, Pager, PageTop, ReadState, TabBar } from '../staff/StaffParts.jsx';
import { CaseRow } from './CaseRow.jsx';
import { SUPPORT_MESSAGES } from './messages.js';
import { TABS } from './staffSupportModel.js';

export const QUEUE_HEADING_ID = 'staff-support-heading';
const TAB_ICONS = Object.freeze({ mine: 'person', queue: 'inbox' });

/** The way of an ADMIN to a case by its number; it only goes to the page of that case, where the server decides. */
function OpenById({ onOpenById }) {
  const t = useT(SUPPORT_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  const [idText, setIdText] = useState('');
  const idValid = /^[1-9]\d{0,15}$/.test(idText.trim());
  return (
    <Disclosure label={t('openById')}>
      <form className="flex max-w-md flex-col gap-2" onSubmit={(event) => { event.preventDefault(); if (idValid) onOpenById(Number(idText.trim())); }}>
        <div className="flex flex-col gap-2 sm:flex-row">
          <TextInput id="staff-support-open-id" aria-label={t('openById')} inputMode="numeric" autoComplete="off" value={idText} onChange={(event) => setIdText(event.target.value)} />
          <Button type="submit" variant="secondary" disabled={!idValid} className="min-w-24">{shared('open')}</Button>
        </div>
        <p className="text-caption text-ink-2">{t('openByIdHint')}</p>
      </form>
    </Disclosure>
  );
}

/**
 * Dukungan (FigCraft "Dukungan · Antrean" and "Kasus saya"): two tabs (Kasus saya, Antrean) and the cases of the active tab in the server's order (most urgent first: nothing is sorted here), with pages and one manual refresh. A card has no
 * message text. The number on a tab is the `total` of a fresh, ready answer: while it loads, after a failure, or when the last refresh failed there is NO number (never a zero, never an older one).
 * @param {{ reads: { queue: object, mine: object }, tab: 'queue' | 'mine', pages: { queue: number, mine: number }, onTab: (tab: string) => void, onPage: (page: number) => void, onOpenById?: (caseId: number) => void }} props
 */
export function SupportQueuePage({ reads, tab, pages, onTab, onPage, onOpenById }) {
  const t = useT(SUPPORT_MESSAGES);
  const language = useLanguage();
  const read = reads[tab];
  const page = pages[tab];
  const all = Object.values(reads);
  const ready = read.status === 'ready';
  const both = { retry: () => { for (const item of all) item.retry?.(); }, refreshing: all.some((item) => item.refreshing) };
  const labelOf = (item) => (reads[item].status === 'ready' && !reads[item].stale ? `${t(`tab.${item}`)} (${formatCount(reads[item].data.total, language)})` : t(`tab.${item}`));
  return (
    <div className={PAGE}>
      <PageTop headingId={QUEUE_HEADING_ID} title={t('title')} lead={t('lead')} read={all.some((item) => item.status === 'ready') ? both : null} />
      <TabBar idBase="staff-support" panelId="staff-support-panel" label={t('tabs')} active={tab} onChange={onTab} tabs={TABS.map((item) => ({ key: item, label: labelOf(item), icon: TAB_ICONS[item] }))} />
      <div role="tabpanel" id="staff-support-panel" aria-labelledby={`staff-support-tab-${tab}`} className="flex min-w-0 flex-col gap-3">
        <p className="text-label text-ink-2">{t(`about.${tab}`)}</p>
        <ReadState read={read} loadingLabel={t('loadingList')} title={t('listError')} />
        {ready && read.data.items.length === 0 ? <EmptyList page={page} onPage={onPage} title={t('none')} description={t('noneText')} /> : null}
        {ready && read.data.items.length > 0 ? (
          <>
            <ul aria-label={t(`tab.${tab}`)} className={LIST}>{read.data.items.map((supportCase) => <CaseRow key={supportCase.caseId} supportCase={supportCase} />)}</ul>
            <Pager label={t('pages')} summary={t('summary', { page: read.data.page, pages: pagesOf(read.data.total), count: formatCount(read.data.total, language) })} page={page} total={read.data.total} busy={read.refreshing} onPage={onPage} />
          </>
        ) : null}
      </div>
      {onOpenById ? <OpenById onOpenById={onOpenById} /> : null}
    </div>
  );
}
