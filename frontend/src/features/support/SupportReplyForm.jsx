import { useEffect, useId, useRef } from 'react';
import { Button, FormField, InlineNotice } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { SUPPORT_MESSAGES } from './messages.js';
import { SupportCard } from './SupportCard.jsx';

const AREA = 'mo-tint w-full rounded-md border border-ink-3 bg-panel px-4 py-3 text-body text-ink focus-box min-h-28 resize-y disabled:cursor-not-allowed disabled:border-line disabled:bg-disabled disabled:text-ink-3';

/**
 * "Balas" on an ongoing case (Batch 19c): one message box and one button. It exists only for a case that takes replies (OPEN or ASSIGNED: the page decides); a finished case shows no form. It draws the state of the hook it is given
 * (useReplySupportCase) and fetches nothing. The text is never changed; while the write is on the wire the box and the button wait. A refused check names the problem and focuses the box. After a reply that was not answered the notice
 * says so and that the thread was read again; nothing is sent again by itself. There is no close, reopen, priority, delete or attachment control.
 *
 * @param {{ reply: ReturnType<typeof import('./useReplySupportCase.js').useReplySupportCase> }} props
 */
export function SupportReplyForm({ reply }) {
  const { text, phase, errors, notice, kind, sent, focusSeq } = reply;
  const box = useRef(null);
  const notes = useRef(null);
  const wasSubmitting = useRef(false);
  const statusId = useId();
  const t = useT(SUPPORT_MESSAGES);
  const submitting = phase === 'submitting';

  useEffect(() => {
    if (focusSeq > 0 && errors.body) box.current?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new refused check moves focus
  }, [focusSeq]);

  // the box and the button wait while the write is on the wire, which drops focus: when it is over, focus goes to the result (so a keyboard or screen-reader user lands where the news is)
  useEffect(() => {
    if (submitting) {
      wasSubmitting.current = true;
      return;
    }
    if (!wasSubmitting.current) return;
    wasSubmitting.current = false;
    (sent || notice ? notes.current : box.current)?.focus();
  }, [submitting, sent, notice]);

  return (
    <SupportCard labelledBy="balas-title">
      <h2 id="balas-title" className="text-section text-ink">{t('reply.title')}</h2>
      <form
        aria-labelledby="balas-title"
        aria-busy={submitting ? 'true' : undefined}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          reply.submit();
        }}
        className="mt-4 flex flex-col gap-4"
      >
        <FormField label={t('reply.label')} required error={errors.body} hint={t('reply.hint')}>
          {({ invalid, ...control }) => (
            <textarea {...control} ref={box} aria-invalid={invalid ? 'true' : undefined} disabled={submitting} value={text} onChange={(event) => reply.setText(event.target.value)} rows={5} autoComplete="off" className={AREA} />
          )}
        </FormField>
        <div ref={notes} tabIndex={-1} className="flex flex-col gap-4 outline-none">
        {sent ? <p id={statusId} role="status" className="rounded-md bg-primary-soft px-4 py-3 text-label text-ink">{t('reply.sent')}</p> : null}
        {notice ? (
          <InlineNotice tone={kind === 'uncertain' ? 'uncertain' : 'error'}>{notice}</InlineNotice>
        ) : null}
        </div>
        <div className="flex justify-end">
          <Button type="submit" loading={submitting} loadingLabel={t('sending')}>{t('reply.send')}</Button>
        </div>
      </form>
    </SupportCard>
  );
}
