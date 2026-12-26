import { useId, useState } from 'react';
import { FormField, ModalFrame, TextInput } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { Alert, AREA, DialogActions, RefusalAlert } from '../staff/StaffParts.jsx';
import { OPS_MESSAGES } from './messages.js';
import { switchWord } from './staffOpsModel.js';

/**
 * The confirmation before a service is switched (FigCraft s61/s62): it names the ONE service and the ONE action that were chosen, says what the switch does, asks for the reason (10 to 400 characters) and, for "Matikan", an optional
 * end time (Jakarta time) at which the server switches the service on again. It sends nothing itself: the confirmation button only calls `onSubmit`, once per press (it is disabled while the write is on the wire). When the person
 * no longer holds a grant that allows this switch, the confirmation is off and says so.
 *
 * @param {{ serviceCode: string, action: 'ENABLE' | 'DISABLE', allowed: boolean, submitting: boolean, problems: object, refusal: object | null, onSubmit: (values: { reason: string, expiresLocal: string }) => void, onClose: () => void, returnFocusId?: string }} props
 */
export function ServiceChangeDialog({ serviceCode, action, allowed, submitting, problems, refusal, onSubmit, onClose, returnFocusId }) {
  const t = useT(OPS_MESSAGES);
  const language = useLanguage();
  const titleId = useId();
  const descriptionId = useId();
  const label = switchWord(serviceCode, action, language);
  const [reason, setReason] = useState('');
  const [expiresLocal, setExpiresLocal] = useState('');
  const submit = (event) => {
    event.preventDefault();
    onSubmit({ reason, expiresLocal });
  };
  return (
    <ModalFrame labelledBy={titleId} describedBy={descriptionId} returnFocusId={returnFocusId} onClose={onClose}>
      <h2 id={titleId} tabIndex={-1} className="text-section font-bold text-ink">{label}?</h2>
      <p id={descriptionId} className="text-body text-ink-2">{t(action === 'DISABLE' ? `effect.${serviceCode}` : 'effect.on')} {t('dialog.logged')}</p>
      {!allowed ? <Alert>{t('dialog.notAllowed')}</Alert> : null}
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField label={t('dialog.reason')} required error={problems.reason} hint={t('dialog.reasonHint')}>
          {({ invalid, ...control }) => <textarea {...control} value={reason} onChange={(event) => setReason(event.target.value)} rows={3} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
        </FormField>
        {action === 'DISABLE' ? (
          <FormField label={t('dialog.expiry')} error={problems.expiresAt} hint={t('dialog.expiryHint')}>
            {(control) => <TextInput {...control} type="datetime-local" value={expiresLocal} onChange={(event) => setExpiresLocal(event.target.value)} disabled={submitting} />}
          </FormField>
        ) : null}
        <RefusalAlert refusal={refusal} />
        <DialogActions onClose={onClose} confirmLabel={label} submitting={submitting} disabled={!allowed} />
      </form>
    </ModalFrame>
  );
}
