import { Button, Disclosure, StatusBadge } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatInstant } from '../../utils/dates.js';
import { canEditVersion, workflowStepsFor } from '../../utils/staffResearchPermissions.js';
import { CARD, CardHead, FactRows, MetaLine, Quote } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { stageGuideOf, VERSION_STATUS_TONES, versionStatusWord } from './staffResearchModel.js';
import { VersionEvents } from './VersionEvents.jsx';
import { VersionFilePanel } from './VersionFilePanel.jsx';

/**
 * One version of a document, as the server lists it: its state and what comes next, the PDF and its scan state, the steps this person can take NOW, and (one press away) the authors, the lessons of the assistant, the trading ideas (read only: this app does not edit them)
 * and the workflow history with who did each step. A step that exists but is not available says why (four eyes, a file that is not CLEAN, a schedule); the server stays the judge. Nothing is sent from here: the buttons call the functions the page gives.
 * @param {{ version: object, user: object | null, now?: number, onStep: (action: string) => void, onEdit: () => void, onDownload: () => void, onCheckFile: () => void, downloading: boolean, checking: boolean, checked: object | null, disabled: boolean }} props
 */
export function VersionCard({ version, user, now, onStep, onEdit, onDownload, onCheckFile, downloading, checking, checked, disabled }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const steps = workflowStepsFor(version, user, now);
  const next = stageGuideOf(version, user, { steps }, language)?.next ?? null;
  const at = (value) => formatInstant(value, { language });
  return (
    <li className={`${CARD} flex flex-col gap-4`} aria-label={t('ver.one', { version: version.versionNo })}>
      <CardHead icon="description" title={t('ver.one', { version: version.versionNo })} level="h3"><StatusBadge tone={VERSION_STATUS_TONES[version.status] ?? 'netral'}>{versionStatusWord(version.status, language)}</StatusBadge></CardHead>
      <MetaLine
        items={[
          { icon: 'schedule', label: t('created'), value: at(version.createdAt) },
          version.reportingPeriod ? { icon: 'category', label: t('ver.period'), value: t('ver.periodOf', { period: version.reportingPeriod }) } : null,
          version.publishedAt ? { icon: 'check-circle', label: t('ver.published'), value: t('ver.publishedAt', { at: at(version.publishedAt) }) } : null,
          version.scheduledPublishAt ? { icon: 'schedule', label: t('ver.scheduled'), value: t('ver.scheduledAt', { at: at(version.scheduledPublishAt) }) } : null,
        ]}
      />
      {next ? <p className="min-w-0 break-words text-body text-ink"><span className="font-bold">{t('ver.next')}</span>{next}</p> : null}
      <VersionFilePanel version={version} file={checked ?? version.file} onCheck={onCheckFile} onDownload={onDownload} checking={checking} downloading={downloading} disabled={disabled} />
      {steps.length > 0 || canEditVersion(version) ? (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="grid gap-2 sm:flex sm:flex-wrap">
            {canEditVersion(version) ? <Button variant="secondary" onClick={onEdit} disabled={disabled} className="sm:min-w-44">{t('ver.edit', { version: version.versionNo })}</Button> : null}
            {steps.filter((step) => step.available).map((step) => <Button key={step.action} variant={['withdraw', 'requestChanges'].includes(step.action) ? 'secondary' : 'primary'} onClick={() => onStep(step.action)} disabled={disabled} className="sm:min-w-44">{t(`step.${step.action}`)}…</Button>)}
          </div>
          {steps.filter((step) => !step.available).map((step) => <p key={step.action} className="min-w-0 break-words text-caption text-ink-2">{t('step.unavailable', { step: t(`step.${step.action}`), why: t(`why.${step.why}`) })}</p>)}
        </div>
      ) : null}
      <div className="border-t border-line pt-1">
        <Disclosure label={t('ver.authors', { count: version.authors.length })}>
          <ul className="flex flex-col gap-2">
            {version.authors.map((author) => <li key={author.authorId} className="min-w-0 break-words text-label text-ink">{author.displayName} · {t(`authorRole.${author.role}`)}<span className="block text-caption text-ink-2">{t('ver.disclosure', { text: author.conflictDisclosure })}</span></li>)}
          </ul>
        </Disclosure>
        {version.lessons.length > 0 ? (
          <Disclosure label={t('ver.lessons', { count: version.lessons.length })}>
            {version.lessons.map((lesson, index) => <Quote key={index} label={lesson.title}>{lesson.body}</Quote>)}
          </Disclosure>
        ) : null}
        {version.tradingIdeas.length > 0 ? (
          <Disclosure label={t('ver.ideas', { count: version.tradingIdeas.length })}>
            <FactRows rows={version.tradingIdeas.map((idea) => ({ label: idea.symbol, value: `${t(idea.direction === 'BUY' ? 'ver.buy' : 'ver.sell')} · ${idea.investmentHorizon}` }))} />
          </Disclosure>
        ) : null}
        <Disclosure label={t('ver.history', { count: version.events.length })}>
          <VersionEvents events={version.events} />
          {version.sha256 ? <p className="min-w-0 break-all text-caption text-ink-2">{t('pdf.hash')}: {version.sha256}</p> : null}
        </Disclosure>
      </div>
    </li>
  );
}
