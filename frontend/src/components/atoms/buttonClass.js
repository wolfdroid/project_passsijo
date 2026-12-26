import { cx } from '../../utils/cx.js';

const BASE = 'mo-control mo-tint inline-flex min-h-11 min-w-11 items-center justify-center disabled:cursor-not-allowed';

export const BUTTON_VARIANTS = {
  // The transparent edge of the filled variants: a button that turns from filled to outlined (Ikuti / Mengikuti) keeps its size and eases its edge.
  primary:
    'focus-ring rounded-pill border border-transparent bg-action px-5 text-body font-bold text-on-bright hover:bg-action-hover disabled:bg-action-disabled disabled:text-ink-2 disabled:hover:bg-action-disabled',
  secondary:
    'focus-ring rounded-pill border border-ink-3 bg-panel px-5 text-body font-bold text-ink hover:bg-bg disabled:border-line disabled:text-ink-3 disabled:hover:bg-panel',
  // Staff Console (UX-1B.1): deep-teal primary action and the destructive action. Customer screens keep `primary`.
  // `focus-ring-offset` (not `focus-ring`): the plain ring has 1.91:1 against this teal and 1.18:1 against the danger colour (UX-1B.1R). `aria-busy` (loading) looks like disabled, as in the FigCraft "Memeriksa…" state.
  staff:
    'focus-ring-offset rounded-pill border border-transparent bg-teal-deep px-5 text-body font-bold text-on-deep hover:bg-nav-active disabled:bg-disabled disabled:text-ink-3 disabled:hover:bg-disabled aria-busy:bg-disabled aria-busy:text-ink-3 aria-busy:hover:bg-disabled',
  danger:
    'focus-ring-offset rounded-pill border border-transparent bg-danger px-5 text-body font-bold text-on-deep hover:bg-danger-hover disabled:bg-disabled disabled:text-ink-3 disabled:hover:bg-disabled aria-busy:bg-disabled aria-busy:text-ink-3 aria-busy:hover:bg-disabled',
  link: 'mo-ulink focus-ring -mx-1 rounded-sm bg-transparent px-1 text-label font-bold text-ink underline disabled:text-ink-3 disabled:no-underline',
};

/**
 * The look of a button, for a LINK that is drawn as one (a real button is `<Button>`). Put the words in `<span className="mo-face">`: that is the part a press moves (styles/motion.css).
 *
 * @param {'primary' | 'secondary' | 'link' | 'staff' | 'danger'} [variant='primary']
 * @param {string} [className]
 */
export const buttonClass = (variant = 'primary', className) => cx(BASE, BUTTON_VARIANTS[variant], className);
