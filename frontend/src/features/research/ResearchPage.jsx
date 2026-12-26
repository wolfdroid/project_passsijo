import { Button } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { RESEARCH_MESSAGES } from './messages.js';
import { ResearchFilters } from './ResearchFilters.jsx';
import { ResearchHero } from './ResearchHero.jsx';
import { ResearchLink } from './ResearchLink.jsx';
import { ResearchList } from './ResearchList.jsx';
import { ResearchPanel } from './ResearchPanel.jsx';

const TIPS = [1, 2, 3];

/**
 * The customer "Riset" page (FigCraft s25): the lavender banner; a slim row with the contract's two filters and "Muat ulang daftar" (the design draws none, but the address and the server have them); on the left the newest document drawn large
 * and "Riset lainnya"; on the right the AI learning assistant (a link to it, or "Segera hadir" in a build that does not offer it) and "Sebelum memakai riset". Where the design draws a summary, the contract has none: see `about` in researchModel.js. It fetches
 * nothing.
 *
 * @param {{ view: { list: object, filters: object }, assistantReady?: boolean, onApplyFilters: Function, onResetFilters: Function, onPageChange: (page: number) => void }} props
 */
export function ResearchPage({ view, assistantReady = false, onApplyFilters, onResetFilters, onPageChange }) {
  const t = useT(RESEARCH_MESSAGES);
  const { list, filters } = view;
  const reload = list.status === 'ready' || list.status === 'empty' ? <Button variant="secondary" onClick={list.retry} loading={list.retrying} loadingLabel={t('reloading')}>{t('list.reload')}</Button> : null;
  return (
    <div className="flex flex-col gap-6">
      <ResearchHero />
      <div className="rounded-card bg-panel px-5 py-5 sm:px-8">
        <ResearchFilters key={`${filters.documentType}|${filters.symbol}`} documentType={filters.documentType} symbol={filters.symbol} invalid={filters.invalid} onApply={onApplyFilters} onReset={onResetFilters} extra={reload} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,776fr)_minmax(0,480fr)]">
        <ResearchList list={list} onResetFilters={onResetFilters} onPageChange={onPageChange} />
        <div className="flex min-w-0 flex-col gap-6">
          <section aria-label={assistantReady ? t('ai.title') : `${t('ai.title')}, ${t('ai.badge').toLowerCase()}`} className="rounded-card bg-panel p-5 sm:p-8">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-section text-ink">{t('ai.title')}</h2>
              {assistantReady ? null : <span className="rounded-sm bg-disabled px-2 py-0.5 text-caption text-ink-2">{t('ai.badge')}</span>}
            </div>
            <p className="mt-3 text-body text-ink-2">{t('ai.text')}</p>
            {assistantReady ? <ResearchLink to="/app/education">{t('ai.ask')}</ResearchLink> : null}
          </section>
          <ResearchPanel labelledBy="sebelum-memakai-title" className="flex-1">
            <h2 id="sebelum-memakai-title" className="text-section text-ink">{t('tips.title')}</h2>
            <dl className="mt-6 flex flex-col gap-5">
              {TIPS.map((n) => (
                <div key={n}>
                  <dt className="text-body text-ink">{t(`tip.${n}.title`)}</dt>
                  <dd className="mt-1 text-label text-ink-2">{t(`tip.${n}.text`)}</dd>
                </div>
              ))}
            </dl>
          </ResearchPanel>
        </div>
      </div>
    </div>
  );
}
