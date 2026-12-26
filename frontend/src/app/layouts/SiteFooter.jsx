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
 * The foot of the public and customer pages: BIONS, the disclaimer, and whose product it is, in three columns on a wide screen and under each other on a narrow one.
 *
 * @param {object} props
 * @param {string} props.frameClass the width and padding of the page frame (the layout's)
 * @param {string} props.disclaimer
 * @param {React.ReactNode} [props.children] a note under the disclaimer
 */
export function SiteFooter({ frameClass, disclaimer, children }) {
  return (
    <footer className="bg-teal-deep text-nav-ink">
      <div className={cx(frameClass, 'grid items-center gap-x-12 gap-y-6 py-8 lg:grid-cols-[auto_minmax(0,1fr)_auto]')}>
        <BrandLogo tone="white" className="h-9 w-auto" />
        <div className="flex max-w-[640px] flex-col items-start gap-3 text-label">
          <p>{disclaimer}</p>
          {children}
        </div>
        <ProductOf />
      </div>
    </footer>
  );
}
