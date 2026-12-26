import { StaleNotice } from '../../components/index.js';
import { formatBusinessDate } from '../../utils/dates.js';
import { cx } from '../../utils/cx.js';
import { formatIndexChange, formatIndexValue } from './dashboardFormat.js';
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
        <div className="mt-7 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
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
          {closeDate ? <p className="text-label text-ink-2">{t('index.close', { date: closeDate })}</p> : null}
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

/**
 * "Indeks komposit simulasi" card (FigCraft Beranda, right column), from GET /market/indices: the newest level of the index, its change
 * from the previous close, and whether the level is older than the newest stock prices (the contract's isStale).
 *
 * Not read by this app yet (docs/backend-dependencies.md DASH-06, DASH-07), so left out: the daily history and the summary of the market's day.
 *
 * @param {{ section: object }} props the state of the indices read; `section.data` is built by dashboardModel.buildIndex
 */
export function IndexCard({ section }) {
  const t = useT(DASHBOARD_MESSAGES);
  const title = section.data?.title ?? t('index.fallbackTitle');
  return (
    <Panel labelledBy="indeks-title" className="flex flex-col" busy={section.status === 'loading'}>
      <h2 id="indeks-title" className="text-section text-ink">{title}</h2>
      {section.data ? <p className="mt-1 text-label text-ink-3">{section.data.code}{t(section.data.isComposite ? 'index.composite' : 'index.other')}</p> : null}
      <SectionView section={section} loadingLabel={t('index.loading')} emptyTitle={t('index.empty')} placeholderClass="min-h-[120px]" skeleton={{ shape: 'text', rows: 2 }}>
        {(index) => <Content index={index} />}
      </SectionView>
    </Panel>
  );
}
