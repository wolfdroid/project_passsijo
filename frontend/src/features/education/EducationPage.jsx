import { useEffect, useRef, useState } from 'react';
import { Button, FormField, InlineNotice, LoadingState, TextInput } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { EDUCATION_MESSAGES } from './messages.js';

const SAMPLES = [1, 2, 3, 4];
const CARD = 'min-w-0 rounded-card bg-panel p-5 sm:p-8';

function describeProblem(error, t) {
  if (error.status === 429) return t('problem.limit', { minutes: Math.max(1, Math.ceil((error.retryAfterSeconds ?? 60) / 60)) });
  if (error.code === 'SERVICE_PAUSED') return t('problem.paused');
  return t('problem.failed');
}

function Source({ source }) {
  const t = useT(EDUCATION_MESSAGES);
  return (
    <li>
      <details>
        <summary className="focus-ring min-h-11 cursor-pointer rounded-sm py-2 text-body text-ink">
          <span className="font-bold">{source.sectionTitle}</span>
          <span className="block text-label text-ink-2">{source.versionNo === null ? source.documentTitle : t('version', { title: source.documentTitle, version: source.versionNo })}</span>
        </summary>
        <p className="whitespace-pre-line break-words pb-2 text-label text-ink-2">{source.excerpt}{source.truncated ? '…' : null}</p>
        {source.publisher ? <p className="pb-2 text-caption text-ink-2">{t('publisher', { name: source.publisher })}</p> : null}
        {source.sourceUrl ? <a href={source.sourceUrl} target="_blank" rel="noopener noreferrer" className="mo-ulink focus-ring inline-flex min-h-11 items-center rounded-sm text-label font-bold text-ink underline">{t('openSource')}</a> : null}
      </details>
    </li>
  );
}

/**
 * The learning assistant: a question, or one of the samples, and the answer to the latest one with its sources. It keeps no conversation, because the server has none.
 * The answer is drawn as plain text. When it arrives focus moves to it, so a keyboard or screen reader user is taken to the result.
 *
 * @param {{ assistant: ReturnType<typeof import('./useAskQuestion.js').useAskQuestion> }} props
 */
export function EducationPage({ assistant }) {
  const t = useT(EDUCATION_MESSAGES);
  const { busy, question, answer, error, ask } = assistant;
  const [text, setText] = useState('');
  const [tooShort, setTooShort] = useState(false);
  const input = useRef(null);
  const result = useRef(null);

  useEffect(() => {
    if (!answer && !error) return;
    result.current?.focus();
    result.current?.scrollIntoView?.({ block: 'nearest' }); // focus alone does not scroll when it is already here (Safari does not focus a tapped button)
  }, [answer, error]);

  const submit = (value) => {
    if (busy) return;
    const trimmed = value.trim();
    setText(value);
    setTooShort(trimmed.length < 3);
    if (trimmed.length < 3) input.current?.focus();
    else ask(trimmed);
  };

  return (
    <div className="flex flex-col gap-6">
      <header className="mt-2">
        <h1 className="text-page font-bold text-ink">{t('title')}</h1>
        <p className="mt-1 text-body text-ink-2">{t('lead')}</p>
      </header>

      <div className={CARD}>
        <form noValidate aria-busy={busy ? 'true' : undefined} onSubmit={(event) => { event.preventDefault(); submit(text); }} className="flex flex-col gap-4">
          <FormField label={t('question')} required error={tooShort ? t('tooShort') : undefined} hint={t('privacy')}>
            {(control) => <TextInput {...control} ref={input} value={text} onChange={(event) => setText(event.target.value)} readOnly={busy} maxLength={300} autoComplete="off" />}
          </FormField>
          <Button type="submit" loading={busy} loadingLabel={t('asking')} className="self-start">{t('ask')}</Button>
        </form>
        <h2 id="education-samples" className="mt-6 text-label font-bold text-ink">{t('samples')}</h2>
        <ul aria-labelledby="education-samples" className="mt-3 flex flex-wrap gap-3">
          {SAMPLES.map((n) => <li key={n}><Button variant="secondary" onClick={() => submit(t(`sample.${n}`))}>{t(`sample.${n}`)}</Button></li>)}
        </ul>
      </div>

      {busy ? <LoadingState label={t('asking')} shape="text" rows={3} /> : null}
      <div ref={result} tabIndex={-1} className="outline-none">
        {error ? <InlineNotice tone="error">{describeProblem(error, t)}</InlineNotice> : null}
        {answer ? (
          <section aria-labelledby="education-answer" className={CARD}>
            <h2 id="education-answer" className="break-words text-section text-ink">{question}</h2>
            {answer.answer ? <p className="mt-4 whitespace-pre-line break-words text-body text-ink">{answer.answer}</p> : null}
            <p className={answer.answer ? 'mt-4 text-label text-ink-2' : 'mt-4 text-body text-ink'}>{answer.notice}</p>
            {answer.citations.length > 0 ? (
              <>
                <h3 className="mt-6 text-sub font-bold text-ink">{t('sources')}</h3>
                <ol className="mt-2 divide-y divide-line">
                  {answer.citations.map((source, index) => <Source key={index} source={source} />)}
                </ol>
              </>
            ) : null}
          </section>
        ) : null}
      </div>
    </div>
  );
}
