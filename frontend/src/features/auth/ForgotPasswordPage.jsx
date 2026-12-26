import { useT } from '../../i18n/index.js';
import { AuthIllustration } from './AuthArt.jsx';
import { AUTH_MESSAGES } from './messages.js';

/** A plain link, for when no router link is given (tests, a page drawn on its own). */
function PlainLink({ to, className, children }) {
  return <a href={to} className={className}>{children}</a>;
}

const PRIMARY = 'mo-control mo-tint focus-ring inline-flex min-h-11 w-full items-center justify-center rounded-pill bg-action px-5 text-body font-bold text-on-bright hover:bg-action-hover';
const SECONDARY = 'mo-control mo-tint focus-ring inline-flex min-h-11 w-full items-center justify-center rounded-pill border border-ink-3 bg-panel px-5 text-body font-bold text-ink hover:bg-bg';

/**
 * "Lupa kata sandi?" (/forgot-password). The contract has NO password reset (no endpoint sends a reset link or code), so this page says so plainly and offers what the customer can do now: try again, ask Help from a device
 * that is still signed in, or start again with a new account (a BIONS account holds only virtual money). It sends nothing and asks for nothing: no field takes an email address that nothing would use.
 *
 * Staff have their own page (/forgot-password/staff): only an admin can help them, and a new account from the register page would be a customer account.
 *
 * @param {object} props
 * @param {(props: { to: string, className?: string, children: React.ReactNode }) => React.ReactNode} [props.Link] the router's link, from the route
 * @param {boolean} [props.staff=false] the steps for staff
 */
export function ForgotPasswordPage({ Link = PlainLink, staff = false }) {
  const t = useT(AUTH_MESSAGES);
  const steps = staff ? ['forgot.retry', 'forgot.staff.admin', 'forgot.staff.new'] : ['forgot.retry', 'forgot.device', 'forgot.new'];
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-stretch gap-8 lg:grid-cols-[minmax(0,736fr)_minmax(0,478fr)] lg:gap-16">
      <AuthIllustration />

      <section aria-labelledby="judul-lupa" className="mx-auto w-full max-w-[478px] rounded-[40px] border border-line bg-panel p-6 sm:p-10 lg:mx-0 lg:flex lg:flex-col lg:justify-center">
        <h1 id="judul-lupa" className="text-section text-ink">{t(staff ? 'forgot.staff.title' : 'forgot.title')}</h1>
        <p className="mt-1 text-body text-ink-2">{t(staff ? 'forgot.staff.intro' : 'forgot.intro')}</p>

        <ol className="mt-6 flex flex-col gap-4">
          {steps.map((step, index) => (
            <li key={step} className="flex gap-3">
              <span aria-hidden="true" className="inline-flex size-8 shrink-0 items-center justify-center rounded-pill bg-primary-soft text-label font-bold text-primary-ink">{index + 1}</span>
              <div className="min-w-0">
                <p className="text-body font-bold text-ink">{t(`${step}.title`)}</p>
                <p className="text-label text-ink-2">{t(`${step}.text`)}</p>
              </div>
            </li>
          ))}
        </ol>

        <div className="mt-8 flex flex-col gap-3">
          <Link to="/login" className={PRIMARY}>{t('forgot.back')}</Link>
          {staff ? null : <Link to="/register" className={SECONDARY}>{t('forgot.register')}</Link>}
        </div>
        <p className="mt-4 text-center text-label text-ink-2">
          {t(staff ? 'forgot.staff.notStaff' : 'forgot.staff.ask')}{' '}
          <Link to={staff ? '/forgot-password' : '/forgot-password/staff'} className="mo-ulink focus-ring inline-flex min-h-11 items-center rounded-sm px-1 font-bold text-ink underline">{t(staff ? 'forgot.staff.toCustomer' : 'forgot.staff.open')}</Link>
        </p>
      </section>
    </div>
  );
}
