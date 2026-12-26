import { Button, Icon } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { DOCUMENT_STATUSES } from '../../utils/staffResearchContract.js';
import { formatCount, pagesOf } from '../staff/staffModel.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { EmptyList, LIST, PAGE, Pager, PageTop, ReadState, RoleLine } from '../staff/StaffParts.jsx';
import { DocumentRow } from './DocumentRow.jsx';
import { RESEARCH_MESSAGES } from './messages.js';

export const LIST_HEADING_ID = 'staff-research-heading';
const FILTERS = [null, ...DOCUMENT_STATUSES];

/**
 * Penerbitan riset (FigCraft s72): the documents the server lists, newest first (nothing is sorted here), with the filter the contract has (the status of the DOCUMENT: Draf, Tayang, Ditarik; a version's state is not a filter and is never sent),
 * pages and a manual refresh. A card has no PDF text. Links: a new document, the authors, what the assistant knows.
 * @param {{ read: object, status: string | null, page: number, onStatus: (status: string | null) => void, onPage: (page: number) => void }} props
 */
export function ResearchListPage({ read, status, page, onStatus, onPage }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const ready = read.status === 'ready';
  return (
    <div className={PAGE}>
      <PageTop headingId={LIST_HEADING_ID} title={t('title')} lead={t('lead')} read={ready ? read : null} />
      <RoleLine area="research">{t('role')}</RoleLine>
      <div className="flex flex-col gap-3">
        <div role="group" aria-label={t('filter')} className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:max-w-[34rem]">
          {FILTERS.map((item) => <Button key={item ?? 'all'} variant={item === status ? 'primary' : 'secondary'} aria-pressed={item === status} onClick={() => onStatus(item)}>{item === null ? t('all') : t(`doc.${item}`)}</Button>)}
        </div>
        <div className="flex flex-wrap gap-x-4">
          <StaffLink to="/staff/riset/baru"><Icon name="add" size={20} className="mr-1.5" />{t('new')}</StaffLink>
          <StaffLink to="/staff/riset/penulis"><Icon name="group" size={20} className="mr-1.5" />{t('manageAuthors')}</StaffLink>
          <StaffLink to="/staff/riset/pengetahuan"><Icon name="smart-toy" size={20} className="mr-1.5" />{t('know.title')}</StaffLink>
        </div>
      </div>
      <ReadState read={read} loadingLabel={t('loading')} title={t('error')} />
      {ready && read.data.items.length === 0 ? <EmptyList page={page} onPage={onPage} title={t('empty')} description={t('emptyText')} /> : null}
      {ready && read.data.items.length > 0 ? (
        <>
          <ul aria-label={t('list')} className={LIST}>{read.data.items.map((document) => <DocumentRow key={document.documentId} document={document} />)}</ul>
          <Pager label={t('pages')} summary={t('summary', { page: read.data.page, pages: pagesOf(read.data.total), count: formatCount(read.data.total, language) })} page={page} total={read.data.total} busy={read.refreshing} onPage={onPage} />
        </>
      ) : null}
    </div>
  );
}
