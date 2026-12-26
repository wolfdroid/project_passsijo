import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { NotFoundPage } from './NotFoundPage.jsx';
import { StaffAccessPage } from '../../features/staff/StaffAccessPage.jsx';
import { StaffGuidePage } from '../../features/staff/StaffGuidePage.jsx';
import { StaffHomePage } from '../../features/staff/StaffHomePage.jsx';
import { StaffSettingsPage } from '../../features/staff/StaffSettingsPage.jsx';
import { OpsStatusScreen } from '../../features/staffOps/OpsStatusScreen.jsx';
import { ServiceControlsScreen } from '../../features/staffOps/ServiceControlsScreen.jsx';
import { AuthorsScreen } from '../../features/staffResearch/AuthorsScreen.jsx';
import { DocumentScreen } from '../../features/staffResearch/DocumentScreen.jsx';
import { NewDocumentScreen } from '../../features/staffResearch/NewDocumentScreen.jsx';
import { ResearchListScreen } from '../../features/staffResearch/ResearchListScreen.jsx';
import { ModerationQueueScreen } from '../../features/staffModeration/ModerationQueueScreen.jsx';
import { RestrictionsScreen } from '../../features/staffModeration/RestrictionsScreen.jsx';
import { RevisionScreen } from '../../features/staffModeration/RevisionScreen.jsx';
import { SupportCaseScreen } from '../../features/staffSupport/SupportCaseScreen.jsx';
import { SupportQueueScreen } from '../../features/staffSupport/SupportQueueScreen.jsx';
import { StaffUnavailablePage } from '../../features/staff/StaffUnavailablePage.jsx';
import { StaffLinkContext } from '../../features/staff/staffLinks.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { useStaffOverviewReads } from '../useStaffOverviewReads.js';
import { parseRouteId } from '../../utils/identifiers.js';
import { readStaffGrants, staffDomainPagesFor } from '../../utils/staffPermissions.js';
import { tabKeyOf } from '../../features/staffResearch/staffResearchModel.js';

const renderLink = (props) => <Link {...props} />;
const keyOf = (generation) => `${generation}`; // a new session starts a screen with nothing of the old one

function Dashboard() {
  const user = useAuthStore((state) => state.user);
  const dashboard = useStaffOverviewReads(user);
  const grants = readStaffGrants(user);
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <StaffHomePage pages={staffDomainPagesFor(user)} hasKnownGrant={grants.known.length > 0} username={typeof user?.username === 'string' ? user.username : ''} dashboard={dashboard} />
    </StaffLinkContext.Provider>
  );
}

/** Route element of /staff: the landing page (FigCraft s59). Keyed by the session, so nothing of one staff member is there for the next. */
export function StaffDashboardRoute() {
  return <Dashboard key={keyOf(useAuthStore((state) => state.generation))} />;
}

/** Route element of /staff/peran-akses (FigCraft s64): what this person holds now, read only. */
export function StaffAccessRoute() {
  const user = useAuthStore((state) => state.user);
  const grants = readStaffGrants(user);
  return <StaffAccessPage username={typeof user?.username === 'string' ? user.username : ''} grants={grants} />;
}

/** Route element of /staff/panduan (FigCraft "Panduan staf"): plain text, no read; a link only to the menus this person may open. */
export function StaffGuideRoute() {
  const user = useAuthStore((state) => state.user);
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <StaffGuidePage openPages={staffDomainPagesFor(user)} />
    </StaffLinkContext.Provider>
  );
}

/** Route element of /staff/pengaturan (FigCraft "Staf · Pengaturan"): the account of the session, read only. */
export function StaffSettingsRoute() {
  const user = useAuthStore((state) => state.user);
  return <StaffSettingsPage username={typeof user?.username === 'string' ? user.username : ''} grants={readStaffGrants(user)} />;
}

/** Route element of /staff/log-audit (FigCraft s63): the server has no way to read the audit records from this console. */
export function StaffAuditLogRoute() {
  return (
    <StaffUnavailablePage title="Log Audit" subtitle="Catatan tindakan staf yang diaudit." heading="Log audit belum bisa dibaca dari konsol">
      <p>Server mencatat tindakan staf yang diaudit, tetapi belum menyediakan cara membacanya dari konsol ini. Karena itu halaman ini tidak menampilkan catatan, filter, atau tombol.</p>
      <p>Untuk memeriksa catatan audit, hubungi tim kepatuhan atau keamanan sampai fitur ini tersedia.</p>
    </StaffUnavailablePage>
  );
}

/** Route element of /staff/kontrol-simulasi (FigCraft s60-s62): the six service switches. Keyed by the session, so nothing of one staff member (a read, an open dialog, the result of a write) is there for the next. */
export function ServiceControlsRoute() {
  const user = useAuthStore((state) => state.user);
  return <ServiceControlsScreen key={keyOf(useAuthStore((state) => state.generation))} user={user} />;
}

/** Route element of /staff/status-layanan (FigCraft s75): the operations status and the dead outbox. Keyed by the session. */
export function ServiceStatusRoute() {
  const user = useAuthStore((state) => state.user);
  return <OpsStatusScreen key={keyOf(useAuthStore((state) => state.generation))} user={user} />;
}

/** Route element of /staff/dukungan (FigCraft s69): the queue and my cases. Keyed by the session, so no case, no draft and no internal note of one staff member is there for the next. */
export function StaffSupportQueueRoute() {
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <SupportQueueScreen key={keyOf(useAuthStore((state) => state.generation))} user={user} onOpenCase={(caseId) => navigate(`/staff/dukungan/${caseId}`)} />
    </StaffLinkContext.Provider>
  );
}

/** Route element of /staff/dukungan/:caseId (FigCraft s70): one case with its conversation and actions. A bad id is the page of an address that does not exist. */
export function StaffSupportCaseRoute() {
  const user = useAuthStore((state) => state.user);
  const caseId = parseRouteId(useParams().caseId);
  const generation = useAuthStore((state) => state.generation);
  if (caseId === null) return <NotFoundPage />;
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <SupportCaseScreen key={`${keyOf(generation)}:${caseId}`} user={user} caseId={caseId} />
    </StaffLinkContext.Provider>
  );
}

/** Route element of /staff/moderasi (FigCraft s65): the moderation queue. Keyed by the session, so no report, no text of a post and no draft of one staff member is there for the next. */
export function StaffModerationQueueRoute() {
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <ModerationQueueScreen key={keyOf(useAuthStore((state) => state.generation))} user={user} onOpenUser={(userId) => navigate(`/staff/moderasi/pengguna/${userId}`)} />
    </StaffLinkContext.Provider>
  );
}

/** Route element of /staff/moderasi/revisi/:postRevisionId (FigCraft s66): one exact revision. A bad id is the page of an address that does not exist. The screen is keyed by the session AND the revision. */
export function StaffModerationRevisionRoute() {
  const user = useAuthStore((state) => state.user);
  const postRevisionId = parseRouteId(useParams().postRevisionId);
  const generation = useAuthStore((state) => state.generation);
  if (postRevisionId === null) return <NotFoundPage />;
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <RevisionScreen key={`${keyOf(generation)}:${postRevisionId}`} user={user} postRevisionId={postRevisionId} />
    </StaffLinkContext.Provider>
  );
}

/** Route element of /staff/moderasi/pengguna/:userId (FigCraft s67 and s68): the restrictions of one user by an exact id. The screen is keyed by the session AND the user. */
export function StaffModerationUserRoute() {
  const user = useAuthStore((state) => state.user);
  const userId = parseRouteId(useParams().userId);
  const generation = useAuthStore((state) => state.generation);
  if (userId === null) return <NotFoundPage />;
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <RestrictionsScreen key={`${keyOf(generation)}:${userId}`} user={user} userId={userId} />
    </StaffLinkContext.Provider>
  );
}

/** Route element of /staff/riset (FigCraft s72): the research documents. Keyed by the session, so no draft, no workflow history and no grant of one staff member is there for the next. */
export function StaffResearchListRoute() {
  const user = useAuthStore((state) => state.user);
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <ResearchListScreen key={keyOf(useAuthStore((state) => state.generation))} user={user} />
    </StaffLinkContext.Provider>
  );
}

/** Route element of /staff/riset/baru: a new document. After a confirmed creation the person goes to the page of the new document. */
export function StaffResearchNewRoute() {
  const user = useAuthStore((state) => state.user);
  const navigate = useNavigate();
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <NewDocumentScreen key={keyOf(useAuthStore((state) => state.generation))} user={user} onCreated={(documentId) => navigate(`/staff/riset/${documentId}`)} />
    </StaffLinkContext.Provider>
  );
}

/** Route element of /staff/riset/penulis: the research authors. */
export function StaffResearchAuthorsRoute() {
  const user = useAuthStore((state) => state.user);
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <AuthorsScreen key={keyOf(useAuthStore((state) => state.generation))} user={user} />
    </StaffLinkContext.Provider>
  );
}

/**
 * Route element of /staff/riset/:documentId (FigCraft s73 and s74): one document. A bad id is the page of an address that does not exist. The screen is keyed by the session AND the document, never by the tab: changing the tab only changes
 * `?tab=` (ringkasan, versi, akses, riwayat; anything else is the first), with REPLACE so that Back still leaves the document, and every draft stays where it is.
 */
export function StaffResearchDocumentRoute() {
  const user = useAuthStore((state) => state.user);
  const documentId = parseRouteId(useParams().documentId);
  const generation = useAuthStore((state) => state.generation);
  const [params, setParams] = useSearchParams();
  if (documentId === null) return <NotFoundPage />;
  const tab = tabKeyOf(params.get('tab'));
  return (
    <StaffLinkContext.Provider value={renderLink}>
      <DocumentScreen key={`${keyOf(generation)}:${documentId}`} user={user} documentId={documentId} tab={tab} onTab={(next) => setParams(next === 'ringkasan' ? {} : { tab: next }, { replace: true })} />
    </StaffLinkContext.Provider>
  );
}
