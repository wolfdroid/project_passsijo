import { EmptyState, MoneyText, Reveal, Timestamp } from '../../components/index.js';
import { CardState } from './CardState.jsx';
import { DeferredAction } from './DeferredAction.jsx';
import { PortfolioCard } from './PortfolioCard.jsx';
import { useT } from '../../i18n/index.js';
import { PORTFOLIO_MESSAGES } from './messages.js';


/**
 * "Mutasi kas" (FigCraft "Portofolio"): the latest cash movements of the run, each with its words, its time and its signed amount (as given). The full list is a later batch's: "Lihat semua
 * mutasi" is drawn disabled with its reason. No entry is made up; with none it says so.
 *
 * The contract has NO cash-ledger read (`GET /accounts/{id}/transfers` lists only virtual top-ups and withdrawals, which are not the "Mutasi kas" of the prototype: settlements, fees, starting cash), so from the
 * data layer the card is `unavailable` and says so (PORT-11); no entry is made up.
 *
 * @param {{ section: { status: string, data: null | { runLabel: string | null, entries: { id: number | string, title: string, occurredAt: string | null, detail: string | null, amount: string | null }[] } } }} props
 */
export function LedgerCard({ section }) {
  const t = useT(PORTFOLIO_MESSAGES);
  const ledger = section.data;
  return (
    <PortfolioCard labelledBy="mutasi-title" className="flex flex-col">
      <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
        <h2 id="mutasi-title" className="text-section text-ink">{t('ledger.title')}</h2>
        {ledger?.runLabel ? <p className="text-label text-ink-2">{ledger.runLabel}</p> : null}
      </div>
      <Reveal status={section.status}>
        {section.status !== 'ready' ? (
          <CardState section={section} loadingLabel={t('ledger.loading')} skeleton={{ shape: 'text', rows: 3 }} unavailableText={t('ledger.unavailable')} title={t('ledger.error')} />
        ) : ledger.entries.length === 0 ? (
          <EmptyState embedded className="mt-6 justify-center" title={t('ledger.empty')} description={t('ledger.emptyText')} />
        ) : (
          <ul aria-label={t('ledger.list')} className="mo-rows mt-6 flex flex-col">
            {ledger.entries.map((entry) => (
              <li key={entry.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-1 border-b border-line py-4 first:pt-0 last:border-b-0">
                <div className="min-w-0">
                  <p className="text-body text-ink">{entry.title}</p>
                  <p className="mt-0.5 text-label text-ink-2">
                    {entry.occurredAt ? <Timestamp value={entry.occurredAt} /> : t('ledger.noTime')}
                    {entry.detail ? `. ${entry.detail}` : ''}
                  </p>
                </div>
                <MoneyText value={entry.amount} signed className="shrink-0 font-bold" />
              </li>
            ))}
          </ul>
        )}
      </Reveal>
      <div className="mt-auto flex justify-end pt-6">
        <DeferredAction variant="link" reason={t('ledger.allReason')}>{t('ledger.all')}</DeferredAction>
      </div>
    </PortfolioCard>
  );
}
