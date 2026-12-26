import { Button, FormField, InlineNotice, MaskedValue } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { maskUsername } from '../../utils/credentialMask.js';
import { AREA, CARD, CardHead, PAGE, PageTop, ReadState, RefusalAlert, UncertainNotice } from '../staff/StaffParts.jsx';
import { MODERATION_MESSAGES } from './messages.js';
import { RestrictionFields } from './RestrictionFields.jsx';
import { RestrictionTable } from './RestrictionItem.jsx';
import { scopeWord } from './staffModerationModel.js';

export const RESTRICTIONS_HEADING_ID = 'staff-moderation-restrictions-heading';

function Notice({ notice, ...rest }) {
  const t = useT(MODERATION_MESSAGES);
  if (!notice) return null;
  if (notice.kind === 'success') return <InlineNotice tone="success" onDismiss={rest.onDismiss}>{t(notice.action === 'grant' ? 'res.granted' : 'res.revoked')}</InlineNotice>;
  return <UncertainNotice {...rest} label={t('res.reloadOnly')}>{t(`uncertain.${notice.action}`)}</UncertainNotice>;
}

/**
 * Pembatasan pengguna (FigCraft s67 and s68): the restrictions of ONE user (the id comes from the address and is shown as an exact id, not a search result), which are active now (the server works that out), the form to restrict (what, how
 * long, why) and the way to revoke an active one. A restriction can only be made for a user the server knows and that is a customer; the server decides. The form only asks for a CONFIRMATION; nothing is sent here.
 * @param {{ userId: number, read: object, act: object, draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, canWrite: boolean, onReviewGrant: () => void, onRevoke: (restriction: object) => void }} props
 */
export function RestrictionsPage({ userId, read, act, draft, onDraft, problems, canWrite, onReviewGrant, onRevoke, showRefusal = true }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  const gone = read.error?.status === 404;
  const ready = read.status === 'ready' && !gone;
  const data = gone ? null : read.data;
  const busy = act.running !== null;
  return (
    <div className={PAGE}>
      <PageTop
        headingId={RESTRICTIONS_HEADING_ID}
        title={data ? t('res.title', { name: maskUsername(data.username), id: data.userId }) : t('res.titleId', { id: userId })}
        lead={data ? <>{t('res.username')}&nbsp;<MaskedValue value={data.username} kind="username" label={t('res.usernameLabel')} /></> : null}
        back={{ to: '/staff/moderasi', label: t('back') }}
        read={ready ? read : null}
      />
      <ReadState read={gone ? { ...read, status: 'error' } : read} loadingLabel={t('res.loading')} title={t(gone ? 'res.notFound' : 'res.error')} message={gone ? t('res.notFoundText', { id: userId }) : undefined} />
      {ready ? (
        <>
          <Notice notice={act.notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={act.clearNotice} />
          <RefusalAlert refusal={showRefusal && act.refusal && act.refusal.kind !== 'decide' ? act.refusal : null} onRefresh={read.retry} refreshLabel={t('res.reload')} />
          <section aria-labelledby="mod-restrictions" className="flex min-w-0 flex-col gap-3">
            <CardHead icon="block" id="mod-restrictions" title={t('res.list', { count: data.data.length })} />
            <p className="text-label text-ink-2">{t('res.active', { what: data.activeScopes.length === 0 ? t('res.activeNone') : data.activeScopes.map((scope) => scopeWord(scope, language)).join(', ') })}</p>
            {data.data.length > 0 ? <RestrictionTable restrictions={data.data} onRevoke={canWrite ? onRevoke : undefined} disabled={busy} /> : <p className="text-body text-ink-2">{t('res.never')}</p>}
          </section>
          <section aria-labelledby="mod-restrict-form" className={`${CARD} flex w-full max-w-2xl flex-col gap-4`}>
            <CardHead icon="add" id="mod-restrict-form" title={t('res.formTitle', { name: maskUsername(data.username) })} />
            <p className="text-label text-ink-2">{t(canWrite ? 'res.formText' : 'res.noRole')}</p>
            {canWrite ? (
              <form noValidate className="flex flex-col gap-4" aria-label={t('res.form')} onSubmit={(event) => { event.preventDefault(); onReviewGrant(); }}>
                <RestrictionFields draft={draft} onDraft={onDraft} problems={problems} disabled={busy} />
                <FormField label={t('res.grantReason')} required error={problems.reason} hint={t('res.reasonHint')}>
                  {({ invalid, ...control }) => <textarea {...control} value={draft.reason} onChange={(event) => onDraft({ reason: event.target.value })} rows={4} disabled={busy} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
                </FormField>
                <Button type="submit" disabled={busy} className="sm:min-w-60 sm:self-start">{t('res.review')}</Button>
              </form>
            ) : null}
          </section>
        </>
      ) : null}
    </div>
  );
}
