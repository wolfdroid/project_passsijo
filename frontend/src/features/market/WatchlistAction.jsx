import { buttonClass, Icon, IconButton } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { MarketLink } from './MarketLink.jsx';
import { MARKET_MESSAGES } from './messages.js';

/**
 * The Pantauan button of Detail saham (Batch 17b), as presentation: a star, filled when the stock is on a list (motion guide A11: it changes at once, when the server confirmed it). Its name says what a press does. It draws what the controller (features/watchlists/useWatchlistToggle) decided and calls only `onToggle`:
 *   no `watchlist` prop   the old disabled button (a screen or test without the controller); `watched` only chooses its words
 *   'unknown'             disabled "Pantauan": the lists are not read yet (or could not be), so there is no promise to make
 *   'add' / 'remove'      "Tambah ke pantauan" / "Hapus dari pantauan"; busy while a write runs (a second press is ignored by the controller anyway)
 *   'manage'              the instrument is on several lists: a link to the page where each list is its own card
 *
 * @param {object} props
 * @param {{ state: 'unknown' | 'add' | 'remove' | 'manage', busy: boolean, listName: string | null, onToggle?: () => void } | null} props.watchlist
 * @param {boolean | null} props.watched
 */
export function WatchlistAction({ watchlist, watched }) {
  const t = useT(MARKET_MESSAGES);
  if (watchlist === null || watchlist === undefined) {
    return <IconButton variant="outline" icon={watched === true ? 'watchlist-fill' : 'watchlist'} label={t(watched === true ? 'detail.unwatch' : watched === false ? 'detail.watch' : 'pantauan.title')} tip={t('detail.watchSoon')} disabled />;
  }
  if (watchlist.state === 'unknown') return <IconButton variant="outline" icon="watchlist" label={t('pantauan.title')} tip={t('detail.watchUnread')} disabled />;
  if (watchlist.state === 'manage') {
    return <MarketLink to="/app/watchlists" className={buttonClass('secondary')}><span className="mo-face"><Icon name="watchlist-fill" size={20} className="text-orange" />{t('detail.manage')}</span></MarketLink>;
  }
  if (watchlist.state === 'remove') {
    return <IconButton variant="marked" icon="watchlist-fill" busy={watchlist.busy} onClick={watchlist.onToggle} label={t(watchlist.busy ? 'detail.removing' : 'detail.unwatch')} tip={watchlist.busy ? undefined : t('detail.removeFrom', { list: watchlist.listName })} />;
  }
  return <IconButton variant="outline" icon="watchlist" busy={watchlist.busy} onClick={watchlist.onToggle} label={t(watchlist.busy ? 'detail.adding' : 'detail.watch')} />;
}
