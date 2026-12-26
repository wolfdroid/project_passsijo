import { useId, useState } from 'react';
import { FormField, Icon, ModalFrame } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { Alert, AREA, DialogActions, RefusalAlert } from '../staff/StaffParts.jsx';
import { OPS_MESSAGES } from './messages.js';
import { DetailList } from './OutboxEventCard.jsx';

/**
 * The confirmation before a dead outbox event is replayed (FigCraft s75, decision on the warning of 21c): it shows the EXACT event that was chosen, the warning that the job may already have had its effect, and asks for the
 * reason (10 to 400 characters). It sends nothing itself: the confirmation button only calls `onSubmit`, once per press. When the person no longer holds a grant that allows a replay, the confirmation is off and says so.
 *
 * @param {{ event: object, allowed: boolean, submitting: boolean, problems: object, refusal: object | null, onSubmit: (values: { reason: string }) => void, onClose: () => void, onRefresh?: () => void, returnFocusId?: string }} props
 */
export function OutboxReplayDialog({ event, allowed, submitting, problems, refusal, onSubmit, onClose, onRefresh, returnFocusId }) {
  const t = useT(OPS_MESSAGES);
  const titleId = useId();
  const descriptionId = useId();
  const [reason, setReason] = useState('');
  const submit = (submitEvent) => {
    submitEvent.preventDefault();
    onSubmit({ reason });
  };
  return (
    <ModalFrame labelledBy={titleId} describedBy={descriptionId} returnFocusId={returnFocusId} onClose={onClose}>
      <h2 id={titleId} tabIndex={-1} className="text-section font-bold text-ink">{t('replay.title', { id: event.outboxEventId })}</h2>
      <div className="flex items-start gap-2 rounded-md bg-warning-soft px-4 py-3 text-body font-bold text-warning"><Icon name="warning" size={20} /><p id={descriptionId}>{t('replay.warning')}</p></div>
      <p className="text-body text-ink-2">{t('replay.text')}</p>
      <DetailList event={event} />
      {!allowed ? <Alert>{t('replay.notAllowed')}</Alert> : null}
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField label={t('dialog.reason')} required error={problems.reason} hint={t('replay.hint')}>
          {({ invalid, ...control }) => <textarea {...control} value={reason} onChange={(changeEvent) => setReason(changeEvent.target.value)} rows={3} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
        </FormField>
        <RefusalAlert refusal={refusal} onRefresh={onRefresh} refreshLabel={t('dead.reload')} />
        <DialogActions onClose={onClose} confirmLabel={t('replay', { id: event.outboxEventId })} submitting={submitting} disabled={!allowed} />
      </form>
    </ModalFrame>
  );
}
