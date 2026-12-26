import { useId } from 'react';
import { Button, FormField, ModalFrame } from '../../components/index.js';
import { maskUsername } from '../../utils/credentialMask.js';
import { AREA, Fact, RefusalAlert } from './ModerationParts.jsx';
import { durationWords, scopeWord } from './staffModerationModel.js';

/**
 * The confirmation before a restriction is revoked: it names the EXACT restriction (its number, what it stops, until when, the user) and asks for the reason (10 to 400 characters, at most 400 bytes). Revoking one restriction changes only
 * that one. The draft is held by the caller, so it survives a closed dialog after an uncertain outcome, and goes with the session. It sends nothing itself: the confirmation button only calls `onSubmit`, once per press, and is off while the
 * write is on the wire or when the restriction is no longer active or the person no longer holds the grant.
 * @param {{ restriction: object, username: string, userId: number, reason: string, onReasonChange: (reason: string) => void, allowed: boolean, submitting: boolean, problem?: string, refusal: { message: string, refreshHelps?: boolean } | null, onSubmit: () => void, onClose: () => void, onRefresh?: () => void, returnFocusId?: string }} props
 */
export function RevokeDialog({ restriction, username, userId, reason, onReasonChange, allowed, submitting, problem, refusal, onSubmit, onClose, onRefresh, returnFocusId }) {
  const titleId = useId();
  const descriptionId = useId();
  return (
    <ModalFrame labelledBy={titleId} describedBy={descriptionId} returnFocusId={returnFocusId} onClose={onClose}>
      <h2 id={titleId} tabIndex={-1} className="text-section font-bold text-ink">Cabut pembatasan #{restriction.restrictionId}?</h2>
      <p id={descriptionId} className="text-body text-ink-2">Pembatasan ini berakhir sekarang. Pembatasan lain pada pengguna ini tidak berubah. Server mencatat tindakan ini dengan nama Anda.</p>
      {!allowed ? <p role="alert" className="rounded-md bg-loss-soft px-4 py-3 text-label text-loss">Pembatasan ini tidak lagi aktif atau Anda tidak lagi dapat mencabutnya. Tutup dialog ini dan muat ulang.</p> : null}
      <dl className="grid gap-3 sm:grid-cols-2">
        <Fact label="Pengguna">{maskUsername(username)} · ID {userId}</Fact>
        <Fact label="Yang dibatasi">{scopeWord(restriction.scope)}</Fact>
        <Fact label="Berlaku">{durationWords(restriction)}</Fact>
        <Fact label="Alasan pembatasan">{restriction.reason}</Fact>
      </dl>
      <form onSubmit={(event) => { event.preventDefault(); onSubmit(); }} noValidate className="flex flex-col gap-4">
        <FormField label="Alasan pencabutan" required error={problem} hint="10 sampai 400 karakter dan paling banyak 400 byte.">
          {({ invalid, ...control }) => <textarea {...control} value={reason} onChange={(event) => onReasonChange(event.target.value)} rows={4} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
        </FormField>
        <RefusalAlert refusal={refusal} onRefresh={onRefresh} refreshLabel="Muat ulang daftar" />
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onClose} disabled={submitting}>Batal</Button>
          <Button type="submit" loading={submitting} loadingLabel="Mengirim…" disabled={!allowed}>Ya, cabut pembatasan #{restriction.restrictionId}</Button>
        </div>
      </form>
    </ModalFrame>
  );
}
