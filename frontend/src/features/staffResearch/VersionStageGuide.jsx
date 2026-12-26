import { Disclosure, Icon } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { Fact } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';

const MARK = Object.freeze({ done: 'bg-gain-soft text-gain', now: 'bg-teal-deep text-on-deep', wait: 'bg-warning-soft text-warning', blocked: 'bg-loss-soft text-loss', next: 'bg-bg text-ink-2' });

/**
 * "Tahap versi ini" (FigCraft Riset): where one version stands, in five stages, and what comes next, who can do it, what it needs and what follows. The state is said in WORDS as well as colour. It is a guide drawn from the server's data
 * (see stageGuideOf): it sends nothing, and it never says that submitting is approving or that approving is publishing.
 * @param {{ guide: ReturnType<import('./staffResearchModel.js').stageGuideOf> }} props
 */
export function VersionStageGuide({ guide }) {
  const t = useT(RESEARCH_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  return (
    <div className="flex min-w-0 flex-col gap-4" data-stage-guide>
      <p className="text-label text-ink-2">{guide.now}</p>
      <ol aria-label={t('guide.list')} className="grid gap-2 sm:grid-cols-5">
        {guide.stages.map((stage, index) => (
          <li key={stage.key} className={`flex min-w-0 items-center gap-3 rounded-md border p-2 sm:flex-col sm:gap-1 sm:text-center ${stage.state === 'now' ? 'border-teal-deep' : 'border-line'}`} aria-current={stage.state === 'now' ? 'step' : undefined}>
            <span aria-hidden="true" className={`flex size-8 shrink-0 items-center justify-center rounded-full text-label font-bold ${MARK[stage.state]}`}>{stage.state === 'done' ? <Icon name="check-circle" size={20} /> : index + 1}</span>
            <span className="min-w-0 flex-1 break-words text-label text-ink sm:flex sm:min-h-9 sm:items-center">{stage.label}</span>
            <span className="shrink-0 text-caption text-ink-2">{t(`stageState.${stage.state}`)}</span>
          </li>
        ))}
      </ol>
      <p className="min-w-0 break-words text-body text-ink"><span className="font-bold">{t('ver.next')}</span>{guide.next}</p>
      <Disclosure label={shared('details')}><dl className="m-0 flex flex-col gap-3">{['who', 'needs', 'after'].map((key) => <Fact key={key} label={t(`guide.${key}`)}>{guide[key]}</Fact>)}</dl></Disclosure>
    </div>
  );
}
