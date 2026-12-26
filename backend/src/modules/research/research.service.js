/**
 * Published research (developer guide 10.4, 11.4 and 14.2; decision D12).
 *
 * Readers (any signed-in user):
 *   list, document, one version, download. A reader sees a document only while it is APPROVED
 *   (it has a published version) and the reader may read its access class: PUBLIC, ENTITLED with
 *   an active grant, INTERNAL for staff. Anything else is "not found", so the API does not reveal
 *   which documents exist. Only PUBLISHED and SUPERSEDED versions are shown.
 *
 * Research publishers (staff role RESEARCH_PUBLISHER):
 *   documents and their stocks, versions (one uploaded PDF each, plus authors, trading ideas and
 *   lessons for the AI assistant),
 *   the workflow, access grants and authors. Every change is audited.
 *
 * Workflow (rules in research.rules.js): each step locks the document row first, so two steps on
 * the same document run one after the other. Four eyes: the person who approves or asks for
 * changes must not be the person who last submitted the version. Publishing a version supersedes
 * the version published before it; withdrawing the last published version withdraws the document.
 * A version approved with `scheduledPublishAt` is published by the worker when it is due, in the
 * name of its approver.
 */
import { badRequest, conflict, notFound, AppError } from '../../shared/errors.js';
import { toOffset } from '../../shared/pagination.js';
import { maskUsername } from '../../shared/text.js';
import { toDbTimestamp } from '../../shared/time.js';
import { isTrustedSource } from '../education/education.rules.js';
import {
  authorsProblem,
  EDITABLE_STATES,
  grantActive,
  ideaProblem,
  mayRead,
  OPEN_STATES,
  planTransition,
  READABLE_STATES,
} from './research.rules.js';

/** What a second person approved together with the lessons. One person alone must not change it afterwards. */
const SOURCE_FIELDS = ['title', 'publisher', 'canonicalUrl', 'documentType'];

const documentNotFound = () => notFound('RESEARCH_NOT_FOUND', 'Research document not found.');
const versionNotFound = () => notFound('VERSION_NOT_FOUND', 'Version not found.');

/** The file part of a version as a reader sees it. */
const readerFile = (version) => ({ available: version.fileStatus === 'CLEAN', sizeBytes: version.fileSizeBytes });

/** A version as a reader sees it. Authors and ideas are added for single-version views. */
function readerVersion(version) {
  return {
    versionNo: version.versionNo,
    status: version.status,
    publishedAt: version.publishedAt,
    reportingPeriod: version.reportingPeriod,
    sha256: version.sha256,
    file: readerFile(version),
  };
}

/** An access grant as a research publisher sees it: the reader's username is masked. */
const grantView = (grant, now) => ({ ...grant, username: maskUsername(grant.username), active: grantActive(grant, now) });

/** A version as a research publisher sees it (with the workflow fields and the file's scan state). */
function staffVersion(version) {
  return {
    versionNo: version.versionNo,
    status: version.status,
    reportingPeriod: version.reportingPeriod,
    publishedAt: version.publishedAt,
    scheduledPublishAt: version.scheduledPublishAt,
    approvedByUserId: version.approvedByUserId,
    sha256: version.sha256,
    file: version.fileId === null ? null : { fileId: version.fileId, status: version.fileStatus, sizeBytes: version.fileSizeBytes },
    createdAt: version.createdAt,
  };
}

function documentView(document, symbols) {
  return {
    documentId: document.documentId,
    title: document.title,
    publisher: document.publisher,
    documentType: document.documentType,
    accessClass: document.accessClass,
    canonicalUrl: document.canonicalUrl,
    licenseReference: document.licenseReference,
    symbols,
  };
}

const downloadName = (documentId, versionNo) => `research-${documentId}-v${versionNo}.pdf`;

export function createResearchService({ db, repository, filesService, auditRepository, clock, logger }) {
  const nowIso = () => toDbTimestamp(clock.now());

  const audit = (connection, { staff, requestId, action, resourceType, resourceKey, occurredAt, metadata }) =>
    auditRepository.addEvent(connection, {
      actorUserId: staff.userId,
      action,
      resourceType,
      resourceKey,
      correlationId: requestId,
      occurredAt,
      metadata,
    });

  /** The document if this reader may see it, else 404. */
  async function readableDocument(connection, { userId, role, documentId }) {
    const document = await repository.findDocument(connection, documentId);
    if (!document || document.status !== 'APPROVED') throw documentNotFound();
    const hasGrant =
      document.accessClass === 'ENTITLED' && (await repository.hasActiveGrant(connection, { userId, documentId, now: nowIso() }));
    if (!mayRead({ accessClass: document.accessClass, role, hasGrant })) throw documentNotFound();
    return document;
  }

  /** A readable version of a readable document, else 404. */
  async function readableVersion(connection, { userId, role, documentId, versionNo }) {
    const document = await readableDocument(connection, { userId, role, documentId });
    const version = await repository.findVersionByNo(connection, { documentId, versionNo });
    if (!version || !READABLE_STATES.includes(version.status)) throw versionNotFound();
    return { document, version };
  }

  /** Authors and trading ideas of one version. */
  async function versionDetails(connection, versionId) {
    const [authors, ideas] = await Promise.all([
      repository.authorsOf(connection, [versionId]),
      repository.ideasOf(connection, [versionId]),
    ]);
    return { authors: authors.get(versionId), tradingIdeas: ideas.get(versionId) };
  }

  /** Symbols -> instrument ids; 400 when one is unknown. */
  async function instrumentIds(connection, symbols) {
    const unique = [...new Set(symbols)];
    const found = await repository.findInstruments(connection, unique);
    const bySymbol = new Map(found.map((i) => [i.symbol, i.instrumentId]));
    const unknown = unique.filter((s) => !bySymbol.has(s));
    if (unknown.length) throw badRequest('UNKNOWN_SYMBOL', `Unknown stock: ${unknown.join(', ')}.`, { symbols: unknown });
    return bySymbol;
  }

  /** Checks authors (exist, ACTIVE, one LEAD) and ideas (prices, stocks); returns ideas with instrument ids. */
  async function checkContent(connection, { authors, ideas }) {
    if (authors) {
      const problem = authorsProblem(authors);
      if (problem) throw badRequest('INVALID_AUTHORS', problem);
      const known = new Map((await repository.listAuthors(connection)).map((a) => [a.authorId, a]));
      const bad = authors.filter((a) => known.get(a.authorId)?.status !== 'ACTIVE').map((a) => a.authorId);
      if (bad.length) throw badRequest('INVALID_AUTHORS', `Unknown or inactive author: ${bad.join(', ')}.`, { authorIds: bad });
    }
    if (!ideas) return null;
    if (new Set(ideas.map((i) => i.symbol)).size !== ideas.length) throw badRequest('INVALID_IDEAS', 'One trading idea per stock.');
    for (const idea of ideas) {
      const problem = ideaProblem(idea);
      if (problem) throw badRequest('INVALID_IDEAS', `${idea.symbol}: ${problem}`);
    }
    const bySymbol = await instrumentIds(connection, ideas.map((i) => i.symbol));
    return ideas.map((idea) => ({ ...idea, instrumentId: bySymbol.get(idea.symbol) }));
  }

  const lessonsOfVersion = async (connection, versionId) => (await repository.lessonsOf(connection, [versionId])).get(versionId);

  function checkLessons(document, lessons) {
    if (lessons?.length && document.documentType !== 'EDUCATION') {
      throw badRequest('LESSONS_NOT_ALLOWED', 'Only an EDUCATION document can have lessons for the assistant.');
    }
  }

  const lessonsWithoutSource = async (connection, document, versionId) =>
    (await lessonsOfVersion(connection, versionId)).length > 0 && !(document.documentType === 'EDUCATION' && isTrustedSource(document.canonicalUrl));

  /** Locks a RESEARCH_VERSION upload of this publisher that no version uses yet. */
  async function lockUnusedFile(connection, { userId, fileId }) {
    const file = await filesService.lockForAttach(connection, { userId, fileId, purpose: 'RESEARCH_VERSION' });
    const usage = await filesService.usage(connection, fileId);
    if (usage.versions > 0) throw conflict('FILE_ALREADY_USED', `File ${fileId} already belongs to a version.`);
    return file;
  }

  /** Locks the document and finds one of its versions (staff side). */
  async function lockVersion(connection, { documentId, versionNo }) {
    const document = await repository.lockDocument(connection, documentId);
    if (!document) throw documentNotFound();
    const version = await repository.findVersionByNo(connection, { documentId, versionNo });
    if (!version) throw versionNotFound();
    return { document, version };
  }

  /**
   * Publishes an APPROVED version (manual step or the scheduled job). The caller holds the
   * document lock. Supersedes the version published before it.
   */
  async function applyPublish(connection, { document, version, actorUserId, now }) {
    const previous = (await repository.listVersions(connection, { documentId: document.documentId, states: ['PUBLISHED'] }))[0] ?? null;
    if (previous) {
      await repository.setVersionStatus(connection, { versionId: previous.versionId, status: 'SUPERSEDED' });
      await repository.insertEvent(connection, { versionId: previous.versionId, actorUserId, eventType: 'SUPERSEDED', occurredAt: now });
    }
    await repository.setVersionStatus(connection, { versionId: version.versionId, status: 'PUBLISHED', publishedAt: now });
    await repository.insertEvent(connection, {
      versionId: version.versionId,
      actorUserId,
      eventType: 'PUBLISHED',
      occurredAt: now,
      supersedesVersionId: previous?.versionId ?? null,
    });
    if (document.status !== 'APPROVED') await repository.setDocumentStatus(connection, { documentId: document.documentId, status: 'APPROVED' });
    return previous;
  }

  /** Full staff view of one document. */
  async function staffDocument(connection, documentId) {
    const document = await repository.findDocument(connection, documentId);
    if (!document) throw documentNotFound();
    const symbols = (await repository.symbolsOf(connection, [documentId])).get(documentId);
    const versions = await repository.listVersions(connection, { documentId });
    const ids = versions.map((v) => v.versionId);
    const [authors, ideas, lessons] = await Promise.all([
      repository.authorsOf(connection, ids),
      repository.ideasOf(connection, ids),
      repository.lessonsOf(connection, ids),
    ]);
    const withEvents = [];
    for (const version of versions) {
      withEvents.push({
        ...staffVersion(version),
        authors: authors.get(version.versionId),
        tradingIdeas: ideas.get(version.versionId),
        lessons: lessons.get(version.versionId),
        events: await repository.listEvents(connection, version.versionId),
      });
    }
    return { ...documentView(document, symbols), status: document.status, createdAt: document.createdAt, versions: withEvents };
  }

  return {
    // ───────────── readers ─────────────

    /** Documents this reader may see, newest publication first, each with its current version. */
    async list({ userId, role, documentType, symbol, page }) {
      return db.withConnection(async (connection) => {
        const filter = { userId, isStaff: role === 'STAFF', now: nowIso(), documentType, symbol };
        const total = await repository.countReadable(connection, filter);
        const rows = await repository.listReadable(connection, { ...filter, ...toOffset(page) });
        const symbols = await repository.symbolsOf(connection, rows.map((r) => r.document.documentId));
        const data = rows.map(({ document, version }) => ({
          documentId: document.documentId,
          title: document.title,
          publisher: document.publisher,
          documentType: document.documentType,
          accessClass: document.accessClass,
          symbols: symbols.get(document.documentId),
          currentVersion: readerVersion(version),
        }));
        return { data, total };
      });
    },

    /**
     * GET /research/most-cited: up to `limit` documents this reader may see, most cited by
     * published community posts of the last `days` days first, with the number of posts.
     */
    async mostCited({ userId, role, days, limit }) {
      return db.withConnection(async (connection) => {
        const now = clock.now();
        const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
        const rows = await repository.listMostCited(connection, { userId, isStaff: role === 'STAFF', now: now.toISOString(), since, limit });
        const symbols = await repository.symbolsOf(connection, rows.map((r) => r.document.documentId));
        return {
          days,
          since,
          data: rows.map(({ document, version, citations }) => ({
            documentId: document.documentId,
            title: document.title,
            publisher: document.publisher,
            documentType: document.documentType,
            accessClass: document.accessClass,
            symbols: symbols.get(document.documentId),
            currentVersion: readerVersion(version),
            citations,
          })),
          asOf: now.toISOString(),
        };
      });
    },

    /** One document with its readable versions; the current one with authors and trading ideas. */
    async get({ userId, role, documentId }) {
      return db.withConnection(async (connection) => {
        const document = await readableDocument(connection, { userId, role, documentId });
        const symbols = (await repository.symbolsOf(connection, [documentId])).get(documentId);
        const versions = await repository.listVersions(connection, { documentId, states: READABLE_STATES });
        const current = versions.find((v) => v.status === 'PUBLISHED') ?? null;
        return {
          ...documentView(document, symbols),
          currentVersion: current ? { ...readerVersion(current), ...(await versionDetails(connection, current.versionId)) } : null,
          versions: versions.map(readerVersion).reverse(),
        };
      });
    },

    async getVersion({ userId, role, documentId, versionNo }) {
      return db.withConnection(async (connection) => {
        const { version } = await readableVersion(connection, { userId, role, documentId, versionNo });
        return { documentId, ...readerVersion(version), ...(await versionDetails(connection, version.versionId)) };
      });
    },

    /** The PDF of a readable version. 409 FILE_NOT_AVAILABLE when it has no clean file. */
    async download({ userId, role, documentId, versionNo }) {
      return db.withConnection(async (connection) => {
        const { version } = await readableVersion(connection, { userId, role, documentId, versionNo });
        if (version.fileId === null) throw conflict('FILE_NOT_AVAILABLE', 'This version has no downloadable file.', { status: null });
        const file = await filesService.readClean(connection, version.fileId);
        return { ...file, fileName: downloadName(documentId, versionNo) };
      });
    },

    // ───────────── research publishers: documents ─────────────

    async staffList({ status, page }) {
      return db.withConnection(async (connection) => {
        const total = await repository.countAll(connection, { status });
        const rows = await repository.listAll(connection, { status, ...toOffset(page) });
        const symbols = await repository.symbolsOf(connection, rows.map((r) => r.documentId));
        const data = rows.map((row) => ({
          ...documentView(row, symbols.get(row.documentId)),
          status: row.status,
          latestVersion: row.latestVersion,
          createdAt: row.createdAt,
        }));
        return { data, total };
      });
    },

    async staffGet({ documentId }) {
      return db.withConnection((connection) => staffDocument(connection, documentId));
    },

    async createDocument({ staff, requestId, symbols, ...fields }) {
      return db.withTransaction(async (connection) => {
        const now = nowIso();
        const bySymbol = await instrumentIds(connection, symbols);
        const documentId = await repository.insertDocument(connection, { ...fields, createdAt: now });
        await repository.replaceInstruments(connection, { documentId, instrumentIds: [...bySymbol.values()], createdAt: now });
        await audit(connection, {
          staff,
          requestId,
          action: 'RESEARCH_DOCUMENT_CREATED',
          resourceType: 'research_document',
          resourceKey: documentId,
          occurredAt: now,
          metadata: { title: fields.title, accessClass: fields.accessClass, documentType: fields.documentType, symbols },
        });
        return staffDocument(connection, documentId);
      });
    },

    /** Changes the details of a document. Fields left out stay as they are. */
    async updateDocument({ staff, requestId, documentId, symbols, ...changes }) {
      return db.withTransaction(async (connection) => {
        const now = nowIso();
        const document = await repository.lockDocument(connection, documentId);
        if (!document) throw documentNotFound();
        const next = { ...document, ...Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined)) };
        if (SOURCE_FIELDS.some((field) => next[field] !== document[field])) {
          const reviewed = await repository.listVersions(connection, { documentId, states: ['IN_REVIEW', 'APPROVED', 'PUBLISHED'] });
          const lessons = await repository.lessonsOf(connection, reviewed.map((v) => v.versionId));
          if ([...lessons.values()].some((list) => list.length)) {
            throw conflict('SOURCE_LOCKED', `The assistant's lessons were reviewed with this source, so ${SOURCE_FIELDS.join(', ')} cannot change. Withdraw the version first.`);
          }
        }
        await repository.updateDocument(connection, { ...next, documentId });
        if (symbols) {
          const bySymbol = await instrumentIds(connection, symbols);
          await repository.replaceInstruments(connection, { documentId, instrumentIds: [...bySymbol.values()], createdAt: now });
        }
        await audit(connection, {
          staff,
          requestId,
          action: 'RESEARCH_DOCUMENT_UPDATED',
          resourceType: 'research_document',
          resourceKey: documentId,
          occurredAt: now,
          metadata: { changed: Object.keys(changes).filter((k) => changes[k] !== undefined).concat(symbols ? ['symbols'] : []), accessClassBefore: document.accessClass, accessClass: next.accessClass },
        });
        return staffDocument(connection, documentId);
      });
    },

    // ───────────── research publishers: versions ─────────────

    /**
     * Starts a new version from an uploaded PDF (any scan state; it must be CLEAN to submit).
     * A document has at most one version in preparation at a time.
     */
    async createVersion({ staff, requestId, documentId, fileId, reportingPeriod = null, authors, tradingIdeas = [], lessons = [] }) {
      return db.withTransaction(async (connection) => {
        const now = nowIso();
        const document = await repository.lockDocument(connection, documentId);
        if (!document) throw documentNotFound();
        const open = await repository.listVersions(connection, { documentId, states: OPEN_STATES });
        if (open.length) {
          throw conflict('VERSION_IN_PROGRESS', `Version ${open[0].versionNo} is still ${open[0].status}; finish it first.`, {
            versionNo: open[0].versionNo,
            status: open[0].status,
          });
        }
        const ideas = await checkContent(connection, { authors, ideas: tradingIdeas });
        checkLessons(document, lessons);
        const file = await lockUnusedFile(connection, { userId: staff.userId, fileId });
        const versionNo = (await repository.maxVersionNo(connection, documentId)) + 1;
        const versionId = await repository.insertVersion(connection, {
          documentId,
          versionNo,
          reportingPeriod,
          storageKey: file.storageKey,
          sha256: file.sha256,
          fileId,
          createdAt: now,
        });
        await repository.replaceVersionAuthors(connection, { versionId, authors, createdAt: now });
        await repository.replaceIdeas(connection, { versionId, ideas, createdAt: now });
        await repository.replaceLessons(connection, { versionId, lessons, createdAt: now });
        await repository.insertEvent(connection, { versionId, actorUserId: staff.userId, eventType: 'DRAFT_CREATED', occurredAt: now });
        await audit(connection, {
          staff,
          requestId,
          action: 'RESEARCH_VERSION_CREATED',
          resourceType: 'document_version',
          resourceKey: versionId,
          occurredAt: now,
          metadata: { documentId, versionNo, fileId, sha256: file.sha256 },
        });
        return staffDocument(connection, documentId);
      });
    },

    /** Changes a version that is still DRAFT or CHANGES_REQUESTED. Fields left out stay as they are. */
    async updateVersion({ staff, requestId, documentId, versionNo, fileId, reportingPeriod, authors, tradingIdeas, lessons }) {
      return db.withTransaction(async (connection) => {
        const now = nowIso();
        const { document, version } = await lockVersion(connection, { documentId, versionNo });
        if (!EDITABLE_STATES.includes(version.status)) {
          throw conflict('INVALID_WORKFLOW_STATE', `Only a version in ${EDITABLE_STATES.join(' or ')} can be changed; it is ${version.status}.`);
        }
        const ideas = await checkContent(connection, { authors, ideas: tradingIdeas });
        checkLessons(document, lessons);
        let file = null;
        if (fileId !== undefined && fileId !== version.fileId) file = await lockUnusedFile(connection, { userId: staff.userId, fileId });
        await repository.updateVersionContent(connection, {
          versionId: version.versionId,
          reportingPeriod: reportingPeriod === undefined ? version.reportingPeriod : reportingPeriod,
          storageKey: file ? file.storageKey : version.storageKey,
          sha256: file ? file.sha256 : version.sha256,
          fileId: file ? fileId : version.fileId,
        });
        if (authors) await repository.replaceVersionAuthors(connection, { versionId: version.versionId, authors, createdAt: now });
        if (ideas) await repository.replaceIdeas(connection, { versionId: version.versionId, ideas, createdAt: now });
        if (lessons) await repository.replaceLessons(connection, { versionId: version.versionId, lessons, createdAt: now });
        await audit(connection, {
          staff,
          requestId,
          action: 'RESEARCH_VERSION_UPDATED',
          resourceType: 'document_version',
          resourceKey: version.versionId,
          occurredAt: now,
          metadata: {
            documentId,
            versionNo,
            fileId: file ? fileId : undefined,
            changed: ['fileId', 'reportingPeriod', 'authors', 'tradingIdeas', 'lessons'].filter(
              (k) => ({ fileId, reportingPeriod, authors, tradingIdeas, lessons })[k] !== undefined,
            ),
          },
        });
        return staffDocument(connection, documentId);
      });
    },

    /**
     * One workflow step: submit, requestChanges, approve (optionally with scheduledPublishAt),
     * publish or withdraw.
     */
    async transition({ staff, requestId, documentId, versionNo, action, reason = null, scheduledPublishAt = null }) {
      return db.withTransaction(async (connection) => {
        const now = nowIso();
        const { document, version } = await lockVersion(connection, { documentId, versionNo });
        const submittedBy = await repository.lastSubmitter(connection, version.versionId);
        const plan = planTransition(action, {
          status: version.status,
          actorUserId: staff.userId,
          submittedBy,
          fileStatus: version.fileStatus,
          scheduledPublishAt: version.scheduledPublishAt,
          now: clock.now(),
          lessonsWithoutSource: await lessonsWithoutSource(connection, document, version.versionId),
        });
        if (plan.problem) throw new AppError(plan.problem.status, plan.problem.code, plan.problem.message);
        if (action === 'approve' && scheduledPublishAt && Date.parse(scheduledPublishAt) <= clock.now().getTime()) {
          throw badRequest('SCHEDULE_IN_PAST', 'scheduledPublishAt must be in the future.');
        }

        let superseded = null;
        if (action === 'publish') {
          superseded = await applyPublish(connection, { document, version, actorUserId: staff.userId, now });
        } else {
          await repository.setVersionStatus(connection, {
            versionId: version.versionId,
            status: plan.newStatus,
            ...(action === 'approve' ? { approvedByUserId: staff.userId, scheduledPublishAt } : {}),
          });
          await repository.insertEvent(connection, { versionId: version.versionId, actorUserId: staff.userId, eventType: plan.eventType, occurredAt: now, reason });
          if (action === 'withdraw') {
            const stillPublished = await repository.listVersions(connection, { documentId, states: ['PUBLISHED'] });
            if (stillPublished.length === 0) await repository.setDocumentStatus(connection, { documentId, status: 'WITHDRAWN' });
          }
        }
        await audit(connection, {
          staff,
          requestId,
          action: `RESEARCH_VERSION_${plan.eventType}`,
          resourceType: 'document_version',
          resourceKey: version.versionId,
          occurredAt: now,
          metadata: {
            documentId,
            versionNo,
            from: version.status,
            to: plan.newStatus,
            reason,
            scheduledPublishAt: action === 'approve' ? scheduledPublishAt : undefined,
            submittedBy,
            supersededVersionNo: superseded?.versionNo,
          },
        });
        return staffDocument(connection, documentId);
      });
    },

    /**
     * Worker: publishes APPROVED versions whose scheduled time has come, in the name of their
     * approver. Each version is its own transaction; a version that changed meanwhile is skipped.
     */
    async publishDue({ limit = 10 } = {}) {
      const due = await db.withConnection((connection) => repository.listDueScheduled(connection, { now: nowIso(), limit }));
      const published = [];
      for (const versionId of due) {
        const done = await db.withTransaction(async (connection) => {
          const peek = await repository.findVersion(connection, versionId);
          if (!peek) return false;
          const document = await repository.lockDocument(connection, peek.documentId);
          const version = await repository.findVersion(connection, versionId);
          const plan = planTransition('publish', {
            status: version.status,
            actorUserId: version.approvedByUserId,
            submittedBy: null,
            fileStatus: version.fileStatus,
            scheduledPublishAt: version.scheduledPublishAt,
            now: clock.now(),
            lessonsWithoutSource: await lessonsWithoutSource(connection, document, versionId),
          });
          if (plan.problem) {
            logger?.warn({ event: 'research_publish_skipped', versionId, code: plan.problem.code });
            return false;
          }
          const now = nowIso();
          const superseded = await applyPublish(connection, { document, version, actorUserId: version.approvedByUserId, now });
          await audit(connection, {
            staff: { userId: version.approvedByUserId },
            // No request: the job run is named instead (audit rows always carry a correlation id).
            requestId: `job-research_publish-${versionId}`,
            action: 'RESEARCH_VERSION_PUBLISHED',
            resourceType: 'document_version',
            resourceKey: versionId,
            occurredAt: now,
            metadata: { documentId: document.documentId, versionNo: version.versionNo, scheduled: true, supersededVersionNo: superseded?.versionNo },
          });
          return true;
        });
        if (done) published.push(versionId);
      }
      if (published.length) logger?.info({ event: 'research_published', versionIds: published });
      return { published: published.length };
    },

    /** The PDF of any version with a CLEAN file, for review. */
    async staffDownload({ documentId, versionNo }) {
      return db.withConnection(async (connection) => {
        const version = await repository.findVersionByNo(connection, { documentId, versionNo });
        if (!version) throw versionNotFound();
        if (version.fileId === null) throw conflict('FILE_NOT_AVAILABLE', 'This version has no downloadable file.', { status: null });
        const file = await filesService.readClean(connection, version.fileId);
        return { ...file, fileName: downloadName(documentId, versionNo) };
      });
    },

    // ───────────── research publishers: access grants ─────────────

    async listGrants({ documentId }) {
      return db.withConnection(async (connection) => {
        if (!(await repository.findDocument(connection, documentId))) throw documentNotFound();
        const now = clock.now();
        const grants = await repository.listGrants(connection, documentId);
        return { data: grants.map((g) => grantView(g, now)) };
      });
    },

    /** Gives one user access to an ENTITLED document. A user has at most one current or future grant per document. */
    async grantAccess({ staff, requestId, documentId, userId, validFrom = null, validUntil = null }) {
      return db.withTransaction(async (connection) => {
        const now = nowIso();
        const from = validFrom ?? now;
        if (validUntil && Date.parse(validUntil) <= Date.parse(from)) throw badRequest('INVALID_PERIOD', 'validUntil must be after validFrom.');
        const document = await repository.lockDocument(connection, documentId);
        if (!document) throw documentNotFound();
        if (document.accessClass !== 'ENTITLED') {
          throw conflict('NOT_ENTITLED_DOCUMENT', `Access grants are only for ENTITLED documents; this one is ${document.accessClass}.`);
        }
        const user = await repository.findUser(connection, userId);
        if (!user || user.status !== 'ACTIVE') throw notFound('USER_NOT_FOUND', 'No active user with this id.');
        const nowMs = Date.parse(now);
        const current = (await repository.listGrants(connection, documentId)).find(
          (g) => g.userId === userId && g.revokedAt === null && (g.validUntil === null || Date.parse(g.validUntil) > nowMs),
        );
        if (current) throw conflict('GRANT_EXISTS', 'This user already has a current or future grant for this document.', { grantId: current.grantId });
        const grantId = await repository.insertGrant(connection, { userId, documentId, validFrom: from, validUntil, createdAt: now });
        await audit(connection, {
          staff,
          requestId,
          action: 'RESEARCH_ACCESS_GRANTED',
          resourceType: 'research_access_grant',
          resourceKey: grantId,
          occurredAt: now,
          metadata: { documentId, userId, validFrom: from, validUntil },
        });
        const grant = await repository.findGrant(connection, grantId);
        return grantView(grant, clock.now());
      });
    },

    async revokeGrant({ staff, requestId, documentId, grantId, reason }) {
      return db.withTransaction(async (connection) => {
        const now = nowIso();
        const grant = await repository.findGrant(connection, grantId, { lock: true });
        if (!grant || grant.documentId !== documentId) throw notFound('GRANT_NOT_FOUND', 'Access grant not found.');
        if (grant.revokedAt !== null) throw conflict('GRANT_ALREADY_REVOKED', 'This grant was revoked already.');
        await repository.revokeGrant(connection, { grantId, revokedAt: now });
        await audit(connection, {
          staff,
          requestId,
          action: 'RESEARCH_ACCESS_REVOKED',
          resourceType: 'research_access_grant',
          resourceKey: grantId,
          occurredAt: now,
          metadata: { documentId, userId: grant.userId, reason },
        });
        const revoked = await repository.findGrant(connection, grantId);
        return { ...grantView(revoked, clock.now()), active: false };
      });
    },

    // ───────────── research publishers: authors ─────────────

    async listAuthors() {
      return db.withConnection(async (connection) => ({ data: await repository.listAuthors(connection) }));
    },

    async createAuthor({ staff, requestId, userId = null, displayName, organization = null, authorType, credentialReference = null }) {
      return db.withTransaction(async (connection) => {
        const now = nowIso();
        if (userId !== null) {
          const user = await repository.findUser(connection, userId);
          if (!user || user.role !== 'STAFF') throw badRequest('INVALID_AUTHOR_USER', 'An author account must be a staff user.');
        }
        const authorId = await repository.insertAuthor(connection, { userId, displayName, organization, authorType, credentialReference, createdAt: now });
        await audit(connection, {
          staff,
          requestId,
          action: 'RESEARCH_AUTHOR_CREATED',
          resourceType: 'research_author',
          resourceKey: authorId,
          occurredAt: now,
          metadata: { displayName, authorType, userId },
        });
        return (await repository.listAuthors(connection)).find((a) => a.authorId === authorId);
      });
    },
  };
}
