import { EmptyState, ErrorState, LoadingState, Reveal } from '../../components/index.js';
import { formatBusinessDate } from '../../utils/dates.js';
import { computeLevelChange } from '../../utils/priceChange.js';
import { cx } from '../../utils/cx.js';
import { DIRECTION_TONE_CLASS } from '../../components/atoms/direction.js';
import { describeSectionError } from '../dashboard/dashboardModel.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { MARKET_MESSAGES } from './messages.js';


const INDEX_FORMAT = new Intl.NumberFormat('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MINUS = '\u2212';

function Triangle({ direction }) {
  if (direction === 'flat') return <span aria-hidden="true">—</span>;
  const points = direction === 'up' ? '0,8 5,0 10,8' : '0,0 10,0 5,8';
  return <svg width="10" height="8" viewBox="0 0 10 8" aria-hidden="true" className="self-center"><polygon points={points} fill="currentColor" /></svg>;
}

function signed(number) {
  const text = INDEX_FORMAT.format(Math.abs(number));
  return number > 0 ? `+${text}` : number < 0 ? `${MINUS}${text}` : text;
}

/**
 * The index cards (FigCraft "Pasar": name and code, level, change and percent, and the date of the close with "data belum diperbarui" when the level is
 * older than the newest prices). It draws as many cards as the service lists (the contract gives the newest level of each index). A change is computed only from
 * two levels the contract gives (utils/priceChange.js); without them it says so. While the read is loading, failed or empty it says that, in one panel.
 *
 * @param {{ section: { status: 'loading' | 'error' | 'empty' | 'ready', data: { indices: { code: string, name: string, close: string | null, previousClose: string | null, sessionDate: string | null, isStale: boolean }[] } | null, error?: any, retry?: () => void, retrying?: boolean } }} props
 */
export function IndexSummaryCards({ section }) {
  return <Reveal status={section.status}><Cards section={section} /></Reveal>;
}

function Cards({ section }) {
  const t = useT(MARKET_MESSAGES);
  const language = useLanguage();
  if (section.status !== 'ready') {
    return (
      <section aria-label={t('index.label')} className="rounded-card bg-panel p-5 sm:px-8 sm:py-6">
        {section.status === 'loading' ? <LoadingState embedded label={t('index.loading')} shape="text" rows={1} className="min-h-24" /> : null}
        {section.status === 'error' ? (
          <ErrorState embedded title={t('index.error')} message={describeSectionError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying === true} />
        ) : null}
        {section.status === 'empty' ? <EmptyState embedded title={t('index.empty')} /> : null}
      </section>
    );
  }
  const { indices } = section.data;
  return (
    <section aria-label={t('index.label')}>
      <ul className="grid gap-6 [grid-template-columns:repeat(auto-fit,minmax(min(100%,300px),1fr))]">
        {indices.map((index) => {
          const change = computeLevelChange(index.close, index.previousClose);
          const date = index.sessionDate ? formatBusinessDate(index.sessionDate, { language }) : null;
          return (
            <li key={index.code} className="flex min-w-0 flex-wrap items-center justify-between gap-x-8 gap-y-3 rounded-card bg-panel p-5 sm:px-8 sm:py-6">
              <div className="min-w-0">
                <h2 className="text-body font-normal text-ink-2">{index.name} ({index.code})</h2>
                {index.close === null ? (
                  <p className="mt-2 text-body text-ink-2">{t('index.noLevel')}</p>
                ) : (
                  <p className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <span className="text-section font-bold text-ink">{INDEX_FORMAT.format(Number(index.close))}</span>
                    {change ? (
                      <span className={cx('inline-flex items-baseline gap-1 text-label font-bold', DIRECTION_TONE_CLASS[change.direction])}>
                        <Triangle direction={change.direction} />
                        <span className="sr-only">{t(`dir.${change.direction}`)} </span>
                        {signed(change.change)} ({change.percent})
                      </span>
                    ) : (
                      <span className="text-label text-ink-2">{t('change.none')}</span>
                    )}
                  </p>
                )}
              </div>
              {date ? <p className={cx('text-label', index.isStale ? 'text-warning' : 'text-ink-2')}>{t('index.close', { date })}{index.isStale ? t('index.stale') : ''}</p> : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
