import { useRef } from 'react';
import { Button, CellLabel, EmptyState, ErrorState, LoadingState, Reveal, StatusBadge } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { describeSectionError } from '../dashboard/dashboardModel.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { DOCUMENT_MESSAGES } from './messages.js';
import { Card } from './Card.jsx';
import { DOCUMENT_TABS } from './documentModel.js';


/**
 * The "Dokumen" card (FigCraft s24): the type tabs (Semua, Konfirmasi transaksi, Laporan bulanan), the note that every PDF page says SIMULASI, and the table of ONE page of documents with
 * Dokumen / Run / Dibuat / Status / Aksi. It draws the state of the read it is given and fetches nothing: "Unduh PDF" only calls `onDownload` for a row that is ready (status GENERATED); a
 * document that is being made or that failed says so and has no button. FigCraft also draws a row "Tersedia 1 Jan 2027" for a month that has not ended: the contract lists no such document, so
 * none is drawn (and nothing is invented). Paging is the server's. On a phone each row is stacked (roles written out, as in OrderListCard).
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
          {/* one button per tab, chosen or not: a pressed tab keeps the focus */}
          {DOCUMENT_TABS.map((tab) => {
            const selected = tab.type === type;
            return <button key={tab.key} type="button" aria-current={selected ? 'true' : undefined} onClick={selected ? undefined : () => onTypeChange(tab.type)} className={cx('mo-tint focus-ring min-h-11 rounded-pill px-3 text-label text-ink sm:px-4', selected ? 'bg-panel font-bold shadow-card' : 'hover:bg-panel/60')}>{t(tab.key)}</button>;
          })}
        </div>
        <p className="text-label text-ink-2">{t('list.marked')}</p>
      </div>

      <Reveal status={section.status}>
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
            <div role="region" aria-label={t('table.region')} tabIndex={0} className="focus-ring relative mt-6 rounded-sm md:overflow-x-auto">
              <table role="table" className="w-full border-collapse text-body max-md:block md:min-w-[720px]">
                <caption className="sr-only">{t('table.caption')}</caption>
                <thead role="rowgroup" className="max-md:sr-only">
                  <tr role="row" className="bg-bg text-label text-ink-2">
                    <th role="columnheader" scope="col" className="rounded-l-md px-4 py-3 text-left font-normal">{t('col.document')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-left font-normal">{t('col.run')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-left font-normal">{t('col.created')}</th>
                    <th role="columnheader" scope="col" className="px-4 py-3 text-left font-normal">{t('col.status')}</th>
                    <th role="columnheader" scope="col" className="rounded-r-md px-4 py-3 text-right font-normal">{t('col.action')}</th>
                  </tr>
                </thead>
                <tbody role="rowgroup" className="max-md:block">
                  {data.rows.map((row) => (
                    <tr role="row" key={row.id} className="mo-tint max-md:grid max-md:grid-cols-[minmax(0,1fr)_auto] max-md:items-start max-md:gap-x-4 max-md:gap-y-1 max-md:py-4 border-b border-line align-middle last:border-b-0 hover:bg-primary-soft focus-within:bg-primary-soft">
                      <th role="rowheader" scope="row" className="text-left font-normal max-md:-order-2 md:px-4 md:py-4">
                        <span className="block text-ink">{row.title}</span>
                        {row.subtitle ? <span className="block text-label text-ink-2">{row.subtitle}</span> : null}
                      </th>
                      <td role="cell" className="text-ink-2 md:whitespace-nowrap md:px-4 md:py-4">{row.run}</td>
                      <td role="cell" className="text-ink-2 max-md:order-1 md:whitespace-nowrap md:px-4 md:py-4"><CellLabel>{t('col.created')}</CellLabel>{row.created === null ? <span><span aria-hidden="true">—</span><span className="sr-only">{t('missing')}</span></span> : <time dateTime={row.createdInstant}>{row.created}</time>}</td>
                      <td role="cell" className="text-right max-md:-order-1 md:px-4 md:py-4 md:text-left"><StatusBadge tone={row.status.tone} className="whitespace-nowrap text-label">{row.status.label}</StatusBadge></td>
                      <td role="cell" className="text-right max-md:row-span-2 max-md:self-center md:px-4 md:py-3">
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
      </Reveal>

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
