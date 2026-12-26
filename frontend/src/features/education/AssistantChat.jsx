import { useEffect, useId, useRef, useState } from 'react';
import { Button, Disclosure, FormField, Icon, IconButton, InlineNotice, PendingDots, TextInput } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { EDUCATION_MESSAGES } from './messages.js';
import { useAskQuestion } from './useAskQuestion.js';

const SAMPLES = [1, 2, 3, 4];

function describeProblem(error, t) {
  if (error.code === 'TOO_MANY_QUESTIONS') return t('problem.limit');
  if (['SERVICE_PAUSED', 'CAPABILITY_DISABLED'].includes(error.code)) return t('problem.paused');
  return t('problem.failed');
}

function Source({ source }) {
  const t = useT(EDUCATION_MESSAGES);
  return (
    <li>
      <Disclosure
        label={(
          <span className="min-w-0 py-2">
            <span className="block break-words text-body text-ink">{source.sectionTitle}</span>
            <span className="block break-words font-normal">{source.versionNo === null ? source.documentTitle : t('version', { title: source.documentTitle, version: source.versionNo })}</span>
          </span>
        )}
      >
        <p className="whitespace-pre-line break-words text-label text-ink-2">{source.excerpt}{source.truncated ? '…' : null}</p>
        {source.publisher ? <p className="text-caption text-ink-2">{t('publisher', { name: source.publisher })}</p> : null}
        {source.sourceUrl ? <a href={source.sourceUrl} target="_blank" rel="noopener noreferrer" className="mo-ulink focus-ring inline-flex min-h-11 items-center self-start rounded-sm text-label font-bold text-ink underline">{t('openSource')}</a> : null}
      </Disclosure>
    </li>
  );
}

/** One question and, when it has come, its answer: drawn as plain text, with its sources. */
function Turn({ turn: { question, answer, error } }) {
  const t = useT(EDUCATION_MESSAGES);
  return (
    <article aria-label={question} className="flex flex-col gap-3">
      <p className="ml-auto max-w-[85%] break-words rounded-lg bg-primary-soft px-4 py-2 text-body text-ink">{question}</p>
      {!answer && !error ? <p className="flex items-center gap-2 text-label text-ink-2"><PendingDots />{t('asking')}</p> : null}
      {error ? <InlineNotice tone="error">{describeProblem(error, t)}</InlineNotice> : null}
      {answer ? (
        <div className="min-w-0 rounded-lg bg-bg p-4">
          {answer.answer ? <p className="mb-3 whitespace-pre-line break-words text-body text-ink">{answer.answer}</p> : null}
          <p className={answer.answer ? 'text-caption text-ink-2' : 'text-body text-ink'}>{answer.notice}</p>
          {answer.citations.length > 0 ? (
            <>
              <h3 className="mt-4 text-label font-bold text-ink">{t('sources')}</h3>
              <ol className="mt-1 divide-y divide-line">
                {answer.citations.map((source, index) => <Source key={index} source={source} />)}
              </ol>
            </>
          ) : null}
        </div>
      ) : null}
    </article>
  );
}

/**
 * The learning assistant: a round button in the corner of every customer page, and the chat it opens above it. Below 1280px the closed button would cover the page, so the menu of the layout opens the chat there. It is not a dialog: the page beside it stays usable, so only the button and Escape close it.
 * The layout draws it, so the chat stays when the customer closes it or goes to another page. The server keeps no conversation: a question is sent with the last answers of this chat.
 *
 * @param {{ open: boolean, onOpenChange: (open: boolean) => void, menuButton: React.RefObject<HTMLElement | null> }} props
 */
export function AssistantChat({ open, onOpenChange, menuButton }) {
  const t = useT(EDUCATION_MESSAGES);
  const { turns, busy, ask } = useAskQuestion();
  const [text, setText] = useState('');
  const [tooShort, setTooShort] = useState(false);
  const panelId = useId();
  const button = useRef(null);
  const input = useRef(null);
  const log = useRef(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (open) input.current.focus();
    else if (wasOpen.current) {
      // only one of the two is on screen, and a hidden button does not take the focus
      menuButton.current.focus();
      button.current.focus();
    }
    wasOpen.current = open;
  }, [open, menuButton]);
  useEffect(() => {
    if (open && turns.length > 0) log.current.scrollTop = log.current.lastElementChild.offsetTop - 16; // the newest question on top, so a long answer is read from its start
  }, [open, turns]);

  const submit = async (value) => {
    if (busy) return;
    const question = value.trim();
    setTooShort(question.length < 2);
    if (question.length < 2) return;
    setText('');
    if (!(await ask(question))) setText(question);
  };

  return (
    <div
      className="fixed bottom-4 right-3 z-20"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && open) onOpenChange(false);
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={t('title')}
        data-tip={t('title')}
        onClick={() => onOpenChange(!open)}
        className={`mo-control mo-tint focus-ring size-14 items-center justify-center rounded-pill bg-action text-on-bright shadow-card hover:bg-action-hover ${open ? 'inline-flex' : 'mo-tip mo-tip-end hidden xl:inline-flex'}`}
      >
        <span className="mo-face"><Icon name={open ? 'close' : 'smart-toy'} size={28} /></span>
      </button>
      {open ? (
        <section id={panelId} aria-label={t('title')} className="mo-sheet fixed inset-x-3 bottom-20 top-4 flex flex-col overflow-hidden rounded-card border border-line bg-panel shadow-overlay sm:left-auto sm:top-auto sm:h-[min(34rem,calc(100dvh-6rem))] sm:w-96">
          <h2 className="flex items-center gap-3 border-b border-line px-5 py-4 text-sub font-bold text-ink"><Icon name="smart-toy" className="text-primary" />{t('title')}</h2>
          <div ref={log} role="log" className="relative flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
            <div>
              <p className="text-body text-ink">{t('lead')}</p>
              <h3 id={`${panelId}-samples`} className="mt-4 text-label font-bold text-ink">{t('samples')}</h3>
              <ul aria-labelledby={`${panelId}-samples`} className="mt-2 flex flex-col items-start gap-2">
                {SAMPLES.map((n) => <li key={n}><Button variant="secondary" onClick={() => submit(t(`sample.${n}`))} className="py-2 text-left text-label font-normal">{t(`sample.${n}`)}</Button></li>)}
              </ul>
            </div>
            {turns.map((turn, index) => <Turn key={index} turn={turn} />)}
          </div>
          <form noValidate aria-busy={busy ? 'true' : undefined} onSubmit={(event) => { event.preventDefault(); input.current.focus(); submit(text); }} className="border-t border-line px-5 py-4">
            <FormField label={t('question')} hideLabel error={tooShort ? t('tooShort') : undefined} hint={t('privacy')}>
              {(control) => (
                <TextInput
                  {...control}
                  ref={input}
                  value={text}
                  onChange={(event) => setText(event.target.value)}
                  readOnly={busy}
                  maxLength={300}
                  autoComplete="off"
                  placeholder={t('question')}
                  endAdornment={<IconButton type="submit" icon="send" size={20} variant="accent" label={t('ask')} aria-disabled={busy ? 'true' : undefined} className="-mr-3" />}
                />
              )}
            </FormField>
          </form>
        </section>
      ) : null}
    </div>
  );
}
