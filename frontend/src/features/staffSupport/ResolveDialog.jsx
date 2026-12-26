import { useId } from 'react';
import { FormField, ModalFrame } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { MESSAGE_MAX, NOTE_MIN } from '../../utils/staffSupportContract.js';
import { formatCount } from '../staff/staffModel.js';
import { Alert, AREA, DialogActions, RefusalAlert } from '../staff/StaffParts.jsx';
import { SUPPORT_MESSAGES } from './messages.js';

/**
 * The confirmation before a case is resolved: it names the case, says that the note is sent to the CUSTOMER as a message they can read and that the case is closed to replies, and asks for the note (NOTE_MIN to MESSAGE_MAX of the contract). The draft is held by the
 * caller (`note`, `onNoteChange`), so it survives a closed dialog after an uncertain outcome, and is dropped with the session. It sends nothing itself: the confirmation button only calls `onSubmit`, once per press, and is off while the write
 * is on the wire or when the person no longer works on the case.
 *
 * @param {{ caseNumber: string, note: string, onNoteChange: (note: string) => void, allowed: boolean, submitting: boolean, problem?: string, refusal: { message: string, refreshHelps?: boolean } | null, onSubmit: () => void, onClose: () => void, onRefresh?: () => void, returnFocusId?: string }} props
 */
export function ResolveDialog({ caseNumber, note, onNoteChange, allowed, submitting, problem, refusal, onSubmit, onClose, onRefresh, returnFocusId }) {
  const t = useT(SUPPORT_MESSAGES);
  const language = useLanguage();
  const titleId = useId();
  const descriptionId = useId();
  const submit = (event) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <ModalFrame labelledBy={titleId} describedBy={descriptionId} returnFocusId={returnFocusId} onClose={onClose}>
      <h2 id={titleId} tabIndex={-1} className="text-section font-bold text-ink">{t('resolve.title', { number: caseNumber })}</h2>
      <p id={descriptionId} className="text-body text-ink-2">{t('resolve.text')}</p>
      {!allowed ? <Alert>{t('resolve.notAllowed')}</Alert> : null}
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField label={t('resolve.label')} required error={problem} hint={t('resolve.hint', { min: NOTE_MIN, max: formatCount(MESSAGE_MAX, language) })}>
          {({ invalid, ...control }) => <textarea {...control} value={note} onChange={(event) => onNoteChange(event.target.value)} rows={4} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
        </FormField>
        <RefusalAlert refusal={refusal} onRefresh={onRefresh} refreshLabel={t('reload')} />
        <DialogActions onClose={onClose} confirmLabel={t('resolve.confirm')} submitting={submitting} disabled={!allowed} />
      </form>
    </ModalFrame>
  );
}
