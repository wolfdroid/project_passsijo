import { useId } from 'react';
import { Button, ErrorState, LoadingState, StockLogo } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { WATCHLIST_MESSAGES } from './messages.js';

/**
 * The picker behind "Tambah saham" (Batch 17b; FigCraft "Kelola pantauan" draws only the button, so this panel has NO FigCraft reference: it is built from the design system). It lists the
 * instruments of ONE page of GET /instruments, with "Tambah" for the ones that are not on this list and "Sudah ada" for the ones that are. The contract has no search parameter, so there
 * is no search box: the list pages. It draws what it is given and fetches nothing; "Tambah" only calls `onAdd`.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'ready', listName: string, page: number, pageCount?: number, total?: number, errorMessage?: string, retry?: () => void, retrying?: boolean,
 *   rows?: { id: number, symbol: string, name: string, note: string | null, listed: boolean }[] }} props.picker
 * @param {boolean} props.busy a write is running: every "Tambah" waits
 * @param {(instrument: { id: number, symbol: string }) => void} props.onAdd
 * @param {(page: number) => void} props.onPage
 * @param {() => void} props.onClose
 * @param {string} props.id the id the opening button points to
 */
export function InstrumentPicker({ picker, busy, onAdd, onPage, onClose, id }) {
  const titleId = useId();
  const t = useT(WATCHLIST_MESSAGES);
  const list = picker.listName;
  return (
    <section id={id} aria-labelledby={titleId} className="mo-enter mt-6 rounded-md border border-line p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 id={titleId} className="text-sub font-bold text-ink">{t('picker.title', { list })}</h3>
        <Button variant="secondary" onClick={onClose}>{t('picker.done')}</Button>
      </div>
      <p className="mt-1 text-label text-ink-2">{t('picker.noSearch')}</p>

      {picker.status === 'loading' ? <LoadingState embedded label={t('picker.loading')} className="mt-4 min-h-[160px]" /> : null}
      {picker.status === 'error' ? <ErrorState embedded className="mt-4" title={t('picker.error')} message={picker.errorMessage} onRetry={picker.retry} retrying={picker.retrying === true} /> : null}
      {picker.status === 'ready' ? (
        <>
          <ul aria-label={t('picker.list', { page: picker.page, pages: picker.pageCount })} className="mo-rows mt-4 divide-y divide-line">
            {picker.rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-2">
                <span className="flex min-w-0 items-center gap-3">
                  <StockLogo symbol={row.symbol} />
                  <span className="min-w-0">
                    <span className="block font-bold text-ink">{row.symbol}</span>
                    <span className="block text-label text-ink-2">{row.name}</span>
                    {row.note ? <span className="block text-caption text-ink-2">{row.note}</span> : null}
                  </span>
                </span>
                {row.listed ? (
                  <span className="text-label text-ink-2">{t('picker.listed')}</span>
                ) : (
                  <Button variant="secondary" disabled={busy} onClick={() => onAdd({ id: row.id, symbol: row.symbol })} aria-label={t('picker.addTo', { symbol: row.symbol, list })}>{t('picker.add')}</Button>
                )}
              </li>
            ))}
          </ul>
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
            <p role="status" className="text-label text-ink-2">{t('picker.status', { page: picker.page, pages: picker.pageCount, total: picker.total })}</p>
            <div className="flex flex-wrap gap-3" role="group" aria-label={t('picker.pages')}>
              <Button variant="secondary" disabled={picker.page <= 1} onClick={() => onPage(picker.page - 1)}>{t('picker.prev')}</Button>
              <Button variant="secondary" disabled={picker.page >= picker.pageCount} onClick={() => onPage(picker.page + 1)}>{t('picker.next')}</Button>
            </div>
          </div>
        </>
      ) : null}
    </section>
  );
}
