import { useEffect, useRef, useState } from 'react';
import { Icon, MoneyText, StockLogo, Timestamp } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { MarketLink } from './MarketLink.jsx';
import { Missing } from './Missing.jsx';
import { MARKET_MESSAGES } from './messages.js';
import { useT } from '../../i18n/index.js';

const RUN_SPEED = 40; // px per second

function Items({ data, copy = false }) {
  const t = useT(MARKET_MESSAGES);
  return (
    <>
      {data.items.map((item) => (
        <li key={item.id} className="shrink-0 border-l border-line">
          <MarketLink to={`/app/market/${item.id}`} tabIndex={copy ? -1 : undefined} className="mo-link mo-tint focus-ring flex min-h-11 items-center gap-2 whitespace-nowrap rounded-sm px-4 text-ink no-underline hover:bg-primary-soft">
            <StockLogo symbol={item.symbol} size="sm" className="mo-icon" />
            <span className="font-bold">{item.symbol}</span>
            <span className="text-ink-2">{item.last === null ? <Missing /> : <MoneyText value={item.last} symbol={false} />}</span>
            {item.observedAt && item.last !== null ? <span className="sr-only">{t('per')} <Timestamp value={item.observedAt} /></span> : null}
            <span className="text-ink-3"><span aria-hidden="true">—</span><span className="sr-only">{t('change.none')}</span></span>
            {item.stale ? <span className="text-caption text-warning">{t('stale')}</span> : null}
            {item.suspended ? <span className="text-caption text-ink-2">{item.suspended}</span> : null}
          </MarketLink>
        </li>
      ))}
      {data.more > 0 ? <li className="shrink-0 border-l border-line px-4 text-ink-2">{t('pantauan.more', { count: data.more })}</li> : null}
    </>
  );
}

/**
 * The watched stocks in one line. When the line is wider than its box it runs to the left without end: a second copy, unseen by a screen reader and by the Tab key, follows the
 * first one so there is no gap. It stands still under the pointer, on keyboard focus and with the button beside it (WCAG 2.2.2). With reduced motion, or when everything fits,
 * there is one line that can be scrolled by hand (motion.css, .mo-run).
 */
function RunningList({ data }) {
  const t = useT(MARKET_MESSAGES);
  const box = useRef(null);
  const line = useRef(null);
  const [width, setWidth] = useState(0); // of one line that does not fit; 0 when it fits
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    if (typeof ResizeObserver === 'undefined') return undefined;
    const [outer, inner] = [box.current, line.current]; // the refs are emptied before the clean-up below, and one last report can come in between
    const observer = new ResizeObserver(() => {
      const wide = inner.offsetWidth;
      setWidth(wide > outer.clientWidth ? wide : 0);
    });
    observer.observe(outer);
    observer.observe(inner);
    return () => observer.disconnect();
  }, []);
  const runs = width > 0;
  return (
    <div className="order-last flex min-w-0 basis-full items-center gap-2 md:order-none md:flex-1 md:basis-0">
      {/* The place a keyboard user scrolled to is forgotten when the focus leaves, so the line runs from its start again. */}
      <div ref={box} data-paused={paused} onBlur={(event) => { event.currentTarget.scrollLeft = 0; }} className={cx('relative min-w-0 flex-1 overflow-x-auto', runs && 'mo-run-box')}>
        <div className={cx('flex w-max', runs && 'mo-run')} style={runs ? { '--run-time': `${Math.round(width / RUN_SPEED)}s` } : undefined}>
          <ul ref={line} aria-label={t('pantauan.list')} className="flex items-center"><Items data={data} /></ul>
          {runs ? <ul aria-hidden="true" className="mo-run-copy items-center"><Items data={data} copy /></ul> : null}
        </div>
      </div>
      {runs ? (
        <button type="button" aria-label={t(paused ? 'pantauan.run' : 'pantauan.pause')} title={t(paused ? 'pantauan.run' : 'pantauan.pause')} onClick={() => setPaused(!paused)} className="mo-run-copy mo-tint focus-ring size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink-2 hover:bg-bg hover:text-ink">
          <Icon key={String(paused)} name={paused ? 'play' : 'pause'} size={20} className="mo-fade" />
        </button>
      ) : null}
    </div>
  );
}

/**
 * The "Pantauan" strip under the simulation banner (FigCraft "Pasar", "Beranda", "Kelola pantauan": a label, the watched instruments each with its last price and change, and
 * "Kelola pantauan" at the right). It draws the state of the one read it is given:
 *
 *   loading   "Memuat pantauan…" (the strip keeps its height)
 *   error     a safe sentence and one "Coba lagi" (the server's own text is never shown)
 *   empty     "Belum ada saham di pantauan." (nothing is invented to fill it)
 *   ready     each instrument as a link to ITS detail, with the price of ITS OWN quote and "Data lama" when that quote is stale
 *
 * The change is "—" with "Perubahan belum tersedia" for a screen reader: an item of the watchlist has no previous close, and a change is never taken from anywhere else (the
 * rules of utils/priceChange.js and features/market/sessionReference.js). The list is `relative` on purpose: the screen-reader-only texts inside are absolutely positioned, and a
 * scroll container that is not positioned does not clip them (they widened the whole page at 768, 390 and 320 px). It never writes: "Kelola pantauan" only goes to the page of that name.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'empty' | 'ready', data: null | { items: { id: number, symbol: string, name: string, last: string | null, observedAt: string | null, stale: boolean, suspended: string | null }[], more: number },
 *   error?: any, retry?: () => void, retrying?: boolean }} props.section
 * @param {string} props.frameClass the width and padding of the page frame (the layout's)
 */
export function PantauanStrip({ section, frameClass }) {
  const t = useT(MARKET_MESSAGES);
  const stateClass = 'flex min-h-11 min-w-0 flex-1 items-center text-ink-3';
  return (
    <section aria-label={t('pantauan.title')} className="border-b border-line bg-panel">
      <div className={cx(frameClass, 'flex flex-wrap items-center gap-x-4 gap-y-1 py-2 text-label')}>
        <span className="text-ink">{t('pantauan.title')}</span>

        {section.status === 'loading' ? <p role="status" className={stateClass}>{t('pantauan.loading')}</p> : null}
        {section.status === 'error' ? (
          <div className={cx(stateClass, 'flex-wrap gap-x-3')}>
            <span role="status">{t('pantauan.error')}</span>
            <button type="button" onClick={section.retry} disabled={section.retrying === true} className="mo-ulink focus-ring inline-flex min-h-11 items-center rounded-sm font-bold text-ink underline disabled:cursor-wait disabled:text-ink-3">
              {t('retry')}
            </button>
          </div>
        ) : null}
        {section.status === 'empty' ? <p className={stateClass}>{t('pantauan.empty')}</p> : null}
        {section.status === 'ready' ? (
          <RunningList data={section.data} />
        ) : null}

        <MarketLink to="/app/watchlists" className="mo-ulink focus-ring ml-auto inline-flex min-h-11 items-center rounded-sm font-bold text-ink underline">
          {t('pantauan.manage')}
        </MarketLink>
      </div>
    </section>
  );
}
