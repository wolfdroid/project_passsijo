/**
 * Support cases for customers and support staff (developer guide 10.4 and 12.1).
 *
 * Customers (role CUSTOMER):
 * - open a case with a first message, optionally about one of their own orders or transfers;
 *   at most MAX_OPEN_CASES_PER_CUSTOMER cases can be OPEN or ASSIGNED at once (counted under a
 *   lock on the user row);
 * - list and read their own cases. They never see INTERNAL notes, and another customer's case
 *   answers exactly like a missing one (404 CASE_NOT_FOUND);
 * - reply while the case is OPEN or ASSIGNED.
 *
 * Staff (role SUPPORT or ADMIN; see support.rules.js `staffAccess`):
 * - see the queue (OPEN, nobody assigned) and their own ASSIGNED cases; ADMIN can open any case;
 * - assign a queued case to themselves (audited: SUPPORT_CASE_ASSIGNED);
 * - reply to the customer (CUSTOMER) or leave a note for colleagues (INTERNAL) on their own case;
 *   the first customer-visible reply sets first_responded_at (the SLA clock);
 * - resolve their own case with a note to the customer (audited: SUPPORT_CASE_RESOLVED).
 * Every change locks the case row first, so two agents cannot take the same case.
 * A reply or a resolution to the customer writes an outbox event; the worker turns it into a
 * SUPPORT_REPLY notification that names the case but never repeats the message text.
 */
import { isUniqueViolation, violatedConstraint } from '../../db/oracleErrors.js';
import { conflict, forbidden, notFound } from '../../shared/errors.js';
import { toOffset } from '../../shared/pagination.js';
import { maskUsername } from '../../shared/text.js';
import { toDbTimestamp } from '../../shared/time.js';
import { customerCanReply, MAX_OPEN_CASES_PER_CUSTOMER, newCaseNumber, SLA_POLICY_VERSION, slaDeadlines, staffAccess } from './support.rules.js';

const caseNotFound = () => notFound('CASE_NOT_FOUND', 'Support case not found.');

/** What the customer sees: no staff names, no INTERNAL notes, no internal deadlines. */
function customerView(c, messages) {
  return {
    caseId: c.caseId,
    caseNumber: c.caseNumber,
    subject: c.subject,
    category: c.category,
    priority: c.priority,
    status: c.status,
    orderId: c.orderId,
    paperTransferId: c.paperTransferId,
    openedAt: c.openedAt,
    firstResponseDueAt: c.firstResponseDueAt,
    firstRespondedAt: c.firstRespondedAt,
    resolvedAt: c.resolvedAt,
    ...(messages && { messages: messages.map(({ messageId, authorType, body, createdAt }) => ({ messageId, authorType, body, createdAt })) }),
  };
}

/** What staff see: who the customer is (id and masked username), who works on it, deadlines and every message. */
function staffView(c, messages) {
  return {
    ...customerView(c),
    customer: { userId: c.userId, username: maskUsername(c.customerUsername) },
    assignedTo: c.assignedUserId === null ? null : { userId: c.assignedUserId, username: c.assignedUsername },
    resolutionDueAt: c.resolutionDueAt,
    slaPolicyVersion: c.slaPolicyVersion,
    ...(messages && {
      messages: messages.map(({ messageId, authorType, authorUsername, visibility, body, createdAt }) => ({
        messageId,
        authorType,
        authorUsername: authorType === 'CUSTOMER' ? maskUsername(authorUsername) : authorUsername,
        visibility,
        body,
        createdAt,
      })),
    }),
  };
}

export function createSupportService({ db, repository, outboxRepository, auditRepository, clock }) {
  const requireCustomer = (role) => {
    if (role !== 'CUSTOMER') throw forbidden('CUSTOMERS_ONLY', 'Support cases are opened by customers. Staff use the staff support tools.');
  };

  /** Locks a case for staff work and checks the given permission. Hidden cases answer 404. */
  async function lockForStaff(connection, { caseId, staff, need }) {
    const supportCase = await repository.lockCase(connection, caseId);
    if (!supportCase) throw caseNotFound();
    const access = staffAccess(supportCase, staff);
    // Taking a case: an agent who lost the race saw it in the queue a moment ago, so say "taken"
    // (409) rather than "not found". Every other action hides cases the agent may not see.
    if (need === 'assign' && !access.canAssign) throw conflict('CASE_NOT_ASSIGNABLE', 'Only an open case that nobody has taken can be assigned.', { status: supportCase.status });
    if (!access.canView) throw caseNotFound();
    if (need === 'work' && !access.canWork) throw conflict('CASE_NOT_ASSIGNED_TO_YOU', 'Assign the case to yourself first; only the assigned agent can reply or resolve.', { status: supportCase.status });
    return supportCase;
  }

  async function addOutboxEvent(connection, { eventType, caseId, messageId, now }) {
    await outboxRepository.addEvent(connection, {
      aggregateType: 'support_case',
      aggregateKey: caseId,
      eventType,
      dedupeKey: eventType === 'support.replied' ? `support.replied:${messageId}` : `support.resolved:${caseId}`,
      payload: { caseId, messageId: messageId ?? null },
      availableAt: now,
    });
  }

  return {
    // ------------------------------------------------------------------ customers

    /** POST /support/cases */
    async openCase({ userId, role, subject, category, message, orderId, paperTransferId }) {
      requireCustomer(role);
      return db.withTransaction(async (connection) => {
        await repository.lockUser(connection, userId);
        if ((await repository.countOpenCases(connection, userId)) >= MAX_OPEN_CASES_PER_CUSTOMER) {
          throw conflict('TOO_MANY_OPEN_CASES', `You can have at most ${MAX_OPEN_CASES_PER_CUSTOMER} open cases. Wait for an answer or add to an open case.`, {
            limit: MAX_OPEN_CASES_PER_CUSTOMER,
          });
        }
        if (orderId && !(await repository.userOwnsOrder(connection, { userId, orderId }))) throw notFound('ORDER_NOT_FOUND', 'Order not found.');
        if (paperTransferId && !(await repository.userOwnsTransfer(connection, { userId, paperTransferId }))) {
          throw notFound('TRANSFER_NOT_FOUND', 'Transfer not found.');
        }

        const openedAt = clock.now();
        const priority = 'NORMAL';
        const deadlines = slaDeadlines(priority, openedAt);
        const fields = {
          userId,
          orderId,
          paperTransferId,
          subject,
          category,
          priority,
          openedAt: toDbTimestamp(openedAt),
          firstResponseDueAt: toDbTimestamp(deadlines.firstResponseDueAt),
          resolutionDueAt: toDbTimestamp(deadlines.resolutionDueAt),
          slaPolicyVersion: SLA_POLICY_VERSION,
        };
        // A random case number can (very rarely) repeat; only that statement fails, so try a new one.
        let caseId;
        for (let attempt = 1; !caseId; attempt += 1) {
          try {
            caseId = await repository.insertCase(connection, { ...fields, caseNumber: newCaseNumber(openedAt) });
          } catch (error) {
            const repeated = isUniqueViolation(error) && violatedConstraint(error) === 'UQ_BNS_SUPPORT_CASE_CASE_NUMBER';
            if (!repeated || attempt >= 3) throw error;
          }
        }
        await repository.insertMessage(connection, { caseId, authorUserId: userId, visibility: 'CUSTOMER', body: message });
        const created = await repository.findCustomerCase(connection, { caseId, userId });
        return customerView(created, await repository.listMessages(connection, { caseId, includeInternal: false }));
      });
    },

    /** GET /support/cases: my cases, newest first (without messages). */
    async listMyCases({ userId, role, page }) {
      requireCustomer(role);
      return db.withReadOnlySnapshot(async (connection) => ({
        total: await repository.countCustomerCases(connection, userId),
        data: (await repository.listCustomerCases(connection, { userId, ...toOffset(page) })).map((c) => customerView(c)),
      }));
    },

    /** GET /support/cases/{id}: my case with its customer-visible messages. */
    async getMyCase({ userId, role, caseId }) {
      requireCustomer(role);
      return db.withReadOnlySnapshot(async (connection) => {
        const supportCase = await repository.findCustomerCase(connection, { caseId, userId });
        if (!supportCase) throw caseNotFound();
        return customerView(supportCase, await repository.listMessages(connection, { caseId, includeInternal: false }));
      });
    },

    /** POST /support/cases/{id}/messages */
    async replyAsCustomer({ userId, role, caseId, body }) {
      requireCustomer(role);
      return db.withTransaction(async (connection) => {
        const locked = await repository.lockCase(connection, caseId);
        if (!locked || locked.userId !== userId) throw caseNotFound();
        if (!customerCanReply(locked.status)) throw conflict('CASE_CLOSED', 'This case is resolved. Please open a new case.', { status: locked.status });
        await repository.insertMessage(connection, { caseId, authorUserId: userId, visibility: 'CUSTOMER', body });
        return customerView(locked, await repository.listMessages(connection, { caseId, includeInternal: false }));
      });
    },

    // ------------------------------------------------------------------ staff

    /** GET /staff/support/cases?scope=queue|mine|all */
    async listStaffCases({ staff, scope, page }) {
      return db.withReadOnlySnapshot(async (connection) => ({
        total: await repository.countStaffCases(connection, { staffUserId: staff.userId, scope }),
        data: (await repository.listStaffCases(connection, { staffUserId: staff.userId, scope, ...toOffset(page) })).map((c) => staffView(c)),
      }));
    },

    /** GET /staff/support/cases/{id}: with INTERNAL notes. */
    async getStaffCase({ staff, caseId }) {
      return db.withReadOnlySnapshot(async (connection) => {
        const supportCase = await repository.findCase(connection, caseId);
        if (!supportCase || !staffAccess(supportCase, staff).canView) throw caseNotFound();
        return staffView(supportCase, await repository.listMessages(connection, { caseId, includeInternal: true }));
      });
    },

    /** POST /staff/support/cases/{id}/assign: take a queued case. */
    async assignToMe({ staff, caseId, requestId = 'no-request-id' }) {
      return db.withTransaction(async (connection) => {
        const supportCase = await lockForStaff(connection, { caseId, staff, need: 'assign' });
        const now = toDbTimestamp(clock.now());
        await repository.assignCase(connection, { caseId, staffUserId: staff.userId });
        await auditRepository.addEvent(connection, {
          actorUserId: staff.userId,
          action: 'SUPPORT_CASE_ASSIGNED',
          resourceType: 'support_case',
          resourceKey: caseId,
          correlationId: requestId,
          occurredAt: now,
          metadata: { caseNumber: supportCase.caseNumber, before: { status: supportCase.status, assignedUserId: null }, after: { status: 'ASSIGNED', assignedUserId: staff.userId } },
        });
        return staffView(await repository.findCase(connection, caseId), await repository.listMessages(connection, { caseId, includeInternal: true }));
      });
    },

    /** POST /staff/support/cases/{id}/messages: a reply (CUSTOMER) or a note (INTERNAL). */
    async replyAsStaff({ staff, caseId, body, visibility }) {
      return db.withTransaction(async (connection) => {
        await lockForStaff(connection, { caseId, staff, need: 'work' });
        const now = toDbTimestamp(clock.now());
        const messageId = await repository.insertMessage(connection, { caseId, authorUserId: staff.userId, visibility, body });
        if (visibility === 'CUSTOMER') {
          await repository.recordFirstResponse(connection, { caseId, now });
          await addOutboxEvent(connection, { eventType: 'support.replied', caseId, messageId, now });
        }
        return staffView(await repository.findCase(connection, caseId), await repository.listMessages(connection, { caseId, includeInternal: true }));
      });
    },

    /** POST /staff/support/cases/{id}/resolve: answer the customer and resolve the case. */
    async resolve({ staff, caseId, note, requestId = 'no-request-id' }) {
      return db.withTransaction(async (connection) => {
        const supportCase = await lockForStaff(connection, { caseId, staff, need: 'work' });
        const now = toDbTimestamp(clock.now());
        const messageId = await repository.insertMessage(connection, { caseId, authorUserId: staff.userId, visibility: 'CUSTOMER', body: note });
        await repository.recordFirstResponse(connection, { caseId, now });
        await repository.resolveCase(connection, { caseId, now });
        await addOutboxEvent(connection, { eventType: 'support.resolved', caseId, messageId, now });
        await auditRepository.addEvent(connection, {
          actorUserId: staff.userId,
          action: 'SUPPORT_CASE_RESOLVED',
          resourceType: 'support_case',
          resourceKey: caseId,
          correlationId: requestId,
          occurredAt: now,
          // never the note itself: audit metadata holds ids and states only
          metadata: { caseNumber: supportCase.caseNumber, category: supportCase.category, before: { status: supportCase.status }, after: { status: 'RESOLVED' } },
        });
        return staffView(await repository.findCase(connection, caseId), await repository.listMessages(connection, { caseId, includeInternal: true }));
      });
    },
  };
}
