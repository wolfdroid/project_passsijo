import { describeDashboard } from '../features/staff/overviewModel.js';
import { useModerationQueue } from '../features/staffModeration/useStaffModerationReads.js';
import { useOpsStatus, useServiceControls } from '../features/staffOps/useStaffOpsReads.js';
import { useResearchDocuments } from '../features/staffResearch/useStaffResearchReads.js';
import { useSupportQueue } from '../features/staffSupport/useStaffSupportReads.js';
import { useLanguage } from '../i18n/index.js';
import { canUseStaffPage, readStaffGrants } from '../utils/staffPermissions.js';

/**
 * The reads behind the Staff Dashboard (UX-1B.3). It composes the EXISTING domain read hooks (the same hooks, services, transport, session isolation and grant checks that the domain pages use); it adds no endpoint, no HTTP client and no
 * data of its own. Each read is asked ONLY when the user's grants open the page it belongs to (`enabled`): a person without the grant sends no request for it, and ADMIN asks for Support and Operations but never for Moderation or Research.
 *
 *   SUPPORT, ADMIN                GET /staff/support/cases?scope=mine and ?scope=queue          Kasus Saya, Kasus Antrean, the next case of the queue
 *   MODERATOR                     GET /staff/moderation/queue                                   Revisi Menunggu, the next revision
 *   RESEARCH_PUBLISHER            GET /staff/research/documents?status=DRAFT | APPROVED | WITHDRAWN   Dokumen Draf, Tayang, Ditarik
 *   TRADING_OPS, SECURITY_OPS, ADMIN       GET /staff/ops/status                                Perlu Perhatian, Tugas Gagal Permanen, Menunggu Diproses
 *   TRADING_OPS, AI_OPS, SECURITY_OPS, ADMIN   GET /staff/ops/service-controls                  Status per layanan
 *
 * Every one is a GET, keyed by the authentication generation (a new session aborts it and clears its data), with no timer and no automatic retry; the manual retry of a read asks again with a GET only.
 * @param {object | null} user the profile of the session
 */
export function useStaffOverviewReads(user) {
  const language = useLanguage();
  const reads = {
    supportMine: useSupportQueue({ enabled: canUseStaffPage(user, 'support'), scope: 'mine', page: 1 }),
    supportQueue: useSupportQueue({ enabled: canUseStaffPage(user, 'support'), scope: 'queue', page: 1 }),
    moderation: useModerationQueue({ enabled: canUseStaffPage(user, 'moderation'), page: 1 }),
    draft: useResearchDocuments({ enabled: canUseStaffPage(user, 'research'), status: 'DRAFT', page: 1 }),
    published: useResearchDocuments({ enabled: canUseStaffPage(user, 'research'), status: 'APPROVED', page: 1 }),
    withdrawn: useResearchDocuments({ enabled: canUseStaffPage(user, 'research'), status: 'WITHDRAWN', page: 1 }),
    opsStatus: useOpsStatus({ enabled: canUseStaffPage(user, 'serviceStatus') }),
    controls: useServiceControls({ enabled: canUseStaffPage(user, 'serviceControls') }),
  };
  const { known } = readStaffGrants(user);
  return describeDashboard(reads, { securityOps: known.includes('SECURITY_OPS'), grants: known }, language);
}
