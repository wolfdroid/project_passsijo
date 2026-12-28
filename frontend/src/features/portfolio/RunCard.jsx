import { Button, MoneyText, Reveal } from '../../components/index.js';
import { CardState } from './CardState.jsx';
import { DeferredAction } from './DeferredAction.jsx';
import { PortfolioCard } from './PortfolioCard.jsx';
import { useT } from '../../i18n/index.js';
import { PORTFOLIO_MESSAGES } from './messages.js';


function Row({ label, children }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 lg:flex-col">
      <dt className="text-ink-2">{label}</dt>
      <dd className="ml-auto min-w-0 text-right text-ink lg:ml-0 lg:text-left">{children}</dd>
    </div>
  );
}

function Missing() {
  const t = useT(PORTFOLIO_MESSAGES);
  return <span className="text-ink-2">{t('notAvailable')}</span>;
}

/**
 * "Run simulasi" (FigCraft "Portofolio"): the run on screen, its net contributions and the run before it, as GIVEN text and money (nothing is worked out), and "Mulai run baru". The contract gives no
 * "starting cash" for a run that is already running, so the amount is the performance's net contributions (starting cash + top-ups - withdrawals) and is labelled as that. `previous` is `undefined` while the
 * runs are not known ("Belum tersedia"), `null` when there is none ("Tidak ada"). Starting a new run resets the simulation, which belongs to a later batch: the button is drawn disabled with its reason,
 * opens no dialog and sends nothing.
 *
 * @param {{ section: { status: string, data: null | { active: string | null, capitalLabel?: string, netContributions: string | null, previous?: string | null } } }} props
 */
/**
 * @param {object} props
 * @param {object} props.section
 * @param {{ onStart: () => void, onStatus: () => void, pending: boolean, checking: boolean, note: string | null } | null} [props.runAction] "Mulai run baru", given by the page when it is switched on (VITE_ENABLE_RUN_RESET);
 *   without it the button stays disabled with its reason
 */
export function RunCard({ section, runAction = null }) {
  const t = useT(PORTFOLIO_MESSAGES);
  const run = section.data;
  return (
    <PortfolioCard labelledBy="run-title" className="flex flex-col">
      <h2 id="run-title" tabIndex={-1} className="text-section text-ink outline-none">{t('run.title')}</h2>
      <Reveal status={section.status}>
        {section.status !== 'ready' ? (
          <CardState section={section} loadingLabel={t('run.loading')} skeleton={{ shape: 'facts', rows: 3 }} unavailableText={t('run.unavailable')} title={t('run.error')} />
        ) : (
          // as many columns as amounts of this width fit: three across the page, one or two beside Mutasi kas
          <dl className="mt-6 flex flex-col gap-3 text-body lg:grid lg:grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] lg:gap-x-6 lg:gap-y-4">
            <Row label={t('run.active')}>{run.active ?? <Missing />}</Row>
            <Row label={run.capitalLabel ?? t('capital')}><MoneyText value={run.netContributions} /></Row>
            <Row label={t('run.previous')}>{run.previous === undefined ? <Missing /> : run.previous === null ? <span className="text-ink-2">{t('run.none')}</span> : run.previous}</Row>
          </dl>
        )}
      </Reveal>
      <div className="mt-auto flex flex-col gap-2 pt-8 lg:self-start">
        {runAction ? (
          <>
            <Button
              variant="secondary"
              fullWidth
              onClick={runAction.pending ? runAction.onStatus : runAction.onStart}
              aria-busy={runAction.checking ? 'true' : undefined}
              aria-describedby={runAction.note ? 'run-catatan' : undefined}
            >
              {runAction.pending ? t('run.status') : runAction.checking ? t('run.checking') : t('run.new')}
            </Button>
            {runAction.note ? <p id="run-catatan" role="status" className="text-label text-ink-2">{runAction.note}</p> : null}
          </>
        ) : (
          <DeferredAction reason={t('run.newReason')} className="w-full">{t('run.new')}</DeferredAction>
        )}
      </div>
    </PortfolioCard>
  );
}
