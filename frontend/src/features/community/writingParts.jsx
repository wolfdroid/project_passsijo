import { useId } from 'react';
import { Button, buttonClass, EmptyState, FormField, RequiredMark } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { ProfileLink } from '../profile/ProfileLink.jsx';
import { MY_PROFILE_PATH } from '../profile/profileLinks.js';
import { formatCount } from '../profile/profileModel.js';
import { TextArea } from '../profile/TextArea.jsx';
import { cx } from '../../utils/cx.js';
import { POST_LIMITS } from '../../utils/postContract.js';
import { COMMUNITY_MESSAGES } from './messages.js';

/** White card of the community screens, as on the profile pages. */
export const CARD = 'min-w-0 rounded-card bg-panel p-5 shadow-card sm:p-8';

/** The main text, with how much of it is used. `compact`: the post box of the feed, whose label is read out but not shown; `closed`: that box before it is used, one rounded line. */
export function BodyField({ draft, label, placeholder, rows, onFocus, compact = false, closed = false }) {
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  const { max } = POST_LIMITS.body;
  return (
    <FormField label={label} required hideLabel={compact} error={draft.problems.body} hint={closed ? undefined : t('chars', { count: formatCount(draft.input.body.length, language), max: formatCount(max, language) })}>
      {(control) => <TextArea {...control} shape={closed ? 'pill' : 'box'} name="body" rows={rows} placeholder={placeholder} value={draft.input.body} onFocus={onFocus} onChange={(event) => draft.change('body', event.target.value)} />}
    </FormField>
  );
}

const OPTIONS = ['yes', 'no'];

/**
 * The affiliation of the writer with the stocks discussed, as Ya / Tidak. The contract asks for it with every post and every reply, so a reader can weigh what is said (see affiliation.js).
 * The draft holds the writer's own choice ('' until they pick); until then the answer of the portfolio (`auto`) is the one that is checked, and it says why.
 *
 * @param {object} props
 * @param {object} props.draft see useDraft
 * @param {'yes' | 'no' | null} props.auto the answer of the portfolio; null while it is not known
 * @param {string[]} props.hits the held stocks the draft is about
 * @param {{ status: 'loading' | 'ready' | 'unknown' }} props.held
 */
export function AffiliationField({ draft, auto, hits, held }) {
  const t = useT(COMMUNITY_MESSAGES);
  const id = useId();
  const chosen = draft.input.conflictDisclosure;
  const value = chosen || auto || '';
  const error = draft.problems.conflictDisclosure;
  const symbols = hits.join(', ');
  const warn = chosen === 'no' && hits.length > 0; // the writer said no, the portfolio says otherwise
  const automatic = held.status === 'ready' ? t(hits.length > 0 ? 'aff.autoYes' : 'aff.autoNo', { symbols }) : t(held.status === 'loading' ? 'aff.checking' : 'aff.unknown');
  const note = warn ? t('aff.holdsButNo', { symbols }) : chosen ? null : automatic;
  const messageId = error || note ? `${id}-message` : undefined;
  return (
    <fieldset aria-describedby={cx(`${id}-hint`, messageId)}>
      <legend className="text-label text-ink">{t('aff.label')}<RequiredMark /></legend>
      <p id={`${id}-hint`} className="mt-1 text-caption text-ink-2">{t('aff.hint')}</p>
      <div className="mt-2 flex flex-wrap gap-3">
        {OPTIONS.map((option) => (
          <label
            key={option}
            className={cx(
              'mo-tint focus-ring-within flex min-h-11 min-w-24 cursor-pointer items-center gap-3 rounded-pill border px-4 text-label text-ink',
              value === option ? 'border-primary bg-primary-soft font-bold' : 'bg-panel hover:bg-bg',
              value !== option && (error ? 'border-loss' : 'border-line'),
            )}
          >
            <input
              type="radio"
              name="conflictDisclosure"
              value={option}
              checked={value === option}
              onChange={() => draft.change('conflictDisclosure', option)}
              onClick={() => draft.change('conflictDisclosure', option)} // a press on the answer the portfolio chose makes it the writer's own: it no longer follows the stocks named later
              className="size-5 shrink-0 accent-primary"
            />
            {t(`aff.${option}`)}
          </label>
        ))}
      </div>
      {error ? (
        <p id={messageId} role="alert" className="mt-2 text-label text-loss">{error}</p>
      ) : note ? (
        <p id={messageId} className={cx('mt-2 text-caption', warn ? 'rounded-md bg-warning-soft px-3 py-2 text-warning' : 'text-ink-2')}>{note}</p>
      ) : null}
    </fieldset>
  );
}

/** What is wrong with the whole form, and the choice when the text was changed somewhere else meanwhile: nothing is overwritten unless the customer says so. `kind`: 'post' or 'reply'. */
export function DraftProblems({ draft, kind, saving }) {
  const t = useT(COMMUNITY_MESSAGES);
  const { conflict, problems } = draft;
  return (
    <>
      {problems.form ? <p role="alert" className="text-label text-loss">{problems.form}</p> : null}
      {conflict ? (
        <div role="alert" className="flex flex-col gap-3 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">
          {conflict.latest ? (
            <>
              <p>{t(`conflict.latest.${kind}`)}</p>
              <p className="max-h-60 overflow-y-auto whitespace-pre-line break-words rounded-md bg-panel px-4 py-3 text-body text-ink">{conflict.latest.body}</p>
              <div className="flex flex-wrap gap-3">
                <Button variant="secondary" onClick={draft.takeLatest} disabled={saving}>{t('conflict.takeLatest')}</Button>
                <Button variant="secondary" onClick={draft.keepMine} loading={saving} loadingLabel={t('saving')}>{t('conflict.keepMine')}</Button>
              </div>
            </>
          ) : (
            <p>{t(`conflict.lost.${kind}`)}</p>
          )}
        </div>
      ) : null}
    </>
  );
}

/** In the place of a form: nobody writes without a community profile. `what` is what the profile is for: 'write' (a post) or 'reply'. */
export function ProfileNeeded({ what }) {
  const t = useT(COMMUNITY_MESSAGES);
  return (
    <EmptyState
      embedded
      title={t(`profileNeeded.${what}`)}
      description={t('profileNeeded.text')}
      action={<ProfileLink to={MY_PROFILE_PATH} className={buttonClass('primary')}><span className="mo-face">{t('profileNeeded.action')}</span></ProfileLink>}
    />
  );
}
