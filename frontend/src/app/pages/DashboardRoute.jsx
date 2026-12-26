import { Link, Navigate } from 'react-router';
import { DashboardPage } from '../../features/dashboard/DashboardPage.jsx';
import { DashboardLinkContext } from '../../features/dashboard/dashboardLinks.js';
import { useDashboardData } from '../../features/dashboard/useDashboardData.js';
import { accountsConfirmedEmpty } from '../../features/onboarding/onboardingModel.js';
import { isAiEnabled } from '../../services/educationApi.js';

const renderLink = (props) => <Link {...props} />;

/**
 * Route element of /app (Batch 9b): the Beranda with its data. It starts the reads (useDashboardData: one per endpoint of the
 * contract, through the authenticated read transport) and hands the state of each to the page, which only draws it. Batch 18c (D-05): when the server CONFIRMED the customer has no account (GET /accounts loaded and empty), /app goes to /onboarding;
 * a read that failed or has not answered is NOT "no account" and keeps the Beranda. Only this index route redirects: every other customer route keeps its own no-account state. The route guard
 * has already decided that a signed-in customer is here; when the session ends the layout, and with it every read, goes away.
 */
export function DashboardRoute() {
  const sections = useDashboardData();
  if (accountsConfirmedEmpty(sections)) return <Navigate to="/onboarding" replace />;
  return (
    <DashboardLinkContext.Provider value={renderLink}>
      <DashboardPage sections={sections} assistantReady={isAiEnabled()} />
    </DashboardLinkContext.Provider>
  );
}
