import { useId, useMemo, useRef, useState } from 'react';
import { EmptyState, ErrorState, Icon, LoadingState, MoneyText, Reveal } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { formatBusinessDate, formatTime } from '../../utils/dates.js';
import { describeSectionError } from '../dashboard/dashboardModel.js';
import { Card } from './Card.jsx';
import { Fact } from './Fact.jsx';
import { NUMBER_ID as NUMBER } from './format.js';
import { Missing } from './Missing.jsx';
import { PriceChange } from './PriceChange.jsx';
import { barKey, buildChart, describeBar } from './chartModel.js';
import { CANDLE_SIZES } from './chartRanges.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { MARKET_MESSAGES } from './messages.js';


const TICK = new Intl.NumberFormat('id-ID');
const yOf = (chart, price) => ((chart.axis.high - price) / (chart.axis.high - chart.axis.low)) * 100;

const KINDS = ['candle', 'line'];

/** Small pictures of the two kinds, beside their words (decorative). */
function KindIcon({ kind }) {
  return (
    <svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
      {kind === 'candle' ? (
        <>
          <path d="M4 1.5v13M12 1.5v13" />
          <rect x="2.25" y="4" width="3.5" height="6" rx="0.5" />
          <rect x="10.25" y="6" width="3.5" height="5" rx="0.5" fill="currentColor" />
        </>
      ) : (
        <path d="M1.5 12.5l4-5 3 3 6-7.5" />
      )}
    </svg>
  );
}

/**
 * One choice out of a few (the chart type, the time per candle, the range): equally wide buttons on a track; a thumb slides under the chosen one (motion guide A14: no slide when the visitor asks for
 * reduced motion). The choice is said in words (aria-pressed) and by weight, not by the thumb alone.
 */
function Switch({ label, options, value, onPick }) {
  return (
    <div role="group" aria-label={label} className="relative inline-grid auto-cols-fr grid-flow-col rounded-pill bg-disabled">
      <span
        aria-hidden="true"
        className="mo-thumb pointer-events-none absolute inset-y-0 left-0 rounded-pill bg-panel shadow-card"
        style={{ width: `${100 / options.length}%`, transform: `translateX(${options.findIndex((option) => option.id === value) * 100}%)` }}
      />
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={option.id === value}
          onClick={() => onPick(option.id)}
          className={cx('mo-tint focus-ring relative inline-flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-pill px-3 text-label sm:px-4', option.id === value ? 'font-bold text-ink' : 'text-ink-2 hover:text-ink')}
        >
          {option.icon}
          {option.icon ? <span className="max-sm:sr-only">{option.text}</span> : option.text}
        </button>
      ))}
    </div>
  );
}

const SWATCH = {
  up: 'h-3 w-2 rounded-[2px] border-[1.5px] border-gain bg-panel',
  down: 'h-3 w-2 rounded-[2px] border-[1.5px] border-loss bg-loss',
  running: 'h-3 w-2 rounded-[2px] border-[1.5px] border-dashed border-ink-2',
  close: 'h-0.5 w-4 rounded-pill',
  last: 'w-4 border-t-[1.5px] border-dashed border-ink-2',
};

/** What the marks of the chart mean: the mark itself and one word. Only the marks that are drawn. */
function Legend({ kind, chart, perMinute }) {
  const t = useT(MARKET_MESSAGES);
  const marks = [...(kind === 'line' ? ['close'] : ['up', 'down']), chart.lastY !== null && 'last', chart.summary.inProgress && 'running'].filter(Boolean);
  return (
    <ul aria-label={t('chart.legend')} className="flex flex-wrap items-center gap-x-4 gap-y-1 text-caption text-ink-2">
      {marks.map((mark) => (
        <li key={mark} className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className={cx('shrink-0', SWATCH[mark], mark === 'close' && (chart.lineUp ? 'bg-gain' : 'bg-loss'))} />
          {t(mark === 'running' && perMinute ? 'chart.mark.running.minute' : `chart.mark.${mark}`)}
        </li>
      ))}
    </ul>
  );
}

/** The closing prices as one line, with a soft area under it. The segment into a session that is still running is dashed. */
function CloseLine({ candles, up }) {
  const color = up ? 'var(--color-gain)' : 'var(--color-loss)';
  const at = (candle) => `${candle.x} ${candle.close}`;
  const running = candles.length > 1 && candles.at(-1).inProgress;
  const solid = running ? candles.slice(0, -1) : candles;
  const line = solid.map((candle, index) => `${index === 0 ? 'M' : 'L'}${at(candle)}`).join(' ');
  const area = `${candles.map((candle, index) => `${index === 0 ? 'M' : 'L'}${at(candle)}`).join(' ')} L${candles.at(-1).x} 100 L${candles[0].x} 100 Z`;
  return (
    <g>
      <path d={area} fill={up ? 'var(--color-gain-soft)' : 'var(--color-loss-soft)'} opacity="0.7" />
      {solid.length > 1 ? <path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" /> : null}
      {running ? <path d={`M${at(candles.at(-2))} L${at(candles.at(-1))}`} fill="none" stroke={color} strokeWidth="2" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" /> : null}
    </g>
  );
}

/** The same bars as a table: a real table, in a scroll region that can be reached with the keyboard. A day without a price says so; nothing is filled in. */
function BarsTable({ symbol, bars, id, entering, perMinute }) {
  const t = useT(MARKET_MESSAGES);
  const size = perMinute ? '.minute' : '';
  const language = useLanguage();
  const price = (value) => (value === null ? <Missing /> : <MoneyText value={value} symbol={false} isPrice />);
  return (
    <div role="region" id={id} aria-label={t(`bars.region${size}`, { symbol })} tabIndex={0} className={cx('focus-ring mt-4 max-h-80 overflow-auto rounded-sm', entering && 'mo-enter')}>
      <table className="w-full min-w-[640px] border-collapse whitespace-nowrap text-label">
        <caption className="sr-only">{t(`bars.caption${size}`, { symbol })}</caption>
        <thead className="sticky top-0 bg-bg text-ink-2">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-normal">{t(`bars.date${size}`)}</th>
            <th scope="col" className="px-3 py-2 text-right font-normal">{t('bars.open')}</th>
            <th scope="col" className="px-3 py-2 text-right font-normal">{t('col.high')}</th>
            <th scope="col" className="px-3 py-2 text-right font-normal">{t('col.low')}</th>
            <th scope="col" className="px-3 py-2 text-right font-normal">{t('bars.close')}</th>
            {perMinute ? null : <th scope="col" className="px-3 py-2 text-right font-normal">{t('bars.volume')}</th>}
            <th scope="col" className="px-3 py-2 text-left font-normal">{t('bars.status')}</th>
          </tr>
        </thead>
        <tbody>
          {bars.map((bar) => (
            <tr key={barKey(bar)} className="mo-tint border-b border-line last:border-b-0 hover:bg-primary-soft">
              <th scope="row" className="px-3 py-2 text-left font-normal text-ink">{perMinute ? formatTime(bar.startsAt, { language }) : formatBusinessDate(bar.sessionDate, { language })}</th>
              <td className="px-3 py-2 text-right">{price(bar.open)}</td>
              <td className="px-3 py-2 text-right">{price(bar.high)}</td>
              <td className="px-3 py-2 text-right">{price(bar.low)}</td>
              <td className="px-3 py-2 text-right">{price(bar.close)}</td>
              {perMinute ? null : <td className="px-3 py-2 text-right">{NUMBER.format(bar.volume)}</td>}
              <td className="px-3 py-2 text-left text-ink-2">{t(bar.close === null ? 'bars.noPrice' : bar.isFinal ? 'bars.final' : 'bars.running')}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The picture itself: candles over a volume strip (none for minutes: there is no volume per minute), the price axis, the dates, the last price line, and a readout of one session (with `children`, the table toggle, beside it). It can be read by pointer (hover, or a finger: a touch keeps its session after the finger lifts) and
 * by keyboard (the plot takes focus; Left and Right move between sessions, Home and End go to the first and the last, Escape clears). Drawn with SVG on a stretched viewBox
 * (so it resizes with its card) and HTML labels (so text never scales). The figures are all in text too (the summary, the readout, and the table under the toggle).
 */
function Plot({ symbol, chart, range, kind, children }) {
  const t = useT(MARKET_MESSAGES);
  const size = range.size === 'minute' ? '.minute' : '';
  const language = useLanguage();
  const long = t(`range.long.${range.id}`);
  const [active, setActive] = useState({ index: null, keyboard: false });
  const summaryId = useId();
  const count = chart.candles.length;
  const move = (index, keyboard) => setActive({ index: Math.max(0, Math.min(count - 1, index)), keyboard });
  const current = active.index === null ? null : chart.rows[active.index];
  const lastIndex = count - 1;

  const onKeyDown = (event) => {
    const at = active.index ?? lastIndex + (event.key === 'ArrowRight' ? 1 : 0);
    if (event.key === 'ArrowLeft') move(active.index === null ? lastIndex : at - 1, true);
    else if (event.key === 'ArrowRight') move(active.index === null ? lastIndex : at + 1, true);
    else if (event.key === 'Home') move(0, true);
    else if (event.key === 'End') move(lastIndex, true);
    else if (event.key === 'Escape') setActive({ index: null, keyboard: false });
    else return;
    event.preventDefault();
  };
  const onPointerMove = (event) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width > 0) move(Math.floor(((event.clientX - box.left) / box.width) * count), false);
  };

  return (
    <figure className="m-0 mt-6 flex flex-1 flex-col">
      <p id={summaryId} className="sr-only">{chart.text}</p>
      {/* prices, volume and dates are a golden rectangle together, or higher when the card beside them leaves room */}
      <div className="flex aspect-[1.618] min-h-[364px] grow flex-col">
        <div className="grid min-h-0 grow grid-cols-[minmax(0,1fr)_auto] gap-x-3">
          <div
            role="group"
            tabIndex={0}
            aria-label={t(`chart.plot${size}`, { symbol, range: long })}
            aria-describedby={summaryId}
            onKeyDown={onKeyDown}
            onPointerDown={onPointerMove}
            onPointerMove={onPointerMove}
            onPointerLeave={(event) => {
              if (event.pointerType !== 'touch') setActive((previous) => (previous.keyboard ? previous : { index: null, keyboard: false }));
            }}
            onBlur={() => setActive({ index: null, keyboard: false })}
            className="focus-ring relative touch-pan-y rounded-sm"
          >
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true" className="absolute inset-0 size-full overflow-visible">
              {chart.axis.ticks.map((tick) => (
                <line key={tick} x1="0" x2="100" y1={yOf(chart, tick)} y2={yOf(chart, tick)} stroke="var(--color-line)" strokeWidth="1" vectorEffect="non-scaling-stroke" />
              ))}
              {chart.lastY !== null ? <line x1="0" x2="100" y1={chart.lastY} y2={chart.lastY} stroke="var(--color-ink-2)" strokeWidth="1" strokeDasharray="4 3" vectorEffect="non-scaling-stroke" /> : null}
              {active.index !== null ? <line x1={chart.candles[active.index].x} x2={chart.candles[active.index].x} y1="0" y2="100" stroke="var(--color-ink-3)" strokeWidth="1" vectorEffect="non-scaling-stroke" /> : null}
              {kind === 'line' ? <CloseLine candles={chart.candles} up={chart.lineUp} /> : chart.candles.map((candle) => {
                const color = candle.up ? 'var(--color-gain)' : 'var(--color-loss)';
                const top = Math.min(candle.open, candle.close);
                const height = Math.max(Math.abs(candle.open - candle.close), 0.6);
                return (
                  <g key={candle.date}>
                    <line x1={candle.x} x2={candle.x} y1={candle.high} y2={candle.low} stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeDasharray={candle.inProgress ? '3 2' : undefined} />
                    <rect x={candle.x - candle.width / 2} y={top} width={candle.width} height={height} fill={candle.up ? 'var(--color-panel)' : color} stroke={color} strokeWidth="1.5" vectorEffect="non-scaling-stroke" strokeDasharray={candle.inProgress ? '3 2' : undefined} />
                  </g>
                );
              })}
            </svg>
            {kind === 'line' && active.index !== null ? (
              <span
                aria-hidden="true"
                className={cx('pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-panel', chart.lineUp ? 'bg-gain' : 'bg-loss')}
                style={{ left: `${chart.candles[active.index].x}%`, top: `${chart.candles[active.index].close}%` }}
              />
            ) : null}
          </div>
          <div aria-hidden="true" className="relative w-16 text-label text-ink-2">
            {chart.axis.ticks.map((tick) => (
              <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: `${yOf(chart, tick)}%` }}>{TICK.format(tick)}</span>
            ))}
            {chart.lastY !== null ? (
              <span className="absolute right-0 -translate-y-1/2 rounded-sm bg-ink px-2 py-0.5 text-caption font-bold text-panel" style={{ top: `${chart.lastY}%` }}>{TICK.format(Number(chart.lastPrice))}</span>
            ) : null}
          </div>
        </div>

        {chart.volumes.length > 0 ? <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3">
          <div aria-hidden="true" className="relative mt-3 h-[64px]">
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
              {chart.volumes.map((volume) => (
                <rect
                  key={volume.date}
                  x={volume.x - volume.width / 2}
                  y={100 - volume.height}
                  width={volume.width}
                  height={volume.height}
                  fill={volume.up ? 'var(--color-gain-soft)' : 'var(--color-loss-soft)'}
                  stroke={volume.up ? 'var(--color-gain)' : 'var(--color-loss)'}
                  strokeWidth="1"
                  vectorEffect="non-scaling-stroke"
                />
              ))}
            </svg>
          </div>
          <div className="w-16" aria-hidden="true" />
        </div> : null}
        <div aria-hidden="true" className="relative mt-2 h-5 text-label text-ink-2" style={{ marginRight: 'calc(4rem + 0.75rem)' }}>
          {chart.xLabels.map((label) => (
            <span
              key={label.index}
              className={cx('absolute top-0 whitespace-nowrap', label.index !== 0 && label.index !== count - 1 && 'hidden sm:block', label.index === 0 ? 'translate-x-0' : label.index === count - 1 ? '-translate-x-full' : '-translate-x-1/2')}
              style={{ left: `${label.index === 0 ? 0 : label.index === count - 1 ? 100 : label.x}%` }}
            >
              {label.text}
            </span>
          ))}
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6">
        <p aria-live={active.keyboard ? 'polite' : 'off'} className="flex min-h-18 flex-1 basis-64 items-center text-label text-ink-2 sm:min-h-14 xl:min-h-11">
          {current ? describeBar(current, language) : t(`chart.hint${size}`)}
        </p>
        {children}
      </div>
      <figcaption className="sr-only">{t(`chart.caption${size}`, { symbol, count: chart.summary.sessions, range: long })}</figcaption>
    </figure>
  );
}

/**
 * "Grafik harga harian" or "Grafik harga per menit" card (FigCraft "Detail saham"): the chart type switch (candles or a line of closing prices, top left), the time per candle (1 minute or 1 day) and the range switch, a candlestick chart over a volume strip, the price axis on the right, the dates below, and four
 * figures. A candle is hollow and green when the price rose in the session and filled and red when it fell (the legend shows both, with a word); a candle of a session that is still
 * running has a dashed outline. The dashed line across is the last price of the QUOTE (its own time is on the price card), not a price of any bar. The volume strip
 * has no unit: the contract does not say which. Drawn with SVG, no library (Recharts is not in the project: a decision recorded in docs/backend-dependencies.md MKT-18).
 *
 * It draws the state of the read it is given: loading (the box keeps the height it had; nothing of another range or instrument), failed (a safe sentence and its own retry),
 * empty ("no history", never a flat line), or the chart. The chart is drawn at once in its final form: a series is never drawn in or morphed between ranges (motion guide O07). The same bars are also a table under a real toggle. Nothing is generated.
 *
 * @param {object} props
 * @param {string} props.symbol
 * @param {{ status: 'loading' | 'error' | 'unavailable' | 'empty' | 'ready', data?: object[], error?: any, retry?: () => void, retrying?: boolean }} props.section the bars of the chosen size, oldest first
 * @param {string | null} props.lastPrice last price of the quote of the SAME instrument
 * @param {{ size: 'minute' | 'day', onSize: (size: string) => void, id: string, options: { id: string }[], onChange: (id: string) => void }} props.range the ranges of the chosen size
 */
export function StockChartPanel({ symbol, section, lastPrice, range }) {
  const t = useT(MARKET_MESSAGES);
  const language = useLanguage();
  const long = t(`range.long.${range.id}`);
  const perMinute = range.size === 'minute';
  const size = perMinute ? '.minute' : '';
  const [tableOpened, setTableOpened] = useState(null); // the range it was opened on (null = closed): only the opening is animated, not the same table with another range
  const body = useRef(null);
  const [held, setHeld] = useState(0); // the height of the last chart, kept while another range loads so the page below stays where it is
  const hold = () => setHeld(body.current?.offsetHeight ?? 0);
  const [kind, setKind] = useState('candle');
  const tableId = useId();
  const bars = section.status === 'ready' ? section.data : null;
  const chart = useMemo(() => (bars ? buildChart(bars, { lastPrice, language }) : null), [bars, lastPrice, language]);
  const empty = section.status === 'empty' || (section.status === 'ready' && chart === null);

  return (
    <Card labelledBy="grafik-title" className="flex flex-col">
      <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <h2 id="grafik-title" className="text-section text-ink">{t(`chart.title${size}`)}</h2>
        {chart ? <Legend kind={kind} chart={chart} perMinute={perMinute} /> : null}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3">
          <Switch label={t('chart.kind')} value={kind} onPick={setKind} options={KINDS.map((id) => ({ id, text: t(`chart.kind.${id}`), icon: <KindIcon kind={id} /> }))} />
          <Switch label={t('chart.size')} value={range.size} onPick={(id) => { hold(); range.onSize(id); }} options={CANDLE_SIZES.map((id) => ({ id, text: t(`chart.size.${id}`) }))} />
        </div>
        <Switch
          label={t('chart.range')}
          value={range.id}
          onPick={(id) => { hold(); range.onChange(id); }}
          options={range.options.map(({ id }) => ({ id, text: t(`range.${id}`) }))}
        />
      </div>

      <div ref={body} className="flex grow flex-col" style={section.status === 'loading' && held > 0 ? { minHeight: held } : undefined}>
        <Reveal status={section.status} className="flex grow flex-col">
        {section.status === 'loading' ? <LoadingState embedded label={t('chart.loading')} shape="chart" className="mt-6 h-[260px]" /> : null}
        {section.status === 'error' ? (
          <ErrorState embedded className="mt-6 min-h-[260px] justify-center" title={t('chart.error')} message={describeSectionError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying === true} />
        ) : null}
        {section.status === 'unavailable' ? (
          <ErrorState embedded className="mt-6 min-h-[260px] justify-center" title={t('chart.unavailable')} message={t('chart.unavailableText')} onRetry={section.retry} retrying={section.retrying === true} />
        ) : null}
        {empty ? (
          <EmptyState embedded className="mt-6 min-h-[260px] justify-center" title={t(`chart.empty${size}`)} description={t(`chart.emptyText${size}`, { range: long })} />
        ) : null}

        {chart ? (
          <>
            {/* by day, not by minute: a new minute must not take the focus from the plot */}
            <Plot key={`${range.id}:${chart.summary.from.slice(0, 10)}:${chart.summary.to.slice(0, 10)}`} symbol={symbol} chart={chart} range={range} kind={kind}>
              <button
                type="button"
                aria-expanded={tableOpened !== null}
                aria-controls={tableId}
                onClick={() => setTableOpened(tableOpened === null ? range.id : null)}
                className="mo-tint focus-ring inline-flex min-h-11 cursor-pointer items-center gap-1 rounded-sm text-label font-bold text-ink-2 hover:text-ink"
              >
                {t('chart.table')}
                <span className="mo-chevron"><Icon name="chevron-down" size={20} /></span>
              </button>
            </Plot>
            {tableOpened !== null ? <BarsTable symbol={symbol} bars={bars} id={tableId} entering={tableOpened === range.id} perMinute={perMinute} /> : null}

            <dl className={cx('m-0 mt-4 grid grid-cols-2 gap-x-6 gap-y-5 border-t border-line pt-5 *:first:col-span-2', perMinute ? 'sm:grid-cols-[1.618fr_1fr_1fr] sm:*:first:col-span-1' : 'sm:*:first:col-span-1 min-[87.5rem]:grid-cols-[1.618fr_1fr_1fr_1fr]')}>
              <Fact label={t('chart.changeOf', { range: long })}>
                {chart.summary.change ? <PriceChange last={chart.rows.at(-1).close} previous={chart.rows[0].open} withAmount /> : <span className="text-ink-2">{t('notAvailable')}</span>}
              </Fact>
              <Fact label={t('col.high')}><MoneyText value={chart.summary.highest} symbol={false} isPrice /></Fact>
              <Fact label={t('col.low')}><MoneyText value={chart.summary.lowest} symbol={false} isPrice /></Fact>
              {perMinute ? null : <Fact label={t('chart.avgVolume')}>{NUMBER.format(chart.summary.averageVolume)}</Fact>}
            </dl>
          </>
        ) : null}
        </Reveal>
      </div>
    </Card>
  );
}
