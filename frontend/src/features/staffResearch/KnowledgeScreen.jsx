import { StatusBadge } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatInstant } from '../../utils/dates.js';
import { canUseStaffResearch } from '../../utils/staffResearchPermissions.js';
import { formatCount } from '../staff/staffModel.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { CARD, LIST, ListCard, PAGE, PageTop, ReadState, Stat } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { useAssistantKnowledge } from './useStaffResearchReads.js';

function Lesson({ lesson }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  return (
    <ListCard
      icon={lesson.withheld ? 'warning' : 'smart-toy'}
      tone={lesson.withheld ? 'attention' : 'calm'}
      title={lesson.sectionTitle}
      badge={<StatusBadge tone={lesson.withheld ? 'menunggu' : 'aktif'}>{t(lesson.withheld ? 'know.held' : 'know.used')}</StatusBadge>}
      meta={[
        { icon: 'description', label: t('know.document'), value: t('know.documentOf', { title: lesson.documentTitle, version: lesson.versionNo }) },
        { icon: 'person', label: t('publisher'), value: lesson.publisher ?? t('know.noPublisher') },
        lesson.publishedAt ? { icon: 'check-circle', label: t('ver.published'), value: t('ver.publishedAt', { at: formatInstant(lesson.publishedAt, { language }) }) } : null,
      ]}
    >
      {lesson.sourceUrl ? <p className="min-w-0 break-all text-caption text-ink-2">{lesson.sourceUrl}</p> : null}
      {lesson.withheld ? <p className="text-label text-ink">{t(`know.why.${lesson.withheld}`)}</p> : null}
      {lesson.documentId ? <StaffLink to={`/staff/riset/${lesson.documentId}`}>{t('know.open')}</StaffLink> : null}
    </ListCard>
  );
}

/**
 * Pengetahuan asisten: everything the AI assistant may answer from, how much room is left, and the lessons it does not use with the reason. Read only: a lesson is added, changed or taken away through its research document.
 * @param {{ user: object | null }} props
 */
export function KnowledgeScreen({ user }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const read = useAssistantKnowledge({ enabled: canUseStaffResearch(user) });
  const ready = read.status === 'ready';
  const held = ready ? read.data.lessons.filter((lesson) => lesson.withheld) : [];
  const used = ready ? read.data.lessons.filter((lesson) => !lesson.withheld) : [];
  return (
    <div className={PAGE}>
      <PageTop title={t('know.title')} lead={t('know.lead')} back={{ to: '/staff/riset', label: t('back') }} read={ready ? read : null} />
      <ReadState read={read} loadingLabel={t('know.loading')} title={t('know.error')} />
      {ready ? (
        <>
          <section aria-label={t('know.limits')} className={`${CARD} flex flex-col gap-4`}>
            <div className="grid gap-3 sm:grid-cols-3">
              <Stat label={t('know.usedCount')} value={formatCount(used.length, language)} />
              <Stat label={t('know.heldCount')} value={formatCount(held.length, language)} tone={held.length > 0 ? 'attention' : 'none'} />
              <Stat label={t('know.room', { max: formatCount(read.data.maxChars, language) })} value={formatCount(read.data.usedChars, language)} />
            </div>
            <p className="text-label text-ink-2">{t('know.never')}</p>
            <p className="text-label text-ink-2">{t('know.sources', { hosts: read.data.trustedHosts.join(', ') })}</p>
          </section>
          {[['know.heldList', held], ['know.usedList', used]].map(([title, lessons]) => lessons.length > 0 ? (
            <section key={title} aria-label={t(title)} className="flex min-w-0 flex-col gap-3">
              <h2 className="text-sub font-bold text-ink">{t(title)}</h2>
              <ul className={LIST}>{lessons.map((lesson, index) => <Lesson key={index} lesson={lesson} />)}</ul>
            </section>
          ) : null)}
        </>
      ) : null}
    </div>
  );
}
