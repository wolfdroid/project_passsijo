import { useId } from 'react';
import { Button, ErrorState, InlineNotice, LoadingState, MaskedValue, StaleNotice } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { maskUsername } from '../../utils/credentialMask.js';
import { GRANTABLE_SCOPES } from '../../utils/staffModerationContract.js';
import { FormField } from '../../components/index.js';
import { AREA, Choice, FIELD, RefusalAlert } from './ModerationParts.jsx';
import { RestrictionTable } from './RestrictionItem.jsx';
import { SCOPE_EFFECTS, scopeWord, UNCERTAIN_WORDS } from './staffModerationModel.js';

export const RESTRICTIONS_HEADING_ID = 'staff-moderation-restrictions-heading';

function Notice({ notice, onRefresh, refreshing, onDismiss }) {
  if (!notice) return null;
  if (notice.kind === 'success') {
    const text = notice.action === 'grant' ? 'Pembatasan tercatat (dikonfirmasi server).' : 'Pembatasan dicabut (dikonfirmasi server).';
    return <InlineNotice tone="success" onDismiss={onDismiss}>{text} Daftar dimuat ulang.</InlineNotice>;
  }
  return <InlineNotice tone="uncertain" action={{ label: refreshing ? 'Memuat ulang…' : 'Muat ulang daftar (hanya baca)', onClick: onRefresh, disabled: refreshing }} onDismiss={onDismiss}>{UNCERTAIN_WORDS[notice.action]}</InlineNotice>;
}

/**
 * Pembatasan pengguna (FigCraft s67 and s68): the restrictions of ONE user (the id comes from the address and is shown as an exact id, not a search result), which are active now (the server works that out), the form to restrict (what, how
 * long, why) and the way to revoke an active one. A restriction can only be made for a user the server knows and that is a customer; the server decides. The form only asks for a CONFIRMATION; nothing is sent here.
 * @param {{ userId: number, read: object, act: object, draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, canWrite: boolean, onReviewGrant: () => void, onRevoke: (restriction: object) => void }} props
 */
export function RestrictionsPage({ userId, read, act, draft, onDraft, problems, canWrite, onReviewGrant, onRevoke, showRefusal = true }) {
  const scopeGroup = useId();
  const gone = read.error?.status === 404;
  const data = gone ? null : read.data;
  const busy = act.running !== null;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <StaffLink to="/staff/moderasi">← Kembali ke antrean moderasi</StaffLink>
          <h1 id={RESTRICTIONS_HEADING_ID} tabIndex={-1} className="mt-1 break-words text-page font-bold text-ink focus:outline-none">{data ? `Pembatasan ${maskUsername(data.username)} (ID ${data.userId})` : `Pembatasan pengguna ID ${userId}`}</h1>
          {data ? <p className="text-label text-ink-2">Nama pengguna: <MaskedValue value={data.username} kind="username" label="nama pengguna" /></p> : null}
        </div>
        {read.status === 'ready' && !gone ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      {read.status === 'loading' ? <LoadingState label="Memuat pembatasan…" shape="text" rows={4} /> : null}
      {read.status === 'error' || gone ? <ErrorState title={gone ? 'Pengguna tidak ditemukan' : 'Pembatasan tidak dapat dimuat'} message={gone ? `Tidak ada pengguna dengan ID ${userId}. ID ini dicek oleh server; aplikasi tidak mencari pengguna.` : describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
      {read.status === 'ready' && !gone ? (
        <>
          {read.stale ? <StaleNotice message="Pembaruan terakhir gagal. Daftar di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
          <Notice notice={act.notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={act.clearNotice} />
          <RefusalAlert refusal={showRefusal && act.refusal && act.refusal.kind !== 'decide' ? act.refusal : null} onRefresh={read.retry} refreshLabel="Muat ulang daftar" />
          <section aria-labelledby="mod-restrictions" className="flex min-w-0 flex-col gap-3">
            <h2 id="mod-restrictions" className="text-section font-bold text-ink">Daftar pembatasan ({data.data.length})</h2>
            <p className="text-body text-ink-2">Yang aktif sekarang: {data.activeScopes.length === 0 ? 'tidak ada' : data.activeScopes.map(scopeWord).join(', ')}.</p>
            {data.data.length === 0 ? <p className="text-body text-ink-2">Pengguna ini belum pernah dibatasi.</p> : null}
            {data.data.length > 0 ? <RestrictionTable restrictions={data.data} onRevoke={canWrite ? onRevoke : undefined} disabled={busy} /> : null}
          </section>
          <section aria-labelledby="mod-restrict-form" className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6">
            <h2 id="mod-restrict-form" className="text-section font-bold text-ink">Batasi {maskUsername(data.username)}</h2>
            <p className="text-body text-ink-2">Pembatasan dimulai sekarang dan tidak terkait dengan satu postingan. Hanya nasabah yang dapat dibatasi; server yang memeriksanya.</p>
            {canWrite ? (
              <form noValidate className="flex flex-col gap-4" aria-label="Batasi pengguna" onSubmit={(event) => { event.preventDefault(); onReviewGrant(); }}>
                <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={problems.scope ? `${scopeGroup}-problem` : undefined}>
                  <legend className="mb-1 text-label font-bold text-ink">Yang dibatasi (wajib dipilih)</legend>
                  {GRANTABLE_SCOPES.map((scope) => <Choice key={scope} name={scopeGroup} value={scope} checked={draft.scope === scope} disabled={busy} onChange={() => onDraft({ scope })} title={scopeWord(scope)} destructive>Merusak. {SCOPE_EFFECTS[scope]}</Choice>)}
                  {problems.scope ? <p id={`${scopeGroup}-problem`} role="alert" className="text-label text-loss">{problems.scope}</p> : null}
                </fieldset>
                <FormField label="Lama pembatasan (hari)" error={problems.durationDays} hint="Bilangan bulat 1 sampai 365. Kosongkan untuk sampai dicabut.">
                  {({ invalid, ...control }) => <input {...control} inputMode="numeric" autoComplete="off" value={draft.days} onChange={(event) => onDraft({ days: event.target.value })} disabled={busy} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
                </FormField>
                <FormField label="Alasan pembatasan" required error={problems.reason} hint="10 sampai 400 karakter dan paling banyak 400 byte.">
                  {({ invalid, ...control }) => <textarea {...control} value={draft.reason} onChange={(event) => onDraft({ reason: event.target.value })} rows={4} disabled={busy} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
                </FormField>
                <div><Button type="submit" disabled={busy}>Tinjau pembatasan…</Button></div>
              </form>
            ) : <p className="text-body text-ink-2">Anda tidak lagi memiliki peran Moderator, jadi pembatasan tidak dapat dibuat atau dicabut.</p>}
          </section>
        </>
      ) : null}
    </div>
  );
}
