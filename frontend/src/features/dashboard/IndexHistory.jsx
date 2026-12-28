import { useState } from 'react';
import { ChoiceGroup } from '../../components/index.js';
import { formatBusinessDate } from '../../utils/dates.js';
import { CHART_RANGES, DEFAULT_RANGE_ID, rangeById, rangeFrom } from '../market/chartRanges.js';
import { formatIndexValue } from './dashboardFormat.js';
import { buildIndexLine } from './dashboardModel.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { DASHBOARD_MESSAGES } from './messages.js';

/**
 * The closing levels of the index as one line (FigCraft Beranda), over 1, 3, 6 or 12 months counted back from its newest level. The year is read once, so a range is
 * only another cut of the same levels: nothing loads when it changes. The first and last date, the highest and the lowest level are in words too.
 *
 * @param {{ closes: { date: string, close: string }[] }} props oldest first, at least one
 */
export function IndexHistory({ closes }) {
  const t = useT(DASHBOARD_MESSAGES);
  const language = useLanguage();
  const [rangeId, setRangeId] = useState(DEFAULT_RANGE_ID);
  const chart = buildIndexLine(closes, rangeFrom(rangeById(rangeId), closes[closes.length - 1].date));
  const date = (value) => formatBusinessDate(value, { language });
  const color = chart?.up ? 'gain' : 'loss';
  return (
    <div className="mt-6 flex grow flex-col gap-4">
      {chart ? (
        <figure className="m-0 flex grow flex-col text-label text-ink-2">
          <figcaption className="sr-only">
            {t('index.chart', { from: date(chart.first.date), to: date(chart.last.date), first: formatIndexValue(chart.first.value), last: formatIndexValue(chart.last.value), high: formatIndexValue(chart.high), low: formatIndexValue(chart.low) })}
          </figcaption>
          <div aria-hidden="true" className="grid grow grid-cols-[minmax(0,1fr)_auto] grid-rows-[minmax(8rem,1fr)_auto] gap-x-3 gap-y-2">
            <div className="relative"><svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 size-full overflow-visible">
              <path d={`${chart.line} L100 100 L0 100 Z`} fill={`var(--color-${color}-soft)`} opacity="0.7" />
              <path d={chart.line} fill="none" stroke={`var(--color-${color})`} strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
            </svg></div>
            {/* half a line past the chart, so each level stands beside its own height */}
            <span className="-my-2.25 flex flex-col justify-between text-right"><span>{formatIndexValue(chart.high)}</span><span>{formatIndexValue(chart.low)}</span></span>
            <p className="flex justify-between gap-4"><span>{date(chart.first.date)}</span><span>{date(chart.last.date)}</span></p>
          </div>
        </figure>
      ) : <p role="status" className="grid min-h-32 grow place-items-center text-body text-ink-2">{t('index.noHistory')}</p>}
      <ChoiceGroup hideLegend legend={t('index.range')} value={rangeId} onChange={setRangeId} options={CHART_RANGES.map(({ id }) => ({ value: id, label: t(`range.${id}`) }))} />
    </div>
  );
}
