import { useState } from 'react';
import { Button, FormField } from '../../components/index.js';
import { MESSAGE_MAX } from '../../utils/staffSupportContract.js';
import { CUSTOMER_REPLY_TEXT } from './staffSupportModel.js';

const AREA = 'mo-tint w-full rounded-md border border-ink-3 bg-panel px-4 py-3 text-body text-ink focus-box min-h-28 resize-y disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-ink-3';

/**
 * The reply to the CUSTOMER (FigCraft "Balasan untuk pelanggan"): ONLY customer-visible messages come from this form, and it can not send an internal note (the visibility is fixed here). The text under the title says who reads it, and the button names
 * what it does. After a CONFIRMED send the text is cleared; after a refusal or an uncertain outcome the draft stays (it lives only here, in memory, never in storage). It sends nothing itself: it calls `onSubmit({ body, visibility: 'CUSTOMER' })` and reads
 * the result ('success' clears it).
 *
 * @param {{ submitting: boolean, busy: boolean, problems: { body?: string, scope?: string | null }, onSubmit: (input: { body: string, visibility: string }) => Promise<string> }} props `busy`: another write is on the wire (this one is then off too)
 */
export function ReplyComposer({ submitting, busy, problems, onSubmit }) {
  const [body, setBody] = useState('');
  const mine = problems.scope === 'CUSTOMER' ? problems : {};
  const submit = async (event) => {
    event.preventDefault();
    const outcome = await onSubmit({ body, visibility: 'CUSTOMER' });
    if (outcome === 'success') setBody('');
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3" aria-label="Balasan untuk nasabah">
      <h3 className="text-sub font-bold text-ink">Balasan untuk nasabah</h3>
      <p data-visibility-notice="customer" className="rounded-md border border-ink-3 px-3 py-2 text-label text-ink">{CUSTOMER_REPLY_TEXT}</p>
      <FormField label="Isi balasan" required error={mine.body} hint={`Maksimal ${MESSAGE_MAX.toLocaleString('id-ID')} karakter. Teks ditampilkan apa adanya, tanpa HTML. Draf tetap ada di layar ini jika pengiriman gagal.`}>
        {({ invalid, ...control }) => <textarea {...control} value={body} onChange={(event) => setBody(event.target.value)} rows={5} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
      </FormField>
      <div><Button type="submit" loading={submitting} loadingLabel="Mengirim…" disabled={busy && !submitting}>Kirim ke nasabah</Button></div>
    </form>
  );
}
