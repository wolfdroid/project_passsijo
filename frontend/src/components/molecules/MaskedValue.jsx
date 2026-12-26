import { useEffect, useState } from 'react';
import { Icon } from '../atoms/Icon.jsx';
import { useT } from '../../i18n/index.js';
import { MASKS } from '../../utils/credentialMask.js';
import { COMPONENT_MESSAGES } from '../messages.js';

/** How long a value stays readable after "Tampilkan". */
const HIDE_AFTER_MS = 30_000;

/**
 * A piece of sign-in data (an e-mail address, a user name) that is masked until the reader asks to see it (molecule).
 * "r***@e***.test" with an eye button named "Tampilkan …"; the button shows the full value and becomes "Sembunyikan …" (an icon, so it has one size in both languages). It starts masked every time it is
 * drawn: what was shown is not remembered, and it is masked again after 30 seconds, when the tab is left, and when the value changes. The mask is for the screen (a shoulder, a screen share), not a security boundary.
 *
 * @param {object} props
 * @param {string} props.value the full value
 * @param {'email' | 'username'} props.kind which mask (utils/credentialMask.js)
 * @param {string} props.label what the value is, for the button's accessible name ("Tampilkan Email")
 * @param {string} [props.className]
 */
export function MaskedValue({ value, kind, label, className = '' }) {
  const t = useT(COMPONENT_MESSAGES);
  const [asked, setAsked] = useState(null); // the exact value that was asked for: another person's value starts masked
  const shown = asked !== null && asked === value;
  useEffect(() => {
    if (!shown) return undefined;
    const hide = () => setAsked(null);
    const hideWithTab = () => { if (document.visibilityState === 'hidden') hide(); };
    const timer = setTimeout(hide, HIDE_AFTER_MS);
    document.addEventListener('visibilitychange', hideWithTab);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', hideWithTab);
    };
  }, [shown]);
  const mask = MASKS[kind] ?? MASKS.username;
  return (
    <span className={`inline-flex min-w-0 flex-wrap items-center gap-x-2 ${className}`.trim()}>
      <span className="min-w-0 break-all" data-masked={shown ? undefined : ''}>{shown ? value : mask(value)}</span>
      <button
        type="button"
        aria-pressed={shown}
        aria-label={t(shown ? 'mask.hideLabel' : 'mask.showLabel', { label })}
        onClick={() => setAsked(shown ? null : value)}
        className="mo-tint focus-ring -my-3 inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-primary-ink hover:bg-bg"
      >
        <Icon name={shown ? 'visibility-off' : 'visibility'} size={20} />
      </button>
    </span>
  );
}
