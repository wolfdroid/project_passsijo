import { useRef } from 'react';
import { Button, EmptyState, ErrorState, LoadingState } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { RESEARCH_MESSAGES } from './messages.js';
import { ResearchCard } from './ResearchCard.jsx';
import { ResearchFeatured } from './ResearchFeatured.jsx';
import { ResearchPanel } from './ResearchPanel.jsx';

/**
 * The list (FigCraft s25): on page 1 the newest document is drawn large (ResearchFeatured) and the rest of the page is "Riset lainnya"; on any other page, and while loading, failing or empty, the panel is "Riset terbaru" and holds it all. It
 * draws ONE page of the read it is given, with the server's total and the paging, and fetches nothing. The count is the server's `total` (never the length of the page); the order is the server's (newest publication first). Nothing is
 * sorted or searched here.
 *
 * @param {object} props
 * @param {object} props.list from useResearchList
 */
export function ResearchList({ list, onResetFilters, onPageChange }) {
  const titleRef = useRef(null);
  const t = useT(RESEARCH_MESSAGES);
  const data = list.data;
  const ready = list.status === 'ready';
  const featured = ready && data.page === 1 ? data.rows[0] : null;
  const rest = !ready ? [] : featured ? data.rows.slice(1) : data.rows;
  const go = (next) => {
    onPageChange(next);
    titleRef.current?.focus();
  };

  return (
    <div className="flex min-w-0 flex-col gap-6">
      {ready && list.stale ? <p role="status" className="rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('stale')}</p> : null}
      {featured ? <ResearchFeatured item={featured} /> : null}
      <ResearchPanel labelledBy="riset-terbaru-title" className="flex-1">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="riset-terbaru-title" ref={titleRef} tabIndex={-1} className="text-section text-ink outline-none">{featured ? t('others.title') : t('list.title')}</h2>
          <p className="text-caption text-ink-2">{t('list.lead')}</p>
        </div>

        {list.status === 'loading' ? <LoadingState embedded label={t('loading')} shape="text" rows={4} className="mt-6 min-h-[200px]" /> : null}
        {list.status === 'error' ? <ErrorState embedded className="mt-6" title={t('loadError')} message={list.errorMessage} requestId={list.error?.requestId ?? null} onRetry={list.retry} retrying={list.retrying} /> : null}
        {list.status === 'empty' && list.reason !== 'range' ? <EmptyState embedded className="mt-6" title={t(`empty.${list.reason}.title`)} description={t(`empty.${list.reason}.text`)} action={list.reason === 'filtered' ? <Button variant="secondary" onClick={onResetFilters}>{t('list.resetFilters')}</Button> : null} /> : null}
        {list.status === 'empty' && list.reason === 'range' ? <EmptyState embedded className="mt-6" title={t('range.title')} description={t('range.text', { pages: data.pageCount })} action={<Button variant="secondary" onClick={() => go(1)}>{t('range.first')}</Button>} /> : null}

        {ready && rest.length > 0 ? (
          <ul aria-label={t('list.label', { page: data.page, pages: data.pageCount })} className="mo-rows mt-6 divide-y divide-line">
            {rest.map((item) => <ResearchCard key={item.id} item={item} />)}
          </ul>
        ) : null}
        {ready && rest.length === 0 ? <p className="mt-6 text-label text-ink-2">{t('others.none')}</p> : null}

        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-line pt-4 empty:hidden">
          <p role="status" className="text-caption text-ink-2">{ready ? t('pages.status', { from: data.from, to: data.to, total: data.total, page: data.page, pages: data.pageCount }) : list.status === 'loading' ? t('pages.loading') : ''}</p>
          {(ready || list.status === 'empty') && data.pageCount > 1 ? (
            <div className="flex flex-wrap gap-3" role="group" aria-label={t('pages.group')}>
              <Button variant="secondary" disabled={!ready || data.page <= 1} onClick={() => go(data.page - 1)}>{t('pages.prev')}</Button>
              <Button variant="secondary" disabled={!ready || data.page >= data.pageCount} onClick={() => go(data.page + 1)}>{t('pages.next')}</Button>
            </div>
          ) : null}
        </div>
      </ResearchPanel>
    </div>
  );
}
