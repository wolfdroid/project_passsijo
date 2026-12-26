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
 * drawn: what was shown is not remembered, and it is masked again after 30 seconds, when the tab is left, and when the value changes.
 * Without `onReveal` the full value is already here and the mask is for the screen (a shoulder, a screen share), not a security boundary. With `onReveal` (staff pages) only the masked value is here and the button asks the server for the full one.
 *
 * @param {object} props
 * @param {string} props.value the full value; with `onReveal`, the value the server masked
 * @param {'email' | 'username'} [props.kind] which mask (utils/credentialMask.js); not used with `onReveal`
 * @param {() => Promise<string>} [props.onReveal] asks for the full value
 * @param {string} props.label what the value is, for the button's accessible name ("Tampilkan Email")
 * @param {string} [props.className]
 */
export function MaskedValue({ value, kind, label, onReveal, className = '' }) {
  const t = useT(COMPONENT_MESSAGES);
  const [asked, setAsked] = useState(null); // { value, full }: the exact value that was asked for, so another person's value starts masked
  const [request, setRequest] = useState(null); // 'pending' | 'failed'
  const shown = asked !== null && asked.value === value;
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
  const reveal = async () => {
    if (!onReveal) return setAsked({ value, full: value });
    if (request === 'pending') return undefined; // one press is one request, and one audit record
    setRequest('pending');
    try {
      setAsked({ value, full: await onReveal() });
      return setRequest(null);
    } catch {
      return setRequest('failed');
    }
  };
  const mask = MASKS[kind] ?? MASKS.username;
  return (
    <span className={`inline-flex min-w-0 flex-wrap items-center gap-x-2 ${className}`.trim()}>
      <span className="min-w-0 break-all" data-masked={shown ? undefined : ''}>{shown ? asked.full : onReveal ? value : mask(value)}</span>
      <button
        type="button"
        aria-pressed={shown}
        aria-busy={request === 'pending'}
        aria-label={t(shown ? 'mask.hideLabel' : 'mask.showLabel', { label })}
        onClick={shown ? () => setAsked(null) : reveal}
        className="mo-tint focus-ring -my-3 inline-flex size-11 shrink-0 items-center justify-center rounded-pill text-primary-ink hover:bg-bg"
      >
        <Icon key={String(shown)} name={shown ? 'visibility-off' : 'visibility'} size={20} className="mo-fade" />
      </button>
      {request === 'failed' ? <span role="alert" className="text-caption font-normal text-loss">{t('mask.failed')}</span> : null}
    </span>
  );
}
