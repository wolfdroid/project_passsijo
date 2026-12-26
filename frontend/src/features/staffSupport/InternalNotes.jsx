import { useState } from 'react';
import { Button, FormField } from '../../components/index.js';
import { MESSAGE_MAX } from '../../utils/staffSupportContract.js';
import { CaseMessage } from './CaseMessage.jsx';
import { INTERNAL_NOTE_TEXT } from './staffSupportModel.js';

const AREA = 'mo-tint w-full rounded-md border-2 border-dashed border-warning bg-panel px-4 py-3 text-body text-ink focus-box min-h-24 resize-y disabled:cursor-not-allowed disabled:bg-disabled disabled:text-ink-3';

/**
 * "Catatan internal" (FigCraft "Hanya staf"): the INTERNAL notes of the case and, for the person who works on it, a separate form to add one. It is a different form from the reply to the customer, with its own text, its own border and its own button
 * ("Simpan catatan"): nothing typed here can go to the customer. The form opens with "Tambah catatan"; "Batal" closes it and drops the draft (only while nothing is on the wire); after a refusal or an uncertain outcome the form stays open with the draft;
 * after a CONFIRMED save the text is cleared and the form closes. The text lives only here, in memory.
 *
 * @param {{ notes: object[], canAdd: boolean, submitting: boolean, busy: boolean, problems: { body?: string, scope?: string | null }, onSubmit: (input: { body: string, visibility: string }) => Promise<string> }} props
 */
export function InternalNotes({ notes, canAdd, submitting, busy, problems, onSubmit }) {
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
    <section aria-labelledby="staff-support-internal" className="flex min-w-0 flex-col gap-3 rounded-card border-2 border-dashed border-warning bg-warning-soft p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="staff-support-internal" className="text-section font-bold text-ink">Catatan internal</h2>
        <span className="rounded-pill bg-panel px-3 py-1 text-caption font-bold text-warning">Hanya staf</span>
      </div>
      <p className="text-label text-ink">Tidak terlihat nasabah.</p>
      {notes.length === 0 ? <p className="text-body text-ink-2">Belum ada catatan internal untuk kasus ini.</p> : <ul className="flex flex-col gap-3">{notes.map((message) => <CaseMessage key={message.messageId} message={message} />)}</ul>}
      {canAdd && !open ? <div><Button variant="secondary" onClick={() => setOpen(true)} disabled={busy}>Tambah catatan</Button></div> : null}
      {canAdd && open ? (
        <form onSubmit={submit} noValidate aria-label="Catatan baru" className="flex flex-col gap-3 rounded-md bg-panel p-4">
          <p data-visibility-notice="internal" className="rounded-md border-2 border-dashed border-warning bg-warning-soft px-3 py-2 text-label font-bold text-warning">{INTERNAL_NOTE_TEXT} Tidak terlihat nasabah. Tercatat atas nama Anda.</p>
          <FormField label="Catatan baru" required error={mine.body} hint={`Maksimal ${MESSAGE_MAX.toLocaleString('id-ID')} karakter. Draf tetap ada di layar ini jika penyimpanan gagal.`}>
            {({ invalid, ...control }) => <textarea {...control} value={body} onChange={(event) => setBody(event.target.value)} rows={4} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
          </FormField>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" onClick={cancel} disabled={submitting}>Batal</Button>
            <Button type="submit" loading={submitting} loadingLabel="Menyimpan…" disabled={busy && !submitting}>Simpan catatan</Button>
          </div>
        </form>
      ) : null}
    </section>
  );
}
