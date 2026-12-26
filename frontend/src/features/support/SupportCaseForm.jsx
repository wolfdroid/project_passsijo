import { useEffect, useId, useRef } from 'react';
import { Button, FormField, InlineNotice, TextInput } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { SUPPORT_MESSAGES } from './messages.js';
import { SupportCard } from './SupportCard.jsx';
import { SupportLink } from './SupportLink.jsx';
import { TOPIC_CHOICES } from './supportModel.js';

const AREA = 'mo-tint w-full rounded-md border border-ink-3 bg-panel px-4 text-body text-ink focus-box disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-ink-3';

/**
 * "Kirim pertanyaan" (FigCraft s45, right card; Batch 19c): topic, title and message, the warning of the design, and "Kirim pertanyaan". It draws the state of the hook it is given (useOpenSupportCase) and fetches nothing: the draft is the
 * hook's, memory only. What the customer typed is never changed. While the write is on the wire the fields and the button wait (aria-busy), so a second click sends nothing. A refused check names the field and moves focus to the first one.
 * After a write that was not answered the form says so in words (role=alert), keeps the draft, and offers the read-only check ("Periksa daftar pertanyaan"), the cases that MAY be this one (as evidence, never opened for the customer), and
 * "Buang draf"; "Kirim pertanyaan" waits until a check was made. The account picker of the design is not drawn (the contract has no account on a case) and no order or transfer can be linked (decisions D-S5, D-S6).
 *
 * @param {{ create: ReturnType<typeof import('./useOpenSupportCase.js').useOpenSupportCase> }} props
 */
export function SupportCaseForm({ create }) {
  const { draft, phase, errors, notice, kind, found, coverage, checked, focusSeq } = create;
  const partial = coverage !== null && coverage.total > coverage.looked;
  const hintId = useId();
  const t = useT(SUPPORT_MESSAGES);
  const refs = { category: useRef(null), subject: useRef(null), message: useRef(null) };
  const notes = useRef(null);
  const wasSubmitting = useRef(false);
  const submitting = phase === 'submitting';
  const uncertain = phase === 'uncertain';
  const waitsForCheck = uncertain && !checked;

  useEffect(() => {
    if (focusSeq === 0) return;
    const first = ['category', 'subject', 'message'].find((name) => errors[name]);
    if (first) refs[first].current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new refused check moves focus
  }, [focusSeq]);

  // the fields and the button wait while the write is on the wire, which drops focus: when it is over, focus goes to the result (the notice, or the unclear-outcome box)
  useEffect(() => {
    if (submitting) {
      wasSubmitting.current = true;
      return;
    }
    if (!wasSubmitting.current) return;
    wasSubmitting.current = false;
    notes.current?.focus();
  }, [submitting, notice, uncertain]);

  const discard = () => {
    create.discard();
    refs.category.current?.focus(); // the box that held the button is gone: focus goes back to the start of the form
  };

  return (
    <SupportCard labelledBy="kirim-pertanyaan-title">
      <h2 id="kirim-pertanyaan-title" className="text-section text-ink">{t('form.title')}</h2>
      <form
        aria-labelledby="kirim-pertanyaan-title"
        aria-busy={submitting ? 'true' : undefined}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          create.submit();
        }}
        className="mt-6 flex flex-col gap-5"
      >
        <FormField label={t('form.topic')} required error={errors.category}>
          {({ invalid, ...control }) => (
            <select {...control} ref={refs.category} aria-invalid={invalid ? 'true' : undefined} disabled={submitting} value={draft.category} onChange={(event) => create.setField('category', event.target.value)} className={`${AREA} h-12`}>
              <option value="">{t('form.chooseTopic')}</option>
              {TOPIC_CHOICES.map((value) => <option key={value} value={value}>{t(`category.${value}`)}</option>)}
            </select>
          )}
        </FormField>
        <FormField label={t('form.subject')} required error={errors.subject} hint={t('form.subjectHint')}>
          {(control) => <TextInput {...control} ref={refs.subject} disabled={submitting} value={draft.subject} onChange={(event) => create.setField('subject', event.target.value)} autoComplete="off" />}
        </FormField>
        <FormField label={t('form.message')} required error={errors.message} hint={t('form.messageHint')}>
          {({ invalid, ...control }) => (
            <textarea {...control} ref={refs.message} aria-invalid={invalid ? 'true' : undefined} disabled={submitting} value={draft.message} onChange={(event) => create.setField('message', event.target.value)} rows={6} autoComplete="off" className={`${AREA} min-h-32 resize-y py-3`} />
          )}
        </FormField>
        <p className="rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('form.noSecrets')}</p>

        <div ref={notes} tabIndex={-1} className="flex flex-col gap-5 outline-none">
        {notice && !uncertain ? (
          <InlineNotice tone="error">
            {notice}
            {kind === 'session' ? <> <SupportLink to="/login">{t('form.signIn')}</SupportLink></> : null}
          </InlineNotice>
        ) : null}

        {uncertain ? (
          <div role="alert" className="flex flex-col gap-3 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">
            <p>{notice ?? t('write.uncertain.open')}</p>
            <p>{t('form.keep')}</p>
            <div className="flex flex-wrap gap-3">
              <Button variant="secondary" onClick={create.check}>{t('form.check')}</Button>
              <Button variant="secondary" onClick={discard}>{t('form.discard')}</Button>
            </div>
            {checked ? (
              <div role="status" className="text-ink">
                {found === null ? <p>{t('form.noList')}</p> : found.length === 0 ? <p>{t('form.noMatch')}</p> : (
                  <>
                    <p>{t('form.matches')}</p>
                    <ul className="mt-2 flex flex-col gap-1">
                      {found.map((item) => <li key={item.id}><SupportLink to={`/app/support/${item.id}`}>{t('form.open', { number: item.number, subject: item.subject })}</SupportLink></li>)}
                    </ul>
                  </>
                )}
                {partial ? <p className="mt-2">{t('form.partial', { looked: coverage.looked, total: coverage.total })}</p> : null}
              </div>
            ) : null}
          </div>
        ) : null}

        </div>

        <div className="flex flex-col items-end gap-2">
          <Button type="submit" loading={submitting} loadingLabel={t('sending')} disabled={waitsForCheck} aria-describedby={waitsForCheck ? hintId : undefined}>{t('form.send')}</Button>
          {waitsForCheck ? <p id={hintId} className="text-caption text-ink-2">{t('form.checkFirst')}</p> : null}
        </div>
      </form>
    </SupportCard>
  );
}
