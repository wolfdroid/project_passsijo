import { StatusBadge, Timestamp } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { RevealableUsername } from '../staff/RevealableUsername.jsx';
import { LIST } from '../staff/StaffParts.jsx';
import { AttachmentList } from './AttachmentList.jsx';
import { EvidenceCard } from './EvidenceCard.jsx';
import { MODERATION_MESSAGES } from './messages.js';
import { flagEvidence, reasonWord, reportStatusWord } from './staffModerationModel.js';

const ENTRIES = 'flex flex-col divide-y divide-line';
const ENTRY = 'flex min-w-0 flex-col gap-1 py-3 first:pt-0 last:pb-0';

/**
 * The evidence of one revision, as the server lists it: the customers' reports (who, why, what they wrote), the automated flags (the phrase of OUR list that matched, never more of the text), the decisions already made, and the attachments.
 * What a reporter wrote and the reason of a decision are drawn as plain text.
 * @param {{ revision: { postRevisionId: number, reports: object[], unreadableReports: number, flags: object[], unreadableFlags: number, actions: object[], unreadableActions: number, attachments: object[] }, download: object }} props
 */
export function RevisionEvidence({ revision, download }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  return (
    <div className={`${LIST} items-start`}>
      <EvidenceCard id="mod-reports" icon="flag" title={t('ev.reports')} count={revision.reports.length} unreadable={revision.unreadableReports}>
        {revision.reports.length > 0 ? (
          <ul className={ENTRIES}>
            {revision.reports.map((report) => (
              <li key={report.reportId} className={ENTRY}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 break-words text-label font-bold text-ink">{t('ev.report', { id: report.reportId, reason: reasonWord(report.reasonCode, language) })}</p>
                  <StatusBadge tone={report.status === 'OPEN' || report.status === 'REVIEWING' ? 'menunggu' : 'netral'}>{reportStatusWord(report.status, language)}</StatusBadge>
                </div>
                {report.detail ? <p dir="auto" className="min-w-0 whitespace-pre-wrap break-words text-body text-ink">{report.detail}</p> : <p className="text-caption text-ink-2">{t('ev.noDetail')}</p>}
                <p className="text-caption text-ink-2">{t('ev.reporter')}: {report.reporter ? <><RevealableUsername user={report.reporter} source="MODERATION_REVISION" sourceId={revision.postRevisionId} label={t('ev.reporterName', { id: report.reporter.userId })} /> ({t('user.id', { id: report.reporter.userId })})</> : t('ev.noReporter')} · <Timestamp value={report.createdAt} /></p>
              </li>
            ))}
          </ul>
        ) : null}
      </EvidenceCard>
      <EvidenceCard id="mod-flags" icon="smart-toy" title={t('ev.flags')} count={revision.flags.length} unreadable={revision.unreadableFlags}>
        {revision.flags.length > 0 ? (
          <ul className={ENTRIES}>
            {revision.flags.map((flag) => (
              <li key={flag.flagId} className={ENTRY}>
                <p className="min-w-0 break-words text-label font-bold text-ink">{reasonWord(flag.reasonCode, language)} · {flag.detectorCode}{flag.score === null ? '' : ` · ${t('ev.score', { score: flag.score })}`}</p>
                <p className="min-w-0 break-words text-caption text-ink-2">{flagEvidence(flag.evidence, language)} · <Timestamp value={flag.detectedAt} /></p>
              </li>
            ))}
          </ul>
        ) : null}
      </EvidenceCard>
      <EvidenceCard id="mod-actions" icon="gavel" title={t('ev.actions')} count={revision.actions.length} unreadable={revision.unreadableActions}>
        {revision.actions.length > 0 ? (
          <ul className={ENTRIES}>
            {revision.actions.map((action) => (
              <li key={action.actionId} className={ENTRY}>
                <p className="min-w-0 break-words text-label font-bold text-ink">{t(`done.${action.action}`)} · {t(`decider.${action.actorType}`)}{action.moderatorUsername ? ` (${action.moderatorUsername})` : ''}</p>
                <p dir="auto" className="min-w-0 whitespace-pre-wrap break-words text-body text-ink">{action.reason}</p>
                <p className="text-caption text-ink-2"><Timestamp value={action.createdAt} />{action.reportId === null ? '' : ` · ${t('ev.onReport', { id: action.reportId })}`}</p>
              </li>
            ))}
          </ul>
        ) : null}
      </EvidenceCard>
      <AttachmentList attachments={revision.attachments} download={download} />
    </div>
  );
}
