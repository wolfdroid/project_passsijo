import { useId } from 'react';
import { Button, FormField, RequiredMark } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { decisionsFor } from '../../utils/staffModerationPermissions.js';
import { AREA, CARD, CardHead, Choice, FIELD } from '../staff/StaffParts.jsx';
import { MODERATION_MESSAGES } from './messages.js';
import { RestrictionFields } from './RestrictionFields.jsx';
import { ACTION_ICONS, DESTRUCTIVE_ACTIONS, describeDecisionEffect, reasonWord } from './staffModerationModel.js';

/**
 * The decision form of ONE revision. THE CHOICE IS EXPLICIT: nothing is selected at first, every decision says what it does to the post now, a decision that is not possible now says why (and has no active control), and the destructive ones
 * (hide, remove, restrict) have a dashed frame. The decision is always about the revision shown on this page: the page names it, and nothing here picks another one. The button only asks for a CONFIRMATION (a dialog that names the
 * exact post and revision, and what happens to the reports and the author); this form sends nothing. The draft lives in the caller (memory only).
 * @param {{ revision: object, draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, disabled: boolean, onReview: () => void }} props
 */
export function DecisionPanel({ revision, draft, onDraft, problems, disabled, onReview }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  const group = useId();
  const decisions = decisionsFor(revision);
  const open = revision.reports.filter((report) => report.status === 'OPEN' || report.status === 'REVIEWING');
  const none = decisions.every((item) => !item.available);
  return (
    <section aria-labelledby="mod-decide" className={`${CARD} flex flex-col gap-4`}>
      <CardHead icon="gavel" id="mod-decide" title={t('decide.title', { revision: revision.revisionNo })} />
      <p className="text-label text-ink-2">{none ? t(`why.${decisions[0].why}`) : t('decide.text', { revision: revision.revisionNo, post: revision.postId })}</p>
      {!none ? (
        <form noValidate className="flex flex-col gap-4" aria-label={t('decide.form')} onSubmit={(event) => { event.preventDefault(); onReview(); }}>
          <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={problems.action ? `${group}-problem` : undefined}>
            <legend className="mb-1 text-label font-bold text-ink">{t('decide.legend')}<RequiredMark /></legend>
            {decisions.map((item) => (
              <Choice key={item.action} name={group} value={item.action} checked={draft.action === item.action} disabled={disabled || !item.available} onChange={() => onDraft({ action: item.action })} icon={ACTION_ICONS[item.action]} title={t(`action.${item.action}`)} destructive={DESTRUCTIVE_ACTIONS.includes(item.action)}>
                {item.available ? <>{t(`about.${item.action}`)}<span data-effect={item.action} className="block text-ink">{describeDecisionEffect(item.action, revision, language)}</span></> : t('decide.unavailable', { why: t(`why.${item.why}`) })}
              </Choice>
            ))}
            {problems.action ? <p id={`${group}-problem`} role="alert" className="text-label text-loss">{problems.action}</p> : null}
          </fieldset>
          {draft.action === 'RESTRICT' ? <RestrictionFields draft={draft} onDraft={onDraft} problems={problems} disabled={disabled} /> : null}
          {open.length > 0 ? (
            <FormField label={t('decide.report')}>
              {({ invalid, ...control }) => (
                <select {...control} aria-invalid={invalid ? 'true' : undefined} value={draft.reportId} onChange={(event) => onDraft({ reportId: event.target.value })} disabled={disabled} className={FIELD}>
                  <option value="">{t('decide.reportAuto')}</option>
                  {open.map((report) => <option key={report.reportId} value={String(report.reportId)}>{t('ev.report', { id: report.reportId, reason: reasonWord(report.reasonCode, language) })}</option>)}
                </select>
              )}
            </FormField>
          ) : null}
          <FormField label={t('decide.reason')} required error={problems.reason} hint={t('decide.reasonHint')}>
            {({ invalid, ...control }) => <textarea {...control} value={draft.reason} onChange={(event) => onDraft({ reason: event.target.value })} rows={4} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
          </FormField>
          <Button type="submit" fullWidth disabled={disabled}>{t('decide.review')}</Button>
        </form>
      ) : null}
    </section>
  );
}
