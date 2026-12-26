import { useRef } from 'react';
import { Button, EmptyState, ErrorState, LoadingState } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { SUPPORT_MESSAGES } from './messages.js';
import { SupportCard } from './SupportCard.jsx';
import { SupportCaseRow } from './SupportCaseRow.jsx';

/**
 * "Pertanyaan saya" (FigCraft s45, left card). FigCraft draws only the EMPTY list ("Belum ada pertanyaan"); the loading, error and populated states and the paging are DERIVED from the existing states of the design
 * system (Batch 19b). It draws the state of the read it is given and fetches nothing: the only buttons are "Coba lagi" and the two page buttons, and they only call callbacks. The count is the server's `total`
 * (never the length of the page). Nothing is sorted or filtered here: the order is the server's (newest first).
 *
 * @param {object} props
 * @param {object} props.list from useSupportCases: status ('loading' | 'error' | 'empty' | 'ready'), reason, data, stale, error, retry
 * @param {(page: number) => void} props.onPageChange
 */
export function SupportCaseList({ list, onPageChange }) {
  const titleRef = useRef(null);
  const t = useT(SUPPORT_MESSAGES);
  const data = list.data;
  const go = (next) => {
    onPageChange(next);
    titleRef.current?.focus();
  };

  return (
    <SupportCard labelledBy="pertanyaan-saya-title">
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0 flex-1 basis-56">
          <h2 id="pertanyaan-saya-title" ref={titleRef} tabIndex={-1} className="text-section text-ink">{t('list.title')}</h2>
          <p className="mt-1 text-label text-ink-2">{t('list.lead')}</p>
        </div>
        {list.status === 'ready' || list.status === 'empty' ? <Button variant="secondary" onClick={list.retry} loading={list.retrying} loadingLabel={t('reloading')}>{t('list.reload')}</Button> : null}
      </div>

      {list.status === 'loading' ? <LoadingState embedded label={t('loading')} shape="text" rows={4} className="mt-6 min-h-[200px]" /> : null}
      {list.status === 'error' ? (
        <ErrorState embedded className="mt-6" title={t('loadError')} message={list.errorMessage} requestId={list.error?.requestId ?? null} onRetry={list.retry} retrying={list.retrying} />
      ) : null}
      {list.status === 'empty' && list.reason === 'none' ? (
        <EmptyState embedded className="mt-6" title={t('list.emptyTitle')} description={t('list.emptyText')} />
      ) : null}
      {list.status === 'empty' && list.reason === 'range' ? (
        <EmptyState embedded className="mt-6" title={t('range.title')} description={t('range.text', { pages: data.pageCount })} action={<Button variant="secondary" onClick={() => go(1)}>{t('range.first')}</Button>} />
      ) : null}

      {list.status === 'ready' ? (
        <>
          {list.stale ? <p role="status" className="mt-4 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('list.stale')}</p> : null}
          <ul aria-label={t('list.label', { page: data.page, pages: data.pageCount })} className="mo-rows mt-4 divide-y divide-line">
            {data.rows.map((item) => <SupportCaseRow key={item.id} item={item} />)}
          </ul>
        </>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <p role="status" className="text-label text-ink-2">
          {list.status === 'ready' ? t('pages.status', { from: data.from, to: data.to, total: data.total, page: data.page, pages: data.pageCount }) : list.status === 'loading' ? t('pages.loading') : ''}
        </p>
        {list.status === 'ready' || list.status === 'empty' ? (
          <div className="flex flex-wrap gap-3" role="group" aria-label={t('pages.group')}>
            <Button variant="secondary" disabled={list.status !== 'ready' || data.page <= 1} onClick={() => go(data.page - 1)}>{t('pages.prev')}</Button>
            <Button variant="secondary" disabled={list.status !== 'ready' || data.page >= data.pageCount} onClick={() => go(data.page + 1)}>{t('pages.next')}</Button>
          </div>
        ) : null}
      </div>
    </SupportCard>
  );
}
