import { wordsIn } from '../../i18n/translate.js';
import { formatInstant } from '../../utils/dates.js';
import { describeGrant, STAFF_PAGES } from '../../utils/staffPermissions.js';
import { statusWord } from '../staffModeration/staffModerationModel.js';
import { describeAge, serviceWord } from '../staffOps/staffOpsModel.js';
import { priorityWord } from '../staffSupport/staffSupportModel.js';
import { STAFF_MESSAGES } from './messages.js';
import { formatCount } from './staffModel.js';

/**
 * The Staff Dashboard model (UX-1B.3): PURE functions that turn the answers of the EXISTING staff reads into what the Dashboard draws. No React, no store, no network, no figure of its own: every number below is a field of an answer
 * of an existing domain read (support list `total`, moderation queue `total`, research list `total` per document status, ops status counts, service controls), and nothing is guessed when a read is not ready.
 *
 * A "read" is the object the domain hooks already return: `{ status: 'off' | 'loading' | 'error' | 'ready', data, error, retry, retrying }`. `off` means the user holds no grant for it: it is never shown and never asked.
 *
 * `total` follows the contract of each list: the number of ALL rows of the filter that was asked (not the length of the page): support `scope=queue` is the open cases nobody has taken, `scope=mine` the cases assigned to the caller;
 * the moderation queue is every revision waiting for a decision; the research list is the documents of one DOCUMENT status (DRAFT, APPROVED = "Tayang", WITHDRAWN).
 *
 * A person with every role sees at most seven panels: what needs attention, four domains, the services and the roles. The language is the last argument, Indonesian when it is left out.
 */

/** The greeting of the page, from the hour of the day on the Jakarta clock of the app. */
export function greetingFor(date = new Date(), language = 'id') {
  const hour = Number(new Intl.DateTimeFormat('en-GB', { hour: '2-digit', hourCycle: 'h23', timeZone: 'Asia/Jakarta' }).format(date));
  return wordsIn(STAFF_MESSAGES, language)(`greeting.${hour < 11 ? 'morning' : hour < 15 ? 'noon' : hour < 18 ? 'afternoon' : 'evening'}`);
}

/** Today's date in words on the Jakarta clock of the app ("Selasa, 22 Desember 2026"); it is the clock of the device, never a date copied from a design. */
export const formatDateLine = (date = new Date(), language = 'id') => new Intl.DateTimeFormat(language === 'en' ? 'en-GB' : 'id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' }).format(date);

const isReady = (read) => read.status === 'ready' && read.data !== null;
/** The state of what is drawn from one read: `ready` only when the read is. `error` and `retry` come from the read. */
const stateOf = (read) => ({
  status: isReady(read) ? 'ready' : read.status === 'error' ? 'error' : 'loading',
  error: read.error ?? null,
  retry: read.retry,
  retrying: Boolean(read.retrying),
});

const attentionCount = (status) => status.attention.length + status.unknownAttention.length;

/** What the dashboard says about the attention list of the status read: known codes in words, an unknown code only as "something else". */
export function describeAttentionLine(status, language = 'id') {
  const say = wordsIn(STAFF_MESSAGES, language);
  const at = formatInstant(status.asOf, { language });
  if (attentionCount(status) === 0) return { tone: 'none', text: say('attention.none', { at }) };
  const unknown = status.unknownAttention.length;
  const what = [...status.attention.map((code) => say(`attention.${code}`)), ...(unknown > 0 ? [say('attention.unknown', { count: unknown })] : [])].join('; ');
  return { tone: 'attention', text: say('attention.some', { what, at }) };
}

/**
 * @param {{ supportMine: object, supportQueue: object, moderation: object, draft: object, published: object, withdrawn: object, opsStatus: object, controls: object }} reads
 * @param {{ securityOps?: boolean, grants?: string[] }} access `grants`: the KNOWN active grants of the session (never an unknown code), from the session and never from an answer.
 * @param {string} [language]
 */
export function describeDashboard(reads, { securityOps = false, grants = [] } = {}, language = 'id') {
  const say = wordsIn(STAFF_MESSAGES, language);
  const count = (value) => formatCount(value, language);
  const instant = (value) => formatInstant(value, { language });
  const on = (read) => read.status !== 'off';
  const tradingOps = grants.includes('TRADING_OPS');

  /** One figure from one read. A value exists ONLY when the read is ready (no zero stands in for "not loaded"). */
  const metric = (id, read, pick, attention = () => false) => ({ id, label: say(`metric.${id}`), ...stateOf(read), value: isReady(read) ? pick(read.data) : null, tone: isReady(read) && attention(read.data) ? 'attention' : 'none' });
  const total = (data) => count(data.total);

  /** The first row of one list read: a title and small facts. */
  const next = (read, describeItem, emptyKey) => {
    const first = isReady(read) ? read.data.items[0] : undefined;
    return { ...stateOf(read), empty: first === undefined, emptyText: say(emptyKey), item: first === undefined ? null : describeItem(first) };
  };
  const nextCase = (item) => ({
    title: `${item.caseNumber} · ${item.subject}`,
    meta: [
      { icon: 'priority-high', label: say('next.priority'), value: priorityWord(item.priority, language) },
      { icon: 'schedule', label: say('next.due'), value: item.firstResponseDueAt === null ? say('next.noDue') : say('next.dueAt', { at: instant(item.firstResponseDueAt) }) },
    ],
  });
  /** `postStatus` is optional here: a revision whose status is missing simply has no such fact (never a guess). */
  const nextRevision = (item) => ({
    title: say('next.revision', { id: item.postRevisionId, author: item.authorHandle }),
    meta: [
      typeof item.postStatus === 'string' && item.postStatus !== '' ? { icon: 'info', label: say('next.postStatus'), value: statusWord(item.postStatus, language) } : null,
      { icon: 'flag', label: say('next.reports'), value: say('next.reportCount', { count: count(item.openReports) }) },
      { icon: 'schedule', label: say('next.since'), value: say('next.sinceAt', { at: instant(item.waitingSince) }) },
    ],
  });

  /** The current state the status answer reports (no history, no threshold of our own). */
  const health = (data) => ({
    rows: [
      { label: say('health.oldest'), value: data.outbox.oldestDueAgeSeconds === null ? say('health.none') : describeAge(data.outbox.oldestDueAgeSeconds, language) },
      { label: say('health.overdue'), value: count(data.settlements.overdue) },
      { label: say('health.unknown'), value: count(data.unknownOrders.count) },
      { label: say('health.quote'), value: data.market.newestQuoteAgeSeconds === null ? say('health.noQuote') : say('health.ago', { age: describeAge(data.market.newestQuoteAgeSeconds, language) }) },
      { label: say('health.pool'), value: poolOf(data) },
    ],
    note: say('health.note', { at: instant(data.asOf) }),
  });
  const poolOf = (data) => say('health.of', { used: count(data.databasePool.inUse), max: count(data.databasePool.max) });

  const sections = [];
  const add = (page, section) => sections.push({ key: page, title: say(`page.${page}`), to: STAFF_PAGES[page].path, page: say(`page.${page}`), next: null, links: [], health: null, ...section });

  if (on(reads.supportMine) || on(reads.supportQueue)) {
    add('support', { metrics: [metric('mine', reads.supportMine, total), metric('queue', reads.supportQueue, total)], next: next(reads.supportQueue, nextCase, 'next.noCase') });
  }
  if (on(reads.moderation)) add('moderation', { metrics: [metric('revisions', reads.moderation, total)], next: next(reads.moderation, nextRevision, 'next.noRevision') });
  if (on(reads.draft) || on(reads.published) || on(reads.withdrawn)) {
    add('research', {
      metrics: [metric('draft', reads.draft, total), metric('published', reads.published, total), metric('withdrawn', reads.withdrawn, total)],
      links: [{ icon: 'add', label: say('research.new'), to: '/staff/riset/baru' }, { icon: 'group', label: say('research.authors'), to: '/staff/riset/penulis' }],
    });
  }
  if (on(reads.opsStatus)) {
    const status = reads.opsStatus;
    add('serviceStatus', {
      title: say('ops.title'),
      errorTitle: say('ops.error'),
      metrics: [
        metric('attention', status, (data) => count(attentionCount(data)), (data) => attentionCount(data) > 0),
        metric('dead', status, (data) => count(data.outbox.dead)),
        metric('due', status, (data) => count(data.outbox.due)),
        ...(securityOps ? [metric('violations', status, (data) => count(data.validation.violations))] : []),
        ...(securityOps && !tradingOps ? [metric('pool', status, poolOf)] : []), // TRADING_OPS has this figure in the health list
      ],
      health: tradingOps && isReady(status) ? health(status.data) : null,
    });
  }

  /** The switches of the service-controls answer, each with its name, whether it is on, and its one latest change (the answer holds no more history than that). */
  const services = (read) => {
    if (!isReady(read)) return { ...stateOf(read), rows: [], summary: null };
    const off = read.data.filter((control) => !control.enabled).length;
    return {
      ...stateOf(read),
      rows: read.data.map((control) => ({
        code: control.serviceCode,
        label: serviceWord(control.serviceCode, language),
        enabled: control.enabled,
        change: control.lastChange === null ? say('services.unchanged') : say(`services.${control.lastChange.action}`, { at: instant(control.lastChange.effectiveAt) }),
      })),
      summary: off === 0 ? say('services.allOn') : say('services.off', { count: count(off) }),
    };
  };

  return {
    sections,
    attention: isReady(reads.opsStatus) ? { status: 'ready', line: describeAttentionLine(reads.opsStatus.data, language) } : { status: reads.opsStatus.status },
    services: on(reads.controls) ? services(reads.controls) : null,
    roles: grants.length === 0 ? null : grants.map((code) => (code === 'ADMIN' ? say('roles.admin') : describeGrant(code, language))),
    busy: Object.values(reads).some((read) => read.status === 'loading'),
  };
}
