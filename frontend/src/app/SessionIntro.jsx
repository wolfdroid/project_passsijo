import { useState } from 'react';
import { useT } from '../i18n/index.js';
import { SHELL_MESSAGES } from './layouts/messages.js';

const BARS = [
  { height: 24, color: 'bg-primary', offset: '0ms' },
  { height: 44, color: 'bg-orange', offset: '60ms' },
  { height: 32, color: 'bg-proposal', offset: '120ms' },
];

/** The fine arcs behind the mark: one short turn, then they rest. */
function Orbit() {
  return (
    <svg viewBox="0 0 320 320" aria-hidden="true" className="mo-orbit pointer-events-none absolute inset-0 m-auto size-80 text-primary">
      <g fill="none" stroke="currentColor">
        <circle cx="160" cy="160" r="128" opacity="0.22" />
        <circle cx="160" cy="160" r="154" opacity="0.14" />
        <path d="M32 160a128 128 0 0 1 128-128" strokeWidth="2" strokeLinecap="round" />
      </g>
      <circle cx="32" cy="160" r="4" fill="currentColor" />
      <circle cx="293" cy="238" r="4" className="fill-orange" />
    </svg>
  );
}

/**
 * The waiting screen of the FIRST session check (motion guide A15, L07, P09). The guard shows it while the store says "checking" and takes it away the moment there is an answer: nothing waits for the
 * artwork, nothing private is mounted under it, and it starts no check itself. "Lewati animasi" only hides the artwork; the check goes on, so the words stay.
 */
export function SessionIntro() {
  const [skipped, setSkipped] = useState(false);
  const t = useT(SHELL_MESSAGES);
  return (
    <section aria-label={t('intro.label')} className="relative flex min-h-96 flex-col items-center justify-center gap-4 overflow-hidden text-center">
      {skipped ? null : (
        <>
          <Orbit />
          <span aria-hidden="true" data-testid="session-intro-mark" className="flex h-11 items-end gap-2">
            {BARS.map((bar) => <span key={bar.height} className={`mo-piece w-3 rounded-pill ${bar.color}`} style={{ height: bar.height, '--mo-offset': bar.offset }} />)}
          </span>
        </>
      )}
      <p className="text-page font-bold text-ink">BIONS</p>
      <p role="status" className="text-body text-ink-2">{t('checking')}</p>
      <button
        type="button"
        aria-disabled={skipped ? 'true' : undefined}
        onClick={() => setSkipped(true)}
        className="mo-ulink focus-ring relative min-h-11 rounded-sm px-3 text-label font-bold text-ink underline aria-disabled:cursor-default aria-disabled:text-ink-3 aria-disabled:no-underline"
      >
        {t(skipped ? 'intro.waiting' : 'intro.skip')}
      </button>
    </section>
  );
}
