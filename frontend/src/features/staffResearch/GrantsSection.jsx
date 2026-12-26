import { Button, FormField, StatusBadge } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatInstant } from '../../utils/dates.js';
import { RevealableUsername } from '../staff/RevealableUsername.jsx';
import { CARD, CardHead, FIELD, GOLDEN, ReadState } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { durationOf, grantState } from './staffResearchModel.js';

/**
 * The access grants of an ENTITLED document (FigCraft s74): who may read it, from when until when, which are active now (the server works that out) and which were revoked. A grant is made for an EXACT user id: this is not a search, nothing is looked up
 * or guessed, and the server decides whether the user exists and may be given access (the answer never shows another person's profile). The form only asks for a CONFIRMATION; nothing is sent here. A revoked or ended grant has no revoke button.
 * @param {{ accessClass: string, read: object, draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, canWrite: boolean, disabled: boolean, onReview: () => void, onRevoke: (grant: object) => void }} props
 */
export function GrantsSection({ accessClass, read, draft, onDraft, problems, canWrite, disabled, onReview, onRevoke }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const field = (name, type) => ({ invalid, ...control }) => <input {...control} {...type} value={draft[name]} onChange={(event) => onDraft({ [name]: event.target.value })} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />;
  if (accessClass !== 'ENTITLED') {
    return (
      <section aria-labelledby="research-grants" className={`${CARD} flex flex-col gap-3`}>
        <CardHead icon="group" tone="quiet" id="research-grants" title={t('grant.title')} />
        <p className="text-label text-ink-2">{t('grant.other')}</p>
      </section>
    );
  }
  const ready = read.status === 'ready';
  return (
    <div className={GOLDEN}>
      <section aria-labelledby="research-grants" className={`${CARD} flex flex-col gap-3`}>
        <CardHead icon="group" id="research-grants" title={ready ? t('grant.count', { count: read.data.data.length }) : t('grant.title')} />
        <ReadState read={{ ...read, stale: false }} loadingLabel={t('grant.loading')} title={t('grant.error')} rows={2} />
        {ready && read.data.data.length === 0 ? <p className="text-label text-ink-2">{t('grant.none')}</p> : null}
        {ready && read.data.data.length > 0 ? (
          <ul className="mo-rows flex flex-col divide-y divide-line">
            {read.data.data.map((grant) => (
              <li key={grant.grantId} className="flex min-w-0 flex-col gap-3 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="flex min-w-0 flex-wrap items-center gap-2 text-label font-bold text-ink"><span className="min-w-0 break-words">{t('grant.one', { id: grant.grantId })} · <RevealableUsername user={grant} source="RESEARCH_DOCUMENT" sourceId={grant.documentId} label={t('grant.reader', { id: grant.userId })} /> ({t('people.id', { id: grant.userId })})</span><StatusBadge tone={grant.active ? 'aktif' : 'netral'}>{t(`grantState.${grantState(grant)}`)}</StatusBadge></p>
                  <p className="min-w-0 break-words text-caption text-ink-2">{durationOf(grant, language)}{grant.revokedAt ? ` · ${t('grant.revokedAt', { at: formatInstant(grant.revokedAt, { language }) })}` : ''}</p>
                </div>
                {grant.revokedAt === null && canWrite ? <Button variant="secondary" onClick={() => onRevoke(grant)} disabled={disabled} className="shrink-0 sm:min-w-44">{t('grant.revoke', { id: grant.grantId })}</Button> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </section>
      {canWrite ? (
        <form noValidate className={`${CARD} flex flex-col gap-4`} aria-label={t('grant.form')} onSubmit={(event) => { event.preventDefault(); onReview(); }}>
          <CardHead icon="add" title={t('grant.form')} level="h3" />
          <FormField label={t('grant.userId')} required error={problems.userId} hint={t('grant.userIdHint')}>{field('userId', { inputMode: 'numeric', autoComplete: 'off' })}</FormField>
          <FormField label={t('grant.validFrom')} error={problems.validFrom} hint={t('grant.validFromHint')}>{field('validFrom', { type: 'datetime-local' })}</FormField>
          <FormField label={t('grant.validUntil')} error={problems.validUntil} hint={t('grant.validUntilHint')}>{field('validUntil', { type: 'datetime-local' })}</FormField>
          <Button type="submit" fullWidth disabled={disabled}>{t('grant.review')}</Button>
        </form>
      ) : <p className="text-body text-ink-2">{t('grant.noRole')}</p>}
    </div>
  );
}
