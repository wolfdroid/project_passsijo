/**
 * Consent and terms decisions of the signed-in user.
 *
 *   listMyConsents   every current policy with the user's standing (GET /me/consents)
 *   recordDecision   add a decision for the CURRENT version of one policy (POST /me/consents)
 *   isPermitted      used by other modules inside their own transaction, for example the
 *                    account opening (terms accepted?) and marketing notifications (consent?)
 *
 * Rules (see consent.rules.js):
 * - The client names the version it showed the user. If a newer version was published meanwhile,
 *   the request is refused with 409 POLICY_VERSION_OUTDATED, so nobody accepts text they never saw.
 * - Sending the same decision again changes nothing (200 with the existing decision), so a retried
 *   request does not add duplicate events.
 * - The request id is stored as evidence (`evidence_ref`), never the request body.
 */
import { badRequest, conflict, notFound } from '../../shared/errors.js';
import { toDbTimestamp } from '../../shared/time.js';
import { ACTIONS_BY_KIND, consentStanding, isActionAllowed } from './consent.rules.js';

/** One policy with the user's standing, as the API returns it. */
function toView(policy, decision) {
  const standing = consentStanding(policy, decision);
  return {
    purposeCode: policy.purposeCode,
    policyKind: policy.policyKind,
    policyId: policy.policyId,
    version: policy.version,
    textUri: policy.textUri,
    textSha256: policy.textSha256,
    publishedAt: policy.publishedAt,
    allowedActions: ACTIONS_BY_KIND[policy.policyKind] ?? [],
    status: standing.status,
    permitted: standing.permitted,
    // The newest decision for this purpose, even when it was on an older version.
    lastDecision: decision
      ? { consentEventId: decision.consentEventId, action: decision.action, version: decision.version, decidedAt: decision.occurredAt }
      : null,
  };
}

export function createConsentService({ db, repository, clock }) {
  /** True when the user's newest decision permits `purposeCode` under its current policy version. */
  async function isPermitted(connection, { userId, purposeCode }) {
    const policy = await repository.findCurrentPolicy(connection, { purposeCode, now: toDbTimestamp(clock.now()) });
    if (!policy) return false; // no policy -> deny by default
    const decision = await repository.findLatestDecision(connection, { userId, purposeCode });
    return consentStanding(policy, decision).permitted;
  }

  return {
    isPermitted,

    /** GET /me/consents. Policies and decisions come from one consistent snapshot. */
    async listMyConsents(userId) {
      return db.withReadOnlySnapshot(async (connection) => {
        const policies = await repository.listCurrentPolicies(connection, { now: toDbTimestamp(clock.now()) });
        const decisions = new Map((await repository.listLatestDecisions(connection, userId)).map((d) => [d.purposeCode, d]));
        return policies.map((policy) => toView(policy, decisions.get(policy.purposeCode) ?? null));
      });
    },

    /**
     * POST /me/consents.
     * @returns {Promise<{ created: boolean, consent: object }>} created=false when nothing changed
     */
    async recordDecision({ userId, purposeCode, version, action, requestId = 'no-request-id' }) {
      return db.withTransaction(async (connection) => {
        const now = toDbTimestamp(clock.now());
        await repository.lockUser(connection, userId);
        const policy = await repository.findCurrentPolicy(connection, { purposeCode, now });
        if (!policy) throw notFound('POLICY_NOT_FOUND', 'There is no published policy for this purpose.');
        if (version !== policy.version) {
          throw conflict('POLICY_VERSION_OUTDATED', 'A newer version of this policy was published. Show it to the user and ask again.', {
            currentVersion: policy.version,
          });
        }
        if (!isActionAllowed(policy.policyKind, action)) {
          throw badRequest('CONSENT_ACTION_NOT_ALLOWED', `This policy only takes: ${ACTIONS_BY_KIND[policy.policyKind].join(', ')}.`, [
            { location: 'body', field: 'action', issue: 'NOT_ALLOWED', message: `Use one of: ${ACTIONS_BY_KIND[policy.policyKind].join(', ')}.` },
          ]);
        }

        const latest = await repository.findLatestDecision(connection, { userId, purposeCode });
        if (latest && latest.policyId === policy.policyId && latest.action === action) {
          return { created: false, consent: toView(policy, latest) };
        }

        const consentEventId = await repository.insertDecision(connection, {
          userId,
          policyId: policy.policyId,
          action,
          occurredAt: now,
          evidenceRef: `api-request:${requestId}`.slice(0, 500),
        });
        const decision = { consentEventId, policyId: policy.policyId, purposeCode, version: policy.version, action, occurredAt: now };
        return { created: true, consent: toView(policy, decision) };
      });
    },
  };
}
