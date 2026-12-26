import { useId } from 'react';
import { Button, FormField, ModalFrame } from '../../components/index.js';
import { MESSAGE_MAX, NOTE_MIN } from '../../utils/staffSupportContract.js';

const AREA = 'mo-tint w-full rounded-md border border-ink-3 bg-panel px-4 py-3 text-body text-ink focus-box min-h-28 resize-y disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-ink-3';

/**
 * The confirmation before a case is resolved: it names the case, says that the note is sent to the CUSTOMER as a message they can read and that the case is closed to replies, and asks for the note (NOTE_MIN to MESSAGE_MAX of the contract). The draft is held by the
 * caller (`note`, `onNoteChange`), so it survives a closed dialog after an uncertain outcome, and is dropped with the session. It sends nothing itself: the confirmation button only calls `onSubmit`, once per press, and is off while the write
 * is on the wire or when the person no longer works on the case.
 *
 * @param {{ caseNumber: string, note: string, onNoteChange: (note: string) => void, allowed: boolean, submitting: boolean, problem?: string, refusal: { message: string, refreshHelps?: boolean } | null, onSubmit: () => void, onClose: () => void, onRefresh?: () => void, returnFocusId?: string }} props
 */
export function ResolveDialog({ caseNumber, note, onNoteChange, allowed, submitting, problem, refusal, onSubmit, onClose, onRefresh, returnFocusId }) {
  const titleId = useId();
  const descriptionId = useId();
  const submit = (event) => {
    event.preventDefault();
    onSubmit();
  };
  return (
    <ModalFrame labelledBy={titleId} describedBy={descriptionId} returnFocusId={returnFocusId} onClose={onClose}>
      <h2 id={titleId} tabIndex={-1} className="text-section font-bold text-ink">Selesaikan kasus {caseNumber}?</h2>
      <p id={descriptionId} className="text-body text-ink-2">Catatan di bawah dikirim ke nasabah sebagai pesan yang dapat mereka baca, dan kasus ditandai selesai. Setelah itu tidak ada balasan lagi pada kasus ini; nasabah membuka kasus baru bila perlu. Server mencatat tindakan ini dengan nama Anda.</p>
      {!allowed ? <p role="alert" className="rounded-md bg-loss-soft px-4 py-3 text-label text-loss">Anda tidak lagi dapat menyelesaikan kasus ini. Tutup dialog ini dan muat ulang kasus.</p> : null}
      <form onSubmit={submit} noValidate className="flex flex-col gap-4">
        <FormField label="Catatan untuk nasabah" required error={problem} hint={`${NOTE_MIN} sampai ${MESSAGE_MAX.toLocaleString('id-ID')} karakter. Nasabah dapat membaca catatan ini.`}>
          {({ invalid, ...control }) => <textarea {...control} value={note} onChange={(event) => onNoteChange(event.target.value)} rows={5} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
        </FormField>
        {refusal ? (
          <div role="alert" className="flex flex-col items-start gap-2 rounded-md bg-loss-soft px-4 py-3 text-label text-loss">
            <p><span className="font-bold">Ditolak: </span>{refusal.message}</p>
            {refusal.refreshHelps && onRefresh ? <Button variant="link" onClick={onRefresh}>Muat ulang kasus</Button> : null}
          </div>
        ) : null}
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Batal</Button>
          <Button type="submit" loading={submitting} loadingLabel="Mengirim…" disabled={!allowed}>Selesaikan dan kirim catatan</Button>
        </div>
      </form>
    </ModalFrame>
  );
}
