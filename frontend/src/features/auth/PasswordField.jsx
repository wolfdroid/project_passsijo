import { useState } from 'react';
import { FormField, Icon, TextInput } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { AUTH_MESSAGES } from './messages.js';

/**
 * A password input with its label, its message and an eye button that shows or hides it (molecule of the sign-in and registration forms: FormField + TextInput).
 * The visibility is local to the field and starts hidden. Nothing here reads, keeps or logs the value: it belongs to the parent.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {string} props.value
 * @param {(event: React.ChangeEvent<HTMLInputElement>) => void} props.onChange
 * @param {string} [props.error]
 * @param {string} [props.hint]
 * @param {string} [props.autoComplete='new-password']
 * @param {string} [props.name='password']
 * @param {boolean} [props.disabled=false]
 * @param {React.Ref<HTMLInputElement>} [props.inputRef]
 * @param {boolean} [props.invalid=false] marks the box without a message (the sign-in form says it in one notice)
 * @param {number} [props.maxLength]
 * @param {string} [props.describedBy] id of more text about the field (the registration form's password checklist)
 */
export function PasswordField({ label, value, onChange, error, hint, autoComplete = 'new-password', name = 'password', disabled = false, inputRef, invalid = false, maxLength, describedBy }) {
  const [visible, setVisible] = useState(false);
  const t = useT(AUTH_MESSAGES);
  return (
    <FormField label={label} required error={error} hint={hint}>
      {(control) => (
        <TextInput
          {...control}
          invalid={control.invalid || invalid}
          icon="lock"
          maxLength={maxLength}
          aria-describedby={[control['aria-describedby'], describedBy].filter(Boolean).join(' ') || undefined}
          ref={inputRef}
          name={name}
          type={visible ? 'text' : 'password'}
          autoComplete={autoComplete}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          disabled={disabled}
          value={value}
          onChange={onChange}
          endAdornment={(
            <button
              type="button"
              aria-pressed={visible}
              aria-label={t(visible ? 'login.hidePassword' : 'login.showPassword')}
              onClick={() => setVisible((current) => !current)}
              className="mo-tint focus-ring -mr-3 flex size-11 items-center justify-center rounded-pill text-ink-2 hover:bg-bg hover:text-primary-ink"
            >
              <Icon key={String(visible)} name={visible ? 'visibility-off' : 'visibility'} size={20} className="mo-fade" />
            </button>
          )}
        />
      )}
    </FormField>
  );
}
