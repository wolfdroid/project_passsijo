import { useT } from '../../i18n/index.js';
import { cx } from '../../utils/cx.js';
import { COMPONENT_MESSAGES } from '../messages.js';
import { warnUnknownOption } from '../warn.js';
import { BUTTON_VARIANTS, buttonClass } from './buttonClass.js';
import { Spinner } from './Spinner.jsx';

/**
 * Button with the FigCraft variants. Always has an explicit `type` (default "button").
 * While `loading` the click is ignored but the button stays focusable (aria-busy).
 * A press moves only the face (label and icon) inside the button, so the target keeps its size (styles/motion.css).
 *
 * @param {object} props
 * @param {'primary' | 'secondary' | 'link' | 'staff' | 'danger'} [props.variant='primary'] `staff` and `danger` are for the Staff Console
 * @param {'button' | 'submit' | 'reset'} [props.type='button']
 * @param {boolean} [props.loading=false]
 * @param {string} [props.loadingLabel] replaces the label while loading; "Memproses…" / "Working…" when left out
 * @param {boolean} [props.disabled=false]
 * @param {boolean} [props.fullWidth=false]
 * @param {(event: React.MouseEvent<HTMLButtonElement>) => void} [props.onClick]
 * @param {React.ReactNode} props.children text label (icon-only buttons need aria-label)
 * @param {string} [props.className]
 */
export function Button({
  variant = 'primary',
  type = 'button',
  loading = false,
  loadingLabel,
  disabled = false,
  fullWidth = false,
  onClick,
  children,
  className,
  ...rest
}) {
  const known = Object.hasOwn(BUTTON_VARIANTS, variant) ? variant : 'primary';
  if (known !== variant) warnUnknownOption('Button', 'variant', variant, 'primary');
  const t = useT(COMPONENT_MESSAGES);
  const blocked = disabled || loading;
  const handleClick = (event) => {
    if (blocked) {
      event.preventDefault();
      return;
    }
    onClick?.(event);
  };

  return (
    <button
      type={type}
      disabled={disabled}
      aria-busy={loading ? 'true' : undefined}
      onClick={handleClick}
      className={buttonClass(known, cx(fullWidth && 'w-full', className))}
      {...rest}
    >
      <span className="mo-face">
        {loading ? (
          <>
            <Spinner size="sm" decorative />
            {loadingLabel ?? t('working')}
          </>
        ) : (
          children
        )}
      </span>
    </button>
  );
}
