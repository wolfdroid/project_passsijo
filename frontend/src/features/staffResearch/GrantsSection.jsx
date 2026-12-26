import { Button, ErrorState, FormField, LoadingState, MaskedValue } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { FIELD } from './ResearchParts.jsx';
import { Timestamp } from '../../components/index.js';
import { durationOf, grantState } from './staffResearchModel.js';

/**
 * The access grants of an ENTITLED document (FigCraft s74): who may read it, from when until when, which are active now (the server works that out) and which were revoked. A grant is made for an EXACT user id: this is not a search, nothing is looked up
 * or guessed, and the server decides whether the user exists and may be given access (the answer never shows another person's profile). The form only asks for a CONFIRMATION; nothing is sent here. A revoked or ended grant has no revoke button.
 * @param {{ accessClass: string, read: object, draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, canWrite: boolean, disabled: boolean, onReview: () => void, onRevoke: (grant: object) => void }} props
 */
export function GrantsSection({ accessClass, read, draft, onDraft, problems, canWrite, disabled, onReview, onRevoke }) {
  if (accessClass !== 'ENTITLED') {
    return (
      <section aria-labelledby="research-grants" className="flex min-w-0 flex-col gap-2">
        <h2 id="research-grants" className="text-section font-bold text-ink">Izin baca</h2>
        <p className="text-body text-ink-2">Izin baca hanya untuk dokumen yang diatur "Hanya yang diberi izin baca". Dokumen ini diatur lain, jadi tidak ada izin baca yang dapat dibuat. (Izin baca lama, bila ada, tidak berlaku selama pengaturan ini.)</p>
      </section>
    );
  }
  return (
    <section aria-labelledby="research-grants" className="flex min-w-0 flex-col gap-3">
      <h2 id="research-grants" className="text-section font-bold text-ink">Izin baca{read.status === 'ready' ? ` (${read.data.data.length})` : ''}</h2>
      {read.status === 'loading' ? <LoadingState label="Memuat izin baca…" shape="text" rows={2} /> : null}
      {read.status === 'error' ? <ErrorState title="Izin baca tidak dapat dimuat" message={describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
      {read.status === 'ready' ? (
        <>
          {read.data.data.length === 0 ? <p className="text-body text-ink-2">Belum ada izin baca. Tidak ada nasabah yang dapat membaca dokumen ini.</p> : null}
          <ul className="flex flex-col gap-3">
            {read.data.data.map((grant) => (
              <li key={grant.grantId} className="flex min-w-0 flex-col gap-1 rounded-md border border-line bg-panel p-4">
                <p className="min-w-0 break-words text-label font-bold text-ink">Izin #{grant.grantId} · <MaskedValue value={grant.username} kind="username" label={`nama pembaca ID ${grant.userId}`} /> (ID {grant.userId}) · {grantState(grant)}</p>
                <p className="min-w-0 break-words text-caption text-ink-2">{durationOf(grant)}{grant.revokedAt ? <> · dicabut <Timestamp value={grant.revokedAt} /></> : null}</p>
                {grant.revokedAt === null && canWrite ? <div><Button variant="secondary" onClick={() => onRevoke(grant)} disabled={disabled}>Cabut izin #{grant.grantId}…</Button></div> : null}
              </li>
            ))}
          </ul>
        </>
      ) : null}
      {canWrite ? (
        <form noValidate className="flex min-w-0 flex-col gap-3 rounded-md border border-ink-3 p-4" aria-label="Beri izin baca" onSubmit={(event) => { event.preventDefault(); onReview(); }}>
          <h3 className="text-label font-bold text-ink">Beri izin baca</h3>
          <FormField label="ID pengguna (persis)" required error={problems.userId} hint="Ini ID persis, bukan pencarian. Server menentukan apakah pengguna itu ada dan boleh diberi akses; aplikasi tidak menampilkan profil siapa pun.">
            {({ invalid, ...control }) => <input {...control} inputMode="numeric" autoComplete="off" value={draft.userId} onChange={(event) => onDraft({ userId: event.target.value })} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
          </FormField>
          <FormField label="Berlaku mulai (opsional)" error={problems.validFrom} hint="Kosong berarti sekarang.">
            {({ invalid, ...control }) => <input {...control} type="datetime-local" value={draft.validFrom} onChange={(event) => onDraft({ validFrom: event.target.value })} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
          </FormField>
          <FormField label="Berlaku sampai (opsional)" error={problems.validUntil} hint="Kosong berarti sampai dicabut.">
            {({ invalid, ...control }) => <input {...control} type="datetime-local" value={draft.validUntil} onChange={(event) => onDraft({ validUntil: event.target.value })} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
          </FormField>
          <div><Button type="submit" disabled={disabled}>Tinjau izin baca…</Button></div>
        </form>
      ) : <p className="text-body text-ink-2">Anda tidak lagi memiliki peran Penerbit riset, jadi izin baca tidak dapat dibuat atau dicabut.</p>}
    </section>
  );
}
