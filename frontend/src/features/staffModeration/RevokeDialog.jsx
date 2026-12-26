import { useId } from 'react';
import { FormField, ModalFrame } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { maskUsername } from '../../utils/credentialMask.js';
import { Alert, AREA, DialogActions, Fact, RefusalAlert } from '../staff/StaffParts.jsx';
import { MODERATION_MESSAGES } from './messages.js';
import { durationWords, scopeWord } from './staffModerationModel.js';

/**
 * The confirmation before a restriction is revoked: it names the EXACT restriction (its number, what it stops, until when, the user) and asks for the reason (10 to 400 characters, at most 400 bytes). Revoking one restriction changes only
 * that one. The draft is held by the caller, so it survives a closed dialog after an uncertain outcome, and goes with the session. It sends nothing itself: the confirmation button only calls `onSubmit`, once per press, and is off while the
 * write is on the wire or when the restriction is no longer active or the person no longer holds the grant.
 * @param {{ restriction: object, username: string, userId: number, reason: string, onReasonChange: (reason: string) => void, allowed: boolean, submitting: boolean, problem?: string, refusal: { message: string, refreshHelps?: boolean } | null, onSubmit: () => void, onClose: () => void, onRefresh?: () => void, returnFocusId?: string }} props
 */
export function RevokeDialog({ restriction, username, userId, reason, onReasonChange, allowed, submitting, problem, refusal, onSubmit, onClose, onRefresh, returnFocusId }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  const titleId = useId();
  const descriptionId = useId();
  const id = restriction.restrictionId;
  return (
    <ModalFrame labelledBy={titleId} describedBy={descriptionId} returnFocusId={returnFocusId} onClose={onClose}>
      <h2 id={titleId} tabIndex={-1} className="text-section font-bold text-ink">{t('revoke.title', { id })}</h2>
      <p id={descriptionId} className="text-body text-ink-2">{t('revoke.text')}</p>
      {!allowed ? <Alert>{t('revoke.notAllowed')}</Alert> : null}
      <dl className="m-0 grid gap-3 sm:grid-cols-2">
        <Fact label={t('grant.user')}>{maskUsername(username)} · {t('user.id', { id: userId })}</Fact>
        <Fact label={t('grant.what')}>{scopeWord(restriction.scope, language)}</Fact>
        <Fact label={t('revoke.period')}>{durationWords(restriction, language)}</Fact>
        <Fact label={t('res.grantReason')}>{restriction.reason}</Fact>
      </dl>
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }} noValidate className="flex flex-col gap-4">
        <FormField label={t('revoke.reason')} required error={problem} hint={t('res.reasonHint')}>
          {({ invalid, ...control }) => <textarea {...control} value={reason} onChange={(event) => onReasonChange(event.target.value)} rows={4} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
        </FormField>
        <RefusalAlert refusal={refusal} onRefresh={onRefresh} refreshLabel={t('res.reload')} />
        <DialogActions onClose={onClose} confirmLabel={t('revoke.confirm', { id })} submitting={submitting} disabled={!allowed} />
      </form>
    </ModalFrame>
  );
}
