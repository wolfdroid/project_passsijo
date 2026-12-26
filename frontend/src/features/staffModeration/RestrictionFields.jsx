import { useId } from 'react';
import { FormField, RequiredMark } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { GRANTABLE_SCOPES } from '../../utils/staffModerationContract.js';
import { Choice, FIELD } from '../staff/StaffParts.jsx';
import { MODERATION_MESSAGES } from './messages.js';

/** What is restricted (nothing is chosen at first) and for how long: the same two fields in the decision "Batasi penulis" and in the form of a user. */
export function RestrictionFields({ draft, onDraft, problems, disabled }) {
  const t = useT(MODERATION_MESSAGES);
  const group = useId();
  return (
    <>
      <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={problems.scope ? `${group}-problem` : undefined}>
        <legend className="mb-1 text-label font-bold text-ink">{t('res.legend')}<RequiredMark /></legend>
        {GRANTABLE_SCOPES.map((scope) => <Choice key={scope} name={group} value={scope} checked={draft.scope === scope} disabled={disabled} onChange={() => onDraft({ scope })} icon="block" title={t(`scope.${scope}`)} destructive>{t(`scopeEffect.${scope}`)}</Choice>)}
        {problems.scope ? <p id={`${group}-problem`} role="alert" className="text-label text-loss">{problems.scope}</p> : null}
      </fieldset>
      <FormField label={t('res.days')} error={problems.durationDays} hint={t('res.daysHint')}>
        {({ invalid, ...control }) => <input {...control} inputMode="numeric" autoComplete="off" value={draft.days} onChange={(event) => onDraft({ days: event.target.value })} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
      </FormField>
    </>
  );
}
