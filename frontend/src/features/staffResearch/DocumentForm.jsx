import { useId } from 'react';
import { Button, FormField, RequiredMark } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { ACCESS_CLASSES, DOCUMENT_TYPES } from '../../utils/staffResearchContract.js';
import { Choice, FIELD } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { accessAbout, accessWord, typeWord } from './staffResearchModel.js';

const ACCESS_ICONS = Object.freeze({ PUBLIC: 'group', ENTITLED: 'lock', INTERNAL: 'admin-panel-settings' });

/**
 * The form of a research document, for a new one and for changing one. NOTHING IS CHOSEN FOR THE PERSON: the type and the access class are explicit choices, the stocks are typed as codes (there is no stock search in the contract) and the
 * address must be https. Changing the ACCESS CLASS says what that does (it applies to every version at once). The form sends nothing itself: it calls `onSubmit`, and the screen reads the result. Text is drawn and kept as plain text.
 * @param {{ draft: object, onDraft: (patch: object) => void, problems: Record<string, string>, disabled: boolean, submitting: boolean, submitLabel: string, onSubmit: () => void, accessChanged?: boolean, extraAction?: import('react').ReactNode }} props
 */
export function DocumentForm({ draft, onDraft, problems, disabled, submitting, submitLabel, onSubmit, accessChanged = false, extraAction = null }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const group = useId();
  const input = (name, more) => ({ invalid, ...control }) => <input {...control} {...more} value={draft[name]} onChange={(event) => onDraft({ [name]: event.target.value })} disabled={disabled} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />;
  return (
    <form noValidate className="flex min-w-0 flex-col gap-4" aria-label={t('field.form')} onSubmit={(event) => { event.preventDefault(); onSubmit(); }}>
      {problems.form ? <p role="alert" className="text-label text-loss">{problems.form}</p> : null}
      <FormField label={t('field.title')} required error={problems.title} hint={t('field.titleHint')}>{input('title')}</FormField>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField label={t('field.publisher')} required error={problems.publisher} hint={t('field.publisherHint')}>{input('publisher')}</FormField>
        <FormField label={t('field.type')} required error={problems.documentType}>
          {({ invalid, ...control }) => (
            <select {...control} value={draft.documentType ?? ''} onChange={(event) => onDraft({ documentType: event.target.value === '' ? null : event.target.value })} disabled={disabled} aria-invalid={invalid ? 'true' : undefined} className={FIELD}>
              <option value="">{t('field.typeChoose')}</option>
              {DOCUMENT_TYPES.map((type) => <option key={type} value={type}>{typeWord(type, language)}</option>)}
            </select>
          )}
        </FormField>
      </div>
      <fieldset className="flex min-w-0 flex-col gap-2" aria-describedby={problems.accessClass ? `${group}-problem` : undefined}>
        <legend className="mb-1 text-label font-bold text-ink">{t('field.access')}<RequiredMark /></legend>
        {ACCESS_CLASSES.map((access) => <Choice key={access} name={group} value={access} checked={draft.accessClass === access} disabled={disabled} onChange={() => onDraft({ accessClass: access })} icon={ACCESS_ICONS[access]} title={accessWord(access, language)}>{accessAbout(access, language)}</Choice>)}
        {problems.accessClass ? <p id={`${group}-problem`} role="alert" className="text-label text-loss">{problems.accessClass}</p> : null}
        {accessChanged ? <p role="status" className="rounded-md border-2 border-dashed border-warning bg-warning-soft px-3 py-2 text-label font-bold text-warning">{t('field.accessChanged')}</p> : null}
      </fieldset>
      <FormField label={t('field.licence')} required error={problems.licenseReference}>{input('licenseReference')}</FormField>
      <div className="grid items-start gap-4 sm:grid-cols-2">
        <FormField label={t('field.source')} error={problems.canonicalUrl} hint={t('field.sourceHint')}>{input('canonicalUrl', { inputMode: 'url' })}</FormField>
        <FormField label={t('field.symbols')} error={problems.symbols} hint={t('field.symbolsHint')}>{input('symbols')}</FormField>
      </div>
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center"><Button type="submit" loading={submitting} loadingLabel={t('saving')} disabled={disabled} className="sm:min-w-52">{submitLabel}</Button>{extraAction}</div>
    </form>
  );
}
