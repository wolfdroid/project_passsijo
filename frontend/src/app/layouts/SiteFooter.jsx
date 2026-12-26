import { useT } from '../../i18n/index.js';
import { cx } from '../../utils/cx.js';
import { BrandLogo } from './BrandLogo.jsx';
import { SHELL_MESSAGES } from './messages.js';

const BASE = import.meta.env.BASE_URL;

/** "Produk simulasi dari" and the logo of BNI Sekuritas, side by side on the dark teal: at the foot of the pages and of the staff sidebar. */
export function ProductOf({ className }) {
  const t = useT(SHELL_MESSAGES);
  return (
    <div className={cx('grid grid-cols-[minmax(0,auto)_auto] items-center justify-start gap-4', className)}>
      <p className="text-balance text-caption text-nav-ink">{t('staff.productOf')}</p>
      <div className="border-l border-nav-ink/40 pl-4">
        <img src={`${BASE}assets/brand/logo_bnisek_white.png`} alt="BNI Sekuritas" width={83} height={40} className="h-10 w-auto" />
      </div>
    </div>
  );
}

/**
 * The foot of the public and customer pages: BIONS, the disclaimer, and whose product it is, in one line on a wide screen and under each other on a narrow one.
 * The layouts draw it AFTER their full-height page, so on every page, short or long, it is the same line at the end of the scroll.
 *
 * @param {object} props
 * @param {string} props.frameClass the width and padding of the page frame (the layout's)
 * @param {string} props.disclaimer
 * @param {React.ReactNode} [props.children] a note beside the disclaimer
 */
export function SiteFooter({ frameClass, disclaimer, children }) {
  return (
    <footer className="bg-teal-deep text-nav-ink">
      <div className={cx(frameClass, 'flex flex-col items-start gap-4 py-6 text-caption lg:flex-row lg:items-center lg:gap-8')}>
        <BrandLogo tone="white" className="h-9 w-auto shrink-0" />
        <p className="flex-1">{disclaimer}</p>
        {children}
        <ProductOf className="shrink-0" />
      </div>
    </footer>
  );
}
