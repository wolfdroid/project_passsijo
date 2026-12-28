import { DetailRow, MoneyText, StaleNotice } from '../../components/index.js';
import { formatBusinessDate } from '../../utils/dates.js';
import { cx } from '../../utils/cx.js';
import { formatIndexChange, formatIndexValue } from './dashboardFormat.js';
import { IndexHistory } from './IndexHistory.jsx';
import { Panel } from './Panel.jsx';
import { SectionView } from './SectionView.jsx';
import { useLanguage, useT } from '../../i18n/index.js';
import { DASHBOARD_MESSAGES } from './messages.js';


function Triangle({ direction }) {
  if (direction === 'flat') return <span aria-hidden="true">—</span>;
  const points = direction === 'up' ? '0,8 5,0 10,8' : '0,0 10,0 5,8';
  return (
    <svg width="10" height="8" viewBox="0 0 10 8" aria-hidden="true" className="self-center"><polygon points={points} fill="currentColor" /></svg>
  );
}

function Content({ index }) {
  const direction = index.change === null || index.change === 0 ? 'flat' : index.change > 0 ? 'up' : 'down';
  const tone = { up: 'text-gain', down: 'text-loss', flat: 'text-ink' }[direction];
  const t = useT(DASHBOARD_MESSAGES);
  const language = useLanguage();
  const closeDate = index.sessionDate ? formatBusinessDate(index.sessionDate, { language }) : null;
  return (
    <>
      {index.close === null ? (
        <p className="mt-7 text-body text-ink-2">{t('index.noLevel')}</p>
      ) : (
        <div className="mt-6">
          <p className="flex flex-wrap items-baseline gap-x-3">
            <span className="text-page font-bold text-ink">{formatIndexValue(index.close)}</span>
            {index.change === null ? (
              <span className="text-sub text-ink-2">{t('index.noChange')}</span>
            ) : (
              <span className={cx('inline-flex items-baseline gap-1 text-sub', tone)}>
                <Triangle direction={direction} />
                <span className="sr-only">{t(`dir.${direction}`)} </span>
                {formatIndexChange(index.change)} ({formatIndexChange(index.percent, { percent: true })})
              </span>
            )}
          </p>
          {closeDate ? <p className="mt-1 text-label text-ink-2">{t('index.close', { date: closeDate })}</p> : null}
        </div>
      )}

      {index.isStale ? (
        <StaleNotice
          className="mt-6 py-4"
          message={t('index.stale', { date: closeDate ?? t('index.lastClose') })}
        />
      ) : null}
    </>
  );
}

const COUNT = new Intl.NumberFormat('id-ID');
const MOVES = [['advancers', 'text-gain'], ['decliners', 'text-loss'], ['unchanged', 'text-ink']];

/** The market's day: how many stocks rose, fell or stayed, and what was traded. */
function Summary({ summary }) {
  const t = useT(DASHBOARD_MESSAGES);
  return (
    <div className="mt-6 flex grow flex-col border-t border-line pt-5 md:border-t-0 md:pt-0">
      <dl className="grid grid-cols-3 gap-2 text-center">
        {MOVES.map(([name, tone]) => (
          <div key={name} className="flex flex-col rounded-md bg-bg px-1 py-3">
            <dt className="text-caption text-ink-2">{t(`summary.${name}`)}</dt>
            <dd className={cx('order-first text-sub font-bold', tone)}>{COUNT.format(summary[name])}</dd>
          </div>
        ))}
      </dl>
      <dl className="mt-2 grid grow auto-rows-fr divide-y divide-line text-label *:content-center *:py-2">
        <DetailRow label={t('summary.value')}><MoneyText value={summary.value} isPrice /></DetailRow>
        <DetailRow label={t('summary.volume')}>{t('summary.shares', { count: COUNT.format(summary.volume) })}</DetailRow>
        <DetailRow label={t('summary.frequency')}>{t('summary.trades', { count: COUNT.format(summary.frequency) })}</DetailRow>
      </dl>
    </div>
  );
}

/**
 * "Indeks komposit simulasi" card (FigCraft Beranda, right column), from GET /market/indices: the newest level of the index, its change
 * from the previous close, and whether the level is older than the newest stock prices (the contract's isStale). Under it its daily history (DASH-06) and the
 * summary of the market's day (DASH-07), each a read of its own that loads and fails on its own; a day without prices has no summary, and nothing is drawn for it.
 *
 * @param {{ section: object, history: object, summary: object }} props the states of the three reads; `section.data` is built by dashboardModel.buildIndex
 */
export function IndexCard({ section, history, summary }) {
  const t = useT(DASHBOARD_MESSAGES);
  const title = section.data?.title ?? t('index.fallbackTitle');
  return (
    <Panel labelledBy="indeks-title" className="flex flex-col" busy={section.status === 'loading'}>
      <h2 id="indeks-title" className="text-section text-ink">{title}</h2>
      {section.data ? <p className="mt-1 text-label text-ink-3">{section.data.code}{t(section.data.isComposite ? 'index.composite' : 'index.other')}</p> : null}
      <SectionView section={section} loadingLabel={t('index.loading')} emptyTitle={t('index.empty')} placeholderClass="min-h-[120px]" skeleton={{ shape: 'text', rows: 2 }}>
        {(index) => <Content index={index} />}
      </SectionView>
      {/* golden columns, but the narrow one never less than the longest amount beside its label */}
      <div className="grid grow md:grid-cols-[minmax(0,1.618fr)_minmax(16rem,1fr)] md:gap-x-8">
        {section.data === null || history.status === 'empty' ? null : <SectionView section={history} loadingLabel={t('index.historyLoading')} placeholderClass="min-h-[240px]" skeleton={{ shape: 'chart' }}>{(closes) => <IndexHistory closes={closes} />}</SectionView>}
        {summary.status === 'empty' ? null : <SectionView section={summary} loadingLabel={t('summary.loading')} placeholderClass="min-h-[180px]" skeleton={{ shape: 'text', rows: 3 }}>{(data) => <Summary summary={data} />}</SectionView>}
      </div>
    </Panel>
  );
}
