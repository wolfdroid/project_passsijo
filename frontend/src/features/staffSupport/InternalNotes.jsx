import { useState } from 'react';
import { Button, FormField } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { MESSAGE_MAX } from '../../utils/staffSupportContract.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { formatCount } from '../staff/staffModel.js';
import { AREA, CARD, CardHead } from '../staff/StaffParts.jsx';
import { CaseMessage } from './CaseMessage.jsx';
import { SUPPORT_MESSAGES } from './messages.js';

/**
 * "Catatan internal" (FigCraft "Hanya staf"): the INTERNAL notes of the case and, for the person who works on it, a separate form to add one. It is a different form from the reply to the customer, with its own text, its own border and its own button
 * ("Simpan catatan"): nothing typed here can go to the customer. The form opens with "Tambah catatan"; "Batal" closes it and drops the draft (only while nothing is on the wire); after a refusal or an uncertain outcome the form stays open with the draft;
 * after a CONFIRMED save the text is cleared and the form closes. The text lives only here, in memory.
 *
 * @param {{ notes: object[], canAdd: boolean, submitting: boolean, busy: boolean, problems: { body?: string, scope?: string | null }, onSubmit: (input: { body: string, visibility: string }) => Promise<string> }} props
 */
export function InternalNotes({ notes, canAdd, submitting, busy, problems, onSubmit }) {
  const t = useT(SUPPORT_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  const language = useLanguage();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState('');
  const mine = problems.scope === 'INTERNAL' ? problems : {};
  const submit = async (event) => {
    event.preventDefault();
    const outcome = await onSubmit({ body, visibility: 'INTERNAL' });
    if (outcome === 'success') {
      setBody('');
      setOpen(false);
    }
  };
  const cancel = () => {
    if (submitting) return;
    setBody('');
    setOpen(false);
  };
  return (
    <section aria-labelledby="staff-support-internal" className={`${CARD} flex flex-col gap-3`}>
      <CardHead icon="lock" tone="attention" id="staff-support-internal" title={t('notes')}><span className="rounded-pill bg-warning-soft px-3 py-1 text-caption font-bold text-warning">{t('staffOnly')}</span></CardHead>
      {notes.length === 0 ? <p className="text-label text-ink-2">{t('noNotes')}</p> : <><p className="text-label text-ink-2">{t('hidden')}</p><ul className="flex flex-col gap-3">{notes.map((message) => <CaseMessage key={message.messageId} message={message} />)}</ul></>}
      {canAdd && !open ? <Button variant="secondary" fullWidth onClick={() => setOpen(true)} disabled={busy}>{t('addNote')}</Button> : null}
      {canAdd && open ? (
        <form onSubmit={submit} noValidate aria-label={t('newNote')} className="flex flex-col gap-3">
          <p data-visibility-notice="internal" className="rounded-md border-2 border-dashed border-warning bg-warning-soft px-3 py-2 text-label font-bold text-warning">{t('noteText')}</p>
          <FormField label={t('newNote')} required error={mine.body} hint={t('limit', { max: formatCount(MESSAGE_MAX, language) })}>
            {({ invalid, ...control }) => <textarea {...control} value={body} onChange={(event) => setBody(event.target.value)} rows={3} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
          </FormField>
          <div className="grid grid-cols-2 gap-3">
            <Button variant="secondary" onClick={cancel} disabled={submitting}>{shared('cancel')}</Button>
            <Button type="submit" loading={submitting} loadingLabel={t('saving')} disabled={busy && !submitting}>{t('saveNote')}</Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
