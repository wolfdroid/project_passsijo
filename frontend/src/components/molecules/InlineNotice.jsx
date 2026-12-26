import { useT } from '../../i18n/index.js';
import { cx } from '../../utils/cx.js';
import { Button } from '../atoms/Button.jsx';
import { COMPONENT_MESSAGES } from '../messages.js';

const TONES = {
  success: { box: 'mo-enter bg-primary-soft text-primary-ink', role: 'status' },
  info: { box: 'bg-bg text-ink-2', role: 'status' },
  uncertain: { box: 'bg-warning-soft text-warning', role: 'alert' },
  error: { box: 'bg-loss-soft text-loss', role: 'alert' },
};

/**
 * A short message about what just happened, next to the thing it is about (Batch 17b): the result of an action, in words. The tone is also said in text (never colour alone):
 * a "Berhasil", "Info", "Belum pasti" or "Gagal" label comes first. Success and info are announced politely (`role="status"`), "Belum pasti" and "Gagal" at once (`role="alert"`).
 * "Belum pasti" is for an outcome that could not be established: it is never worded as done or as failed. An optional action (a button the caller names) and a dismiss button are
 * part of it; both only call what the caller gives. It fetches nothing and keeps nothing.
 *
 * @param {object} props
 * @param {'success' | 'info' | 'uncertain' | 'error'} props.tone
 * @param {React.ReactNode} props.children the message
 * @param {{ label: string, onClick: () => void, disabled?: boolean }} [props.action]
 * @param {() => void} [props.onDismiss]
 * @param {string} [props.className]
 */
export function InlineNotice({ tone, children, action, onDismiss, className }) {
  const t = useT(COMPONENT_MESSAGES);
  const known = Object.hasOwn(TONES, tone ?? '') ? tone : 'info';
  const spec = TONES[known];
  return (
    <div role={spec.role} className={cx('flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md px-4 py-3 text-label', spec.box, className)}>
      <p className="min-w-0 flex-1"><span className="font-bold">{t(`notice.${known}`)}: </span>{children}</p>
      {action ? <Button variant="link" onClick={action.onClick} disabled={action.disabled === true}>{action.label}</Button> : null}
      {onDismiss ? <Button variant="link" onClick={onDismiss}>{t('notice.close')}</Button> : null}
    </div>
  );
}
