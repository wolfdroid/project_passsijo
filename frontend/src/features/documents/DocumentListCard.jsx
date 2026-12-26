import { useRef } from 'react';
import { Button, EmptyState, ErrorState, LoadingState, StatusBadge } from '../../components/index.js';
import { describeSectionError } from '../dashboard/dashboardModel.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { DOCUMENT_MESSAGES } from './messages.js';
import { Card } from './Card.jsx';
import { DOCUMENT_TABS } from './documentModel.js';


/**
 * The "Dokumen" card (FigCraft s24): the type tabs (Semua, Konfirmasi transaksi, Laporan bulanan), the note that every PDF page says SIMULASI, and the table of ONE page of documents with
 * Dokumen / Run / Dibuat / Status / Aksi. It draws the state of the read it is given and fetches nothing: "Unduh PDF" only calls `onDownload` for a row that is ready (status GENERATED); a
 * document that is being made or that failed says so and has no button. FigCraft also draws a row "Tersedia 1 Jan 2027" for a month that has not ended: the contract lists no such document, so
 * none is drawn (and nothing is invented). Paging is the server's.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'empty' | 'ready', reason?: 'none' | 'filtered' | 'range' | 'noAccount', error?: any, errorMessage?: string, retry?: () => void, retrying?: boolean, stale?: boolean,
 *   data: null | { rows: object[], page: number, pageCount: number, total: number, from: number, to: number } }} props.section
 * @param {number} props.page
 * @param {string | null} props.type the type filter (null = all)
 * @param {number | null} props.busyId the document being downloaded
 * @param {(page: number) => void} props.onPageChange
 * @param {(type: string | null) => void} props.onTypeChange
 * @param {(row: object) => void} props.onDownload
 */
export function DocumentListCard({ section, page, type, busyId, onPageChange, onTypeChange, onDownload }) {
  const titleRef = useRef(null);
  const t = useT(DOCUMENT_MESSAGES);
  const language = useLanguage();
  const data = section.data;
  const go = (next) => {
    onPageChange(next);
    titleRef.current?.focus();
  };
  const busy = section.status === 'loading';

  return (
    <Card labelledBy="daftar-dokumen-title">
      <h2 id="daftar-dokumen-title" ref={titleRef} tabIndex={-1} className="sr-only">{t('list.title')}</h2>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3">
        <div role="group" aria-label={t('list.types')} className="inline-flex max-w-full flex-wrap rounded-pill bg-disabled">
          {DOCUMENT_TABS.map((tab) => (tab.type === type ? (
            <span key={tab.key} aria-current="true" className="mo-fade inline-flex min-h-11 items-center rounded-pill bg-panel px-3 text-label font-bold text-ink shadow-card sm:px-4">{t(tab.key)}</span>
          ) : (
            <button key={tab.key} type="button" onClick={() => onTypeChange(tab.type)} className="mo-tint focus-ring min-h-11 rounded-pill px-3 text-label text-ink hover:bg-panel/60 sm:px-4">{t(tab.key)}</button>
          )))}
        </div>
        <p className="text-label text-ink-2">{t('list.marked')}</p>
      </div>

      {section.status === 'loading' ? <LoadingState embedded label={t('list.loading')} className="mt-6 min-h-[240px]" /> : null}
      {section.status === 'error' ? (
        <ErrorState embedded className="mt-6" title={t('list.error')} message={section.errorMessage ?? describeSectionError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying === true} />
      ) : null}
      {section.status === 'empty' && section.reason !== 'range' ? (
        <EmptyState embedded className="mt-6" title={t(`empty.${section.reason}.title`)} description={t(`empty.${section.reason}.text`)}
          action={section.reason === 'filtered' ? <Button variant="secondary" onClick={() => onTypeChange(null)}>{t('list.showAll')}</Button> : null} />
      ) : null}
      {section.status === 'empty' && section.reason === 'range' ? (
        <EmptyState embedded className="mt-6" title={t('range.title')} description={t('range.text', { pages: data?.pageCount ?? 1 })} action={<Button variant="secondary" onClick={() => go(1)}>{t('range.first')}</Button>} />
      ) : null}

      {section.status === 'ready' ? (
        <>
          {section.stale ? <p role="status" className="mt-4 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('stale')}</p> : null}
          <div role="region" aria-label={t('table.region')} tabIndex={0} className="focus-ring relative mt-6 overflow-x-auto rounded-sm">
            <table className="w-full min-w-[720px] border-collapse text-body">
              <caption className="sr-only">{t('table.caption')}</caption>
              <thead>
                <tr className="bg-bg text-label text-ink-2">
                  <th scope="col" className="rounded-l-md px-4 py-3 text-left font-normal">{t('col.document')}</th>
                  <th scope="col" className="px-4 py-3 text-left font-normal">{t('col.run')}</th>
                  <th scope="col" className="px-4 py-3 text-left font-normal">{t('col.created')}</th>
                  <th scope="col" className="px-4 py-3 text-left font-normal">{t('col.status')}</th>
                  <th scope="col" className="rounded-r-md px-4 py-3 text-right font-normal">{t('col.action')}</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((row) => (
                  <tr key={row.id} className="mo-tint border-b border-line align-middle last:border-b-0 hover:bg-primary-soft focus-within:bg-primary-soft">
                    <th scope="row" className="px-4 py-4 text-left font-normal">
                      <span className="block text-ink">{row.title}</span>
                      {row.subtitle ? <span className="block text-label text-ink-2">{row.subtitle}</span> : null}
                    </th>
                    <td className="whitespace-nowrap px-4 py-4 text-ink-2">{row.run}</td>
                    <td className="whitespace-nowrap px-4 py-4 text-ink-2">{row.created === null ? <span><span aria-hidden="true">—</span><span className="sr-only">{t('missing')}</span></span> : <time dateTime={row.createdInstant}>{row.created}</time>}</td>
                    <td className="px-4 py-4"><StatusBadge tone={row.status.tone} className="whitespace-nowrap text-label">{row.status.label}</StatusBadge></td>
                    <td className="px-4 py-3 text-right">
                      {row.canDownload ? (
                        <Button variant="link" className="min-h-11 whitespace-nowrap" disabled={busyId !== null && busyId !== row.id} loading={busyId === row.id} loadingLabel={t('downloading')} onClick={() => onDownload(row)} aria-label={t('downloadLabel', { name: `${row.title}${row.subtitle ? `, ${row.subtitle}` : ''}, ${row.run}` })}>
                          {t('download')}
                        </Button>
                      ) : <span className="text-label text-ink-2">{row.note}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <p role="status" className="text-label text-ink-2">
          {section.status === 'ready' ? t('pages.status', { from: data.from, to: data.to, total: data.total, page: data.page, pages: data.pageCount }) : busy ? t('pages.loading', { page }) : ''}
        </p>
        <div className="flex flex-wrap gap-3" role="group" aria-label={t('pages.group')}>
          <Button variant="secondary" disabled={section.status !== 'ready' || data.page <= 1} onClick={() => go(data.page - 1)}>{t('pages.prev')}</Button>
          <Button variant="secondary" disabled={section.status !== 'ready' || data.page >= data.pageCount} onClick={() => go(data.page + 1)}>{t('pages.next')}</Button>
        </div>
      </div>
    </Card>
  );
}
