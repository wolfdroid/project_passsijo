import { http } from 'msw';
import { apiPath, errorResponse, fieldIssue, jsonResponse, validationError } from '../http.js';
import { restrictionsOf, revisionView, usernameOf } from '../moderationState.js';
import { listGrants } from '../researchStaffState.js';
import { seededCustomerName, staffAccess, staffLocateCase } from '../supportState.js';
import { authenticateStaff } from './staffGate.js';

/** Page -> the grants that open it and the users it shows, or null when it does not open for this person (backend/src/modules/identity/usernameReveals.service.js). ASUMSI: STAFF_USER is left out, no page of the app uses it. */
const PAGES = {
  SUPPORT_CASE: { grants: ['SUPPORT', 'ADMIN'], users: (id, gate) => { const found = staffLocateCase(id); return found && staffAccess(found.record, { userId: gate.userId, roles: gate.active }).canView ? [found.ownerId] : null; } },
  MODERATION_REVISION: { grants: ['MODERATOR'], users: (id) => { const revision = revisionView(id); return revision && [revision.author.userId, ...revision.reports.map((report) => report.reporter.userId)]; } },
  MODERATION_USER: { grants: ['MODERATOR'], users: (id) => (restrictionsOf(id).error ? null : [id]) },
  RESEARCH_DOCUMENT: { grants: ['RESEARCH_PUBLISHER'], users: (id) => listGrants(id).result?.data.map((grant) => grant.userId) ?? null },
};
const isId = (value) => Number.isSafeInteger(value) && value > 0;

/** POST /staff/username-reveals: one full username. The mock keeps no audit log. */
export const staffRevealHandlers = [
  http.post(apiPath('/staff/username-reveals'), async ({ request }) => {
    const body = await request.clone().json().catch(() => null);
    const page = Object.hasOwn(PAGES, body?.source ?? '') ? PAGES[body.source] : null;
    const gate = authenticateStaff(request, page?.grants ?? ['SUPPORT', 'MODERATOR', 'RESEARCH_PUBLISHER', 'ADMIN']);
    if (gate.response) return gate.response;
    if (!page || !isId(body.sourceId) || !isId(body.userId) || Object.keys(body).length !== 3) return validationError([fieldIssue('body', null, 'INVALID_VALUE', 'Use source, sourceId and userId.')]);
    if (!page.users(body.sourceId, gate)?.includes(body.userId)) return errorResponse({ status: 404, code: 'USER_NOT_FOUND', message: 'User not found.' });
    return jsonResponse({ userId: body.userId, username: seededCustomerName(body.userId) ?? usernameOf(body.userId) });
  }),
];
