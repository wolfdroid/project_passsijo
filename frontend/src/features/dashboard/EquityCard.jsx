import { MoneyText, StaleNotice } from '../../components/index.js';
import { formatDateOnly } from './dashboardModel.js';
import { DashboardLink, PILL_LINK_CLASS } from './DashboardLink.jsx';
import { Missing } from './Missing.jsx';
import { Panel } from './Panel.jsx';
import { SectionView } from './SectionView.jsx';
import { useLanguage, useT } from '../../i18n/index.js';
import { DASHBOARD_MESSAGES } from './messages.js';


function Divider({ className = 'my-4' }) {
  return <hr className={`border-line ${className}`} />;
}

function CompositionRow({ swatch, label, share, amount }) {
  return (
    <li className="flex items-center gap-3 py-1 text-body">
      <span aria-hidden="true" className={`size-3 shrink-0 rounded-sm ${swatch}`} />
      <span className="min-w-0 flex-1 text-ink">{label}</span>
      <span className="w-14 text-right text-ink-2">{share ?? <Missing />}</span>
      <span className="w-40 text-right font-bold text-ink">{amount === null ? <Missing /> : <MoneyText value={amount} size="body" className="font-bold" />}</span>
    </li>
  );
}

const percentNumber = (share) => Number.parseFloat(share.replace(',', '.'));

function Content({ equity }) {
  const hasSplit = equity.cashShare !== null && equity.stockShare !== null;
  const cashWidth = hasSplit ? percentNumber(equity.cashShare) : 0;
  const t = useT(DASHBOARD_MESSAGES);
  const language = useLanguage();
  return (
    <>
      {equity.consistent ? null : (
        <p role="status" className="mt-3 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">
          {t('equity.inconsistent')}
        </p>
      )}
      {equity.valuationStale ? (
        <StaleNotice className="mt-3" asOf={equity.asOf} message={t('equity.stale')} />
      ) : null}
      {/* From 360px the Display/Amount step of MoneyText fits; below it (320px) "Rp10.494.128,00" is wider than the card, so it steps down once more. */}
      <p className="mt-1"><MoneyText value={equity.totalEquity} size="display" className="max-[359px]:text-[22px] max-[359px]:leading-8" /></p>
      {equity.valuationComplete ? null : <p className="mt-1 text-label text-ink-3">{t('equity.incomplete')}</p>}
      <p className="mt-2 flex flex-wrap items-baseline gap-x-2 text-body">
        <MoneyText value={equity.netProfitLoss} tone="auto" signed className="font-bold" />
        <span className="text-ink-2">{t('equity.netSince')}</span>
      </p>
      <p className="mt-1 text-label text-ink-3">{t('equity.noReturn')}</p>

      <h3 className="mt-6 text-body text-ink">{t('equity.composition')}</h3>
      {hasSplit ? (
        <>
          <div role="img" aria-label={t('equity.compositionLabel', { cash: equity.cashShare, stocks: equity.stockShare })} className="mo-grow mt-2 flex h-2.5 gap-1">
            <span className="rounded-pill bg-teal-deep dark:bg-nav-ink" style={{ flexGrow: cashWidth, flexBasis: 0 }} />
            <span className="rounded-pill bg-brand-teal" style={{ flexGrow: 100 - cashWidth, flexBasis: 0 }} />
          </div>
          <ul className="mt-2">
            <CompositionRow swatch="bg-teal-deep dark:bg-nav-ink" label={t('equity.cash')} share={equity.cashShare} amount={equity.cash} />
            <CompositionRow swatch="bg-brand-teal" label={t('equity.stocks')} share={equity.stockShare} amount={equity.stocks} />
          </ul>
        </>
      ) : (
        <p className="mt-2 text-body text-ink-2">{t(equity.consistent ? 'equity.noSplit' : 'equity.noSplitShort')}</p>
      )}

      <Divider />
      <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
        <div>
          <p className="text-body text-ink-2">{t('equity.buyingPower')}</p>
          <p className="mt-1 text-sub font-bold">{equity.buyingPower === null ? <Missing /> : <MoneyText value={equity.buyingPower} size="body" className="text-sub font-bold" />}</p>
        </div>
        <DashboardLink to="/app/funding">{t('equity.addFunds')}</DashboardLink>
      </div>

      <Divider className="mb-4 mt-6" />
      <dl className="flex flex-col gap-1 text-body">
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink-2">{t('equity.netContributions')}</dt>
          <dd className="font-bold text-ink"><MoneyText value={equity.netContributions} className="font-bold" /></dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink-2">{t('equity.realized')}</dt>
          <dd className="font-bold text-ink"><MoneyText value={equity.realizedProfitLoss} tone={equity.realizedProfitLoss === '0.00' ? 'default' : 'auto'} signed={equity.realizedProfitLoss !== '0.00'} className="font-bold" /></dd>
        </div>
        <div className="flex items-baseline justify-between gap-4">
          <dt className="text-ink-2">{t(equity.runArchived ? 'equity.runStarted' : 'equity.runActiveSince')}</dt>
          <dd className="font-bold text-ink">{equity.runStartedAt ? formatDateOnly(equity.runStartedAt, language) : <Missing />}</dd>
        </div>
      </dl>
    </>
  );
}

/**
 * "Total ekuitas" card (FigCraft Beranda, left column), from GET .../performance and GET .../cash. A figure the service does not give
 * (an unvalued holding makes equity null) is "Belum tersedia", never zero. "Modal bersih run" is the contract's netContributions
 * (starting cash plus money added, minus money withdrawn): the starting cash alone is not readable from any GET.
 *
 * @param {{ section: object }} props the state of the performance read; `section.data` is built by dashboardModel.buildEquity
 */
export function EquityCard({ section }) {
  const t = useT(DASHBOARD_MESSAGES);
  return (
    <Panel labelledBy="ekuitas-title" className="flex flex-col" busy={section.status === 'loading'}>
      <h2 id="ekuitas-title" className="text-body text-ink-2">{t('equity.title')}</h2>
      <SectionView section={section} loadingLabel={t('equity.loading')} emptyTitle={t('equity.empty')} placeholderClass="min-h-[520px]" skeleton={{ shape: 'figure', rows: 8 }}>
        {(equity) => <Content equity={equity} />}
      </SectionView>
      <div className="mt-8 pt-0 lg:mt-auto lg:pt-8">
        <DashboardLink to="/app/market" className={PILL_LINK_CLASS}><span className="mo-face">{t('equity.explore')}</span></DashboardLink>
      </div>
    </Panel>
  );
}
