import { useId } from 'react';
import { Button, FormField } from '../../components/index.js';
import { decisionsFor } from '../../utils/staffModerationPermissions.js';
import { GRANTABLE_SCOPES } from '../../utils/staffModerationContract.js';
import { Choice, FIELD, AREA } from './ModerationParts.jsx';
import { ACTION_WORDS, DESTRUCTIVE_ACTIONS, describeDecisionEffect, reasonWord, scopeWord, WHY_UNAVAILABLE } from './staffModerationModel.js';

/**
 * The decision form of ONE revision. THE CHOICE IS EXPLICIT: nothing is selected at first, every decision says in words what it does, a decision that is not possible now says why (and has no active control), and the destructive ones
 * (hide, remove, restrict) are boxed and named as such. The decision is always about the revision shown on this page: the page names it, and nothing here picks another one. The button only asks for a CONFIRMATION (a dialog that names the
 * exact post and revision); this form sends nothing. The draft lives in the caller (memory only).
 * @param {{ revision: object, draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, disabled: boolean, onReview: () => void }} props
 */
export function DecisionPanel({ revision, draft, onDraft, problems, disabled, onReview }) {
  const group = useId();
  const scopeGroup = useId();
  const decisions = decisionsFor(revision);
  const open = revision.reports.filter((report) => report.status === 'OPEN' || report.status === 'REVIEWING');
  const none = decisions.every((item) => !item.available);
  return (
    <section aria-labelledby="mod-decide" className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card sm:p-6">
      <h2 id="mod-decide" className="text-section font-bold text-ink">Putuskan revisi {revision.revisionNo}</h2>
      <p className="text-body text-ink-2">Keputusan berlaku untuk revisi nomor {revision.revisionNo} dari postingan #{revision.postId} (ID revisi {revision.postRevisionId}), bukan untuk revisi lain.</p>
      {none ? <p className="text-body text-ink-2">{WHY_UNAVAILABLE[decisions[0].why]}</p> : null}
      {!none ? (
        <form noValidate className="flex flex-col gap-4" aria-label="Keputusan moderasi" onSubmit={(event) => { event.preventDefault(); onReview(); }}>
          <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={problems.action ? `${group}-problem` : undefined}>
            <legend className="mb-1 text-label font-bold text-ink">Keputusan (wajib dipilih)</legend>
            {decisions.map((item) => (
              <div key={item.action} className="flex flex-col gap-1">
                <Choice name={group} value={item.action} checked={draft.action === item.action} disabled={disabled || !item.available} onChange={() => onDraft({ action: item.action })} title={ACTION_WORDS[item.action].label} destructive={DESTRUCTIVE_ACTIONS.includes(item.action)}>
                  {DESTRUCTIVE_ACTIONS.includes(item.action) ? 'Merusak. ' : ''}{ACTION_WORDS[item.action].about}
                  {item.available ? <span data-effect={item.action} className="mt-1 block font-bold text-ink">Akibat sekarang: {describeDecisionEffect(item.action, revision)}</span> : null}
                </Choice>
                {!item.available ? <p className="px-3 text-caption text-ink-2">Tidak tersedia: {WHY_UNAVAILABLE[item.why]}</p> : null}
              </div>
            ))}
            {problems.action ? <p id={`${group}-problem`} role="alert" className="text-label text-loss">{problems.action}</p> : null}
          </fieldset>
          {draft.action === 'RESTRICT' ? (
            <div className="flex min-w-0 flex-col gap-3 rounded-md border-2 border-dashed border-warning p-3">
              <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={problems.scope ? `${scopeGroup}-problem` : undefined}>
                <legend className="mb-1 text-label font-bold text-ink">Yang dibatasi (wajib dipilih)</legend>
                {GRANTABLE_SCOPES.map((scope) => <Choice key={scope} name={scopeGroup} value={scope} checked={draft.scope === scope} disabled={disabled} onChange={() => onDraft({ scope })} title={scopeWord(scope)}>{scope === 'POSTING' ? 'Tidak dapat menulis atau menyunting postingan.' : 'Tidak dapat membalas atau menyunting balasan.'}</Choice>)}
                {problems.scope ? <p id={`${scopeGroup}-problem`} role="alert" className="text-label text-loss">{problems.scope}</p> : null}
              </fieldset>
              <FormField label="Lama pembatasan (hari)" error={problems.durationDays} hint="Bilangan bulat 1 sampai 365. Kosongkan untuk sampai dicabut.">
                {({ invalid, ...control }) => <input {...control} inputMode="numeric" autoComplete="off" value={draft.days} onChange={(event) => onDraft({ days: event.target.value })} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
              </FormField>
            </div>
          ) : null}
          {open.length > 0 ? (
            <FormField label="Tautkan ke laporan" hint="Tanpa pilihan, keputusan ditautkan ke laporan terbuka yang paling lama.">
              {({ invalid, ...control }) => (
                <select {...control} aria-invalid={invalid ? 'true' : undefined} value={draft.reportId} onChange={(event) => onDraft({ reportId: event.target.value })} disabled={disabled} className={FIELD}>
                  <option value="">Otomatis: laporan terbuka paling lama</option>
                  {open.map((report) => <option key={report.reportId} value={String(report.reportId)}>Laporan #{report.reportId} · {reasonWord(report.reasonCode)}</option>)}
                </select>
              )}
            </FormField>
          ) : null}
          <FormField label="Alasan keputusan" required error={problems.reason} hint="10 sampai 400 karakter dan paling banyak 400 byte (emoji memakai 4 byte). Alasan ini dapat dibaca penulis bersama postingannya.">
            {({ invalid, ...control }) => <textarea {...control} value={draft.reason} onChange={(event) => onDraft({ reason: event.target.value })} rows={4} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
          </FormField>
          <div><Button type="submit" disabled={disabled}>Tinjau keputusan…</Button></div>
        </form>
      ) : null}
    </section>
  );
}
