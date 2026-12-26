import { useId } from 'react';
import { cx } from '../../utils/cx.js';
import { Icon } from '../atoms/Icon.jsx';
import { RequiredMark } from '../atoms/RequiredMark.jsx';

/**
 * Label + control + hint/error as one unit. The control is rendered through a function so
 * the wiring (id, aria-describedby, aria-required, invalid) is explicit and can be spread
 * straight onto a TextInput:
 *
 *   <FormField label="Email" error={error}>
 *     {(control) => <TextInput {...control} value={value} onChange={onChange} />}
 *   </FormField>
 *
 * An error replaces the hint and is announced with role="alert".
 *
 * `required` is announced with `aria-required` and a RequiredMark after the label. It does NOT set the
 * native `required` attribute, so the browser's own validation bubble never competes with the
 * app's validation messages. A caller that really wants native validation can pass `required`
 * to the TextInput itself.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {string} [props.error]
 * @param {string} [props.hint]
 * @param {boolean} [props.required=false] adds the RequiredMark and aria-required
 * @param {(control: { id: string, 'aria-describedby': string | undefined, 'aria-required': 'true' | undefined, invalid: boolean }) => React.ReactNode} props.children
 * @param {string} [props.className]
 * @param {boolean} [props.hideLabel=false] the label is read out but not shown: for a field whose placeholder and place already say what it is (the post box of the feed)
 */
export function FormField({ label, error, hint, required = false, hideLabel = false, children, className }) {
  const id = useId();
  const messageId = `${id}-message`;
  const hasError = Boolean(error);
  const message = hasError ? error : hint;
  const describedBy = message ? messageId : undefined;

  return (
    <div className={cx('flex flex-col gap-2', className)}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : 'text-label text-ink'}>
        {label}
        {required ? <RequiredMark /> : null}
      </label>
      {children({
        id,
        'aria-describedby': describedBy,
        'aria-required': required ? 'true' : undefined,
        invalid: hasError,
      })}
      {hasError ? (
        <p id={messageId} role="alert" className="flex items-start gap-1.5 text-label text-loss">
          <Icon name="info" size={16} className="mt-px" />
          <span>{error}</span>
        </p>
      ) : hint ? (
        <p id={messageId} className="min-h-4.5 text-caption text-ink-2">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
