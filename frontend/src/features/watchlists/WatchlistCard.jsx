import { useId } from 'react';
import { Button, EmptyState, MoneyText, StockLogo, Timestamp } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { WATCHLIST_MESSAGES } from './messages.js';
import { Card } from './Card.jsx';
import { InstrumentPicker } from './InstrumentPicker.jsx';
import { Missing } from './Missing.jsx';
import { WatchlistLink } from './WatchlistLink.jsx';

/**
 * ONE watchlist as a card (FigCraft "Kelola pantauan": a heading, the count, "Tambah saham", and a table of Saham / Harga terakhir / Perubahan / Aksi with "Hapus"). The name is the list's
 * own name from the server (FigCraft draws a generic "Daftar pantauan"; a user can have several lists, so each says which one it is). The price is the item's own quote ("Data lama" when stale);
 * an item has no previous close, so "Perubahan" is "belum tersedia" and no figure is made up. It draws what it is given and fetches nothing: "Hapus" and "Tambah saham" only call the callbacks.
 *
 * @param {object} props
 * @param {{ watchlistId: number, name: string, items: { id: number, symbol: string, name: string, last: string | null, observedAt: string | null, stale: boolean, suspended: string | null }[] }} props.card
 * @param {boolean} props.busy a write is running: every write button waits
 * @param {object | null} props.picker the picker of THIS list when it is open (see InstrumentPicker), else null
 * @param {() => void} props.onOpenPicker
 * @param {(item: { id: number, symbol: string }) => void} props.onRemove
 * @param {(instrument: { id: number, symbol: string }) => void} props.onAdd
 * @param {(page: number) => void} props.onPickerPage
 * @param {() => void} props.onClosePicker
 */
export function WatchlistCard({ card, busy, picker, onOpenPicker, onRemove, onAdd, onPickerPage, onClosePicker }) {
  const titleId = useId();
  const pickerId = useId();
  const count = card.items.length;
  const t = useT(WATCHLIST_MESSAGES);
  const list = card.name;
  return (
    <Card labelledBy={titleId}>
      <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="min-w-0">
          <h2 id={titleId} className="text-section text-ink">{card.name}</h2>
          <p className="text-label text-ink-2">{t('stocks', { count })}</p>
        </div>
        <Button variant="secondary" aria-expanded={picker !== null} aria-controls={picker !== null ? pickerId : undefined} aria-label={t('addStockTo', { list })} onClick={picker !== null ? onClosePicker : onOpenPicker}>
          {t('addStock')}
        </Button>
      </div>

      {count === 0 ? (
        <EmptyState embedded className="mt-6" title={t('list.emptyTitle')} description={t('list.emptyText')} />
      ) : (
        <div role="region" aria-label={t('table.region', { list })} tabIndex={0} className="focus-ring relative mt-6 overflow-x-auto rounded-sm">
          <table className="w-full sm:min-w-[560px] border-collapse text-body">
            <caption className="sr-only">{t('table.caption', { list })}</caption>
            <thead>
              <tr className="bg-bg text-label text-ink-2">
                <th scope="col" className="rounded-l-md px-2 py-3 sm:px-4 text-left font-normal">{t('col.stock')}</th>
                <th scope="col" className="px-2 py-3 sm:px-4 text-right font-normal">{t('col.last')}</th>
                <th scope="col" className="px-2 py-3 sm:px-4 text-right font-normal">{t('col.change')}</th>
                <th scope="col" className="rounded-r-md px-2 py-3 sm:px-4 text-right font-normal">{t('col.action')}</th>
              </tr>
            </thead>
            <tbody>
              {card.items.map((item) => (
                <tr key={item.id} className="mo-tint border-b border-line align-middle last:border-b-0 hover:bg-primary-soft focus-within:bg-primary-soft">
                  <th scope="row" className="px-2 py-4 sm:px-4 text-left font-normal">
                    <WatchlistLink to={`/app/market/${item.id}`} className="mo-link focus-ring -mx-1 flex min-h-11 items-center gap-3 rounded-sm px-1 text-ink no-underline">
                      <StockLogo symbol={item.symbol} className="mo-icon" />
                      <span>
                        <span className="block font-bold"><span className="mo-link-text">{item.symbol}</span></span>
                        <span className="block text-label text-ink-2 max-sm:max-w-32 max-sm:whitespace-normal">{item.name}</span>
                      </span>
                    </WatchlistLink>
                    {item.suspended ? <span className="text-caption text-ink-2">{item.suspended}</span> : null}
                  </th>
                  <td className="whitespace-nowrap px-2 py-4 sm:px-4 text-right text-ink">
                    {item.last === null ? <Missing /> : <MoneyText value={item.last} symbol={false} />}
                    {item.observedAt && item.last !== null ? <span className="sr-only">{t('at')}<Timestamp value={item.observedAt} /></span> : null}
                    {item.stale ? <span className="ml-2 text-caption text-warning">{t('stale')}</span> : null}
                  </td>
                  <td className="px-2 py-4 sm:px-4 text-right text-ink-3"><span aria-hidden="true">—</span><span className="sr-only">{t('noChange')}</span></td>
                  <td className="rounded-r-md px-2 py-3 sm:px-4 text-right">
                    <Button variant="link" disabled={busy} onClick={() => onRemove({ id: item.id, symbol: item.symbol })} aria-label={t('removeFrom', { symbol: item.symbol, list })} className="min-h-11">{t('remove')}</Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {picker !== null ? <InstrumentPicker id={pickerId} picker={picker} busy={busy} onAdd={onAdd} onPage={onPickerPage} onClose={onClosePicker} /> : null}
    </Card>
  );
}
