import { Route, Routes } from 'react-router';
import { RequireSession } from './guards.jsx';
import { CustomerLayout } from './layouts/CustomerLayout.jsx';
import { PublicLayout } from './layouts/PublicLayout.jsx';
import { StaffLayout } from './layouts/StaffLayout.jsx';
import { ServiceControlsRoute, ServiceStatusRoute, StaffAccessRoute, StaffAuditLogRoute, StaffDashboardRoute, StaffGuideRoute, StaffModerationQueueRoute, StaffModerationRevisionRoute, StaffModerationUserRoute, StaffResearchAuthorsRoute, StaffResearchDocumentRoute, StaffResearchListRoute, StaffResearchNewRoute, StaffSettingsRoute, StaffSupportCaseRoute, StaffSupportQueueRoute } from './pages/StaffRoutes.jsx';
import { RequireStaffGrant } from './StaffGrantGuard.jsx';
import { NotFoundPage } from './pages/NotFoundPage.jsx';
import { CommunityRoute } from './pages/CommunityRoute.jsx';
import { DashboardRoute } from './pages/DashboardRoute.jsx';
import { MarketRoute } from './pages/MarketRoute.jsx';
import { MyProfileRoute } from './pages/MyProfileRoute.jsx';
import { OrderDetailRoute } from './pages/OrderDetailRoute.jsx';
import { OnboardingRoute } from './pages/OnboardingRoute.jsx';
import { OrdersRoute } from './pages/OrdersRoute.jsx';
import { PortfolioRoute } from './pages/PortfolioRoute.jsx';
import { PostDetailRoute } from './pages/PostDetailRoute.jsx';
import { SettingsRoute } from './pages/SettingsRoute.jsx';
import { PublicProfileRoute } from './pages/PublicProfileRoute.jsx';
import { StockDetailRoute } from './pages/StockDetailRoute.jsx';
import { DocumentsRoute } from './pages/DocumentsRoute.jsx';
import { FundingRoute } from './pages/FundingRoute.jsx';
import { HomeRoute } from './pages/HomeRoute.jsx';
import { EducationRoute } from './pages/EducationRoute.jsx';
import { ForgotPasswordRoute } from './pages/ForgotPasswordRoute.jsx';
import { LegalRoute } from './pages/LegalRoute.jsx';
import { NotificationsRoute } from './pages/NotificationsRoute.jsx';
import { WatchlistsRoute } from './pages/WatchlistsRoute.jsx';
import { LoginRoute } from './pages/LoginRoute.jsx';
import { RegisterRoute } from './pages/RegisterRoute.jsx';
import { VerifyDeviceRoute } from './pages/VerifyDeviceRoute.jsx';
import { ResearchDetailRoute } from './pages/ResearchDetailRoute.jsx';
import { ResearchRoute } from './pages/ResearchRoute.jsx';
import { SupportCaseRoute } from './pages/SupportCaseRoute.jsx';
import { SupportRoute } from './pages/SupportRoute.jsx';
import { SimulationExplainerPage } from './pages/SimulationExplainerPage.jsx';

/** `name` and `text` are words of SHELL_MESSAGES (layouts/messages.js): placeholder.<name>, placeholder.<text>. */

/**
 * The route tree (FE guide §6). Layouts are parents that render their page through <Outlet />.
 *
 *   PublicLayout    /  /login  /register  /verify-device  /forgot-password[/staff]   anyone
 *   PublicLayout    /terms  /privacy                             anyone (a draft in the demo, no text in a real build: D-04)
 *   PublicLayout    /onboarding                                  signed-in customer (guard)
 *   CustomerLayout  /app/...                                     signed-in customer (guard)
 *   StaffLayout     /staff/...                                   signed-in staff (guard)
 *   *                                                            404
 *
 * The guards only read the session from the auth store (see guards.jsx). Not part of FE guide §6, but needed by the
 * prototype: /app/simulasi-dan-akun-asli (target of "Apa bedanya dengan akun asli?"), and the /staff/* pages named in
 * the prototype's staff sidebar.
 */
export function AppRoutes() {
  return (
    <Routes>
      <Route element={<PublicLayout />}>
        <Route index element={<HomeRoute />} />
        <Route path="login" element={<LoginRoute />} />
        <Route path="register" element={<RegisterRoute />} />
        <Route path="verify-device" element={<VerifyDeviceRoute />} />
        <Route path="forgot-password" element={<ForgotPasswordRoute />} />
        <Route path="forgot-password/staff" element={<ForgotPasswordRoute staff />} />
        {/* linked from the registration card; the text comes from features/legal/legalContent.js (D-04) */}
        <Route path="terms" element={<LegalRoute name="terms" />} />
        <Route path="privacy" element={<LegalRoute name="privacy" />} />

        <Route path="*" element={<NotFoundPage />} />
      </Route>

      {/* The guard is OUTSIDE the layout, so a visitor whose session is unknown or refused never sees the layout around it. */}
      <Route element={<RequireSession area="customer" />}>
        <Route element={<PublicLayout />}>
          <Route path="onboarding" element={<OnboardingRoute />} />
        </Route>
      </Route>

      <Route element={<RequireSession area="customer" />}>
        <Route path="app" element={<CustomerLayout />}>
          <Route index element={<DashboardRoute />} />
          <Route path="market" element={<MarketRoute />} />
          <Route path="market/:instrumentId" element={<StockDetailRoute />} />
          <Route path="watchlists" element={<WatchlistsRoute />} />
          <Route path="orders" element={<OrdersRoute />} />
          <Route path="orders/:orderId" element={<OrderDetailRoute />} />
          <Route path="portfolio" element={<PortfolioRoute />} />
          <Route path="funding" element={<FundingRoute />} />
          <Route path="documents" element={<DocumentsRoute />} />
          <Route path="research" element={<ResearchRoute />} />
          <Route path="research/:researchId" element={<ResearchDetailRoute />} />
          <Route path="education" element={<EducationRoute />} />
          <Route path="community" element={<CommunityRoute />} />
          <Route path="community/posts/:postId" element={<PostDetailRoute />} />
          <Route path="community/profiles/:handle" element={<PublicProfileRoute />} />
          <Route path="profile" element={<MyProfileRoute />} />
          <Route path="notifications" element={<NotificationsRoute />} />
          <Route path="support" element={<SupportRoute />} />
          <Route path="support/:caseId" element={<SupportCaseRoute />} />
          <Route path="settings" element={<SettingsRoute />} />
          <Route path="simulasi-dan-akun-asli" element={<SimulationExplainerPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>

      <Route element={<RequireSession area="staff" />}>
        <Route path="staff" element={<StaffLayout />}>
          <Route index element={<StaffDashboardRoute />} />
          <Route element={<RequireStaffGrant page="moderation" />}><Route path="moderasi" element={<StaffModerationQueueRoute />} /><Route path="moderasi/revisi/:postRevisionId" element={<StaffModerationRevisionRoute />} /><Route path="moderasi/pengguna/:userId" element={<StaffModerationUserRoute />} /></Route>
          <Route element={<RequireStaffGrant page="support" />}><Route path="dukungan" element={<StaffSupportQueueRoute />} /><Route path="dukungan/:caseId" element={<StaffSupportCaseRoute />} /></Route>
          <Route element={<RequireStaffGrant page="research" />}><Route path="riset" element={<StaffResearchListRoute />} /><Route path="riset/baru" element={<StaffResearchNewRoute />} /><Route path="riset/penulis" element={<StaffResearchAuthorsRoute />} /><Route path="riset/:documentId" element={<StaffResearchDocumentRoute />} /></Route>
          <Route element={<RequireStaffGrant page="serviceControls" />}><Route path="kontrol-simulasi" element={<ServiceControlsRoute />} /></Route>
          <Route element={<RequireStaffGrant page="serviceStatus" />}><Route path="status-layanan" element={<ServiceStatusRoute />} /></Route>
          <Route path="log-audit" element={<StaffAuditLogRoute />} />
          <Route path="peran-akses" element={<StaffAccessRoute />} />
          <Route path="panduan" element={<StaffGuideRoute />} />
          <Route path="pengaturan" element={<StaffSettingsRoute />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
