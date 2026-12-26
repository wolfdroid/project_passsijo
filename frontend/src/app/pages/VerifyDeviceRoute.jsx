import { Link, useLocation } from 'react-router';
import { VerifyDevicePage } from '../../features/auth/VerifyDevicePage.jsx';
import { leaveVerification, submitCode } from '../../features/auth/authActions.js';
import { SignedInRedirect } from './SignedInRedirect.jsx';

/** Every way back to the password step forgets the challenge first (so an answer still on its way is refused), then navigates. The page to return to goes back with it. */
function LeaveLink({ onClick, ...rest }) {
  const { state } = useLocation();
  return (
    <Link
      {...rest}
      state={state}
      onClick={(event) => {
        leaveVerification();
        onClick?.(event);
      }}
    />
  );
}

/** Route element of /verify-device (Batch 8e-3): the code screen with the service behind it. A verified session is installed by the flow; SignedInRedirect moves the user. */
export function VerifyDeviceRoute() {
  return (
    <SignedInRedirect>
      <VerifyDevicePage LoginLink={LeaveLink} onSubmit={submitCode} />
    </SignedInRedirect>
  );
}
