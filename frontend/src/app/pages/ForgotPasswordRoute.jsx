import { Link } from 'react-router';
import { ForgotPasswordPage } from '../../features/auth/ForgotPasswordPage.jsx';
import { askForResetCode, resetPassword } from '../../features/auth/forgotPasswordActions.js';
import { SignedInRedirect } from './SignedInRedirect.jsx';

const RouterLink = ({ to, className, children }) => <Link to={to} className={className}>{children}</Link>;

/** Route element of /forgot-password and, with `staff`, of /forgot-password/staff. Somebody already signed in has nothing to recover and is moved on, as from /login. */
export function ForgotPasswordRoute({ staff = false }) {
  return (
    <SignedInRedirect>
      <ForgotPasswordPage Link={RouterLink} staff={staff} onAsk={askForResetCode} onReset={resetPassword} />
    </SignedInRedirect>
  );
}
