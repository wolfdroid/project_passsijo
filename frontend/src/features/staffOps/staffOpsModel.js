import { translate, wordsIn } from '../../i18n/translate.js';
import { formatInstant } from '../../utils/dates.js';
import { OUTBOX_STATUSES, SERVICE_CODES } from '../../utils/staffOpsContract.js';
import { canReplayOutbox, switchableServices } from '../../utils/staffOpsPermissions.js';
import { describeGrant, readStaffGrants } from '../../utils/staffPermissions.js';
import { describeStaffRefusal } from '../staff/staffModel.js';
import { OPS_MESSAGES } from './messages.js';

/** The models of Staff Operations: pure functions that put codes into words. The language is the last argument, Indonesian when it is left out. */

export const SERVICE_ICONS = Object.freeze({ ORDER_SUBMISSION: 'send', SIMULATED_TRANSFERS: 'swap-horiz', AI: 'smart-toy', COMMUNITY_POSTING: 'community', UPLOADS: 'upload-file', MARKET_DATA: 'trending-up' });
export const serviceWord = (code, language = 'id') => translate(OPS_MESSAGES, language, `service.${code}`);
/** "Matikan Data pasar": the ONE action on the ONE service, in words. */
export const switchWord = (code, action, language = 'id') => translate(OPS_MESSAGES, language, `switch.${action}`, { service: serviceWord(code, language) });

/** The error category of the server in words when it is known, else the category itself as plain text (never a guess about what it means). */
export function describeErrorCategory(code, language = 'id') {
  if (code === null) return translate(OPS_MESSAGES, language, 'none');
  return Object.hasOwn(OPS_MESSAGES.id, `why.${code}`) ? translate(OPS_MESSAGES, language, `why.${code}`) : code;
}

/** The grants that matter in Operations, in the order of the menu. */
const OPS_GRANTS = Object.freeze(['TRADING_OPS', 'AI_OPS', 'SECURITY_OPS', 'ADMIN']);

/**
 * "Peran Anda: …" (FigCraft Ops): what THIS session may do on ONE page of Operations. It is built from the permission helpers (the same functions that decide which button is a button), never from a table of its own, so the sentence can
 * not promise what the buttons do not offer. The server stays the authority.
 * @param {object | null} user @param {'status' | 'controls'} page
 */
export function describeOpsRole(user, page, language = 'id', now = Date.now()) {
  const say = wordsIn(OPS_MESSAGES, language);
  const roles = readStaffGrants(user, now).known.filter((code) => OPS_GRANTS.includes(code)).map((code) => describeGrant(code, language));
  const switchable = switchableServices(user, now);
  const may = page === 'status' ? say(canReplayOutbox(user, now) ? 'role.replay' : 'role.noReplay')
    : switchable.length === SERVICE_CODES.length ? say('role.all')
      : switchable.length > 0 ? say('role.some', { services: switchable.map((code) => serviceWord(code, language)).join(', ') }) : say('role.noSwitch');
  return `${say('role.is', { roles: roles.length > 0 ? roles.join(', ') : say('role.none') })} ${may}`;
}

export function describeAge(seconds, language = 'id') {
  if (seconds === null || seconds === undefined) return null;
  const say = wordsIn(OPS_MESSAGES, language);
  if (seconds < 60) return say('age.seconds', { seconds });
  if (seconds < 3600) return say('age.minutes', { minutes: Math.floor(seconds / 60) });
  return say('age.hours', { hours: Math.floor(seconds / 3600), minutes: Math.floor((seconds % 3600) / 60) });
}

/** The sentence about the latest change of a switch, from what the server says (never an invented history). */
export function describeLastChange(lastChange, language = 'id') {
  const say = wordsIn(OPS_MESSAGES, language);
  if (lastChange === null) return say('change.none');
  const since = say(`change.${lastChange.action === 'DISABLE' ? 'DISABLE' : 'ENABLE'}`, { at: formatInstant(lastChange.effectiveAt, { language }) });
  return lastChange.expiresAt === null ? since : `${since} ${say('change.expires', { at: formatInstant(lastChange.expiresAt, { language }) })}`;
}

const ISSUE_FIELD = Object.freeze({ ONLY_FOR_DISABLE: 'expiresAt', NOT_IN_FUTURE: 'expiresAt' });
function fieldProblems(error, language) {
  const out = {};
  for (const item of error?.details?.fieldErrors ?? []) {
    const field = ISSUE_FIELD[item.issue] ?? (item.field === 'reason' || item.field === 'expiresAt' ? item.field : null);
    if (field && out[field] === undefined) out[field] = translate(OPS_MESSAGES, language, field === 'reason' ? 'refused.reason' : 'refused.expiry');
  }
  return out;
}

/** What a REFUSED write says to a person, from the status and the code only (never the text of the server), and the problems of the fields it names. */
export function describeRefusal(error, { kind }, language = 'id') {
  const say = wordsIn(OPS_MESSAGES, language);
  const fields = fieldProblems(error, language);
  if (kind === 'replay' && error?.status === 404) return { message: say('refused.gone'), fields, refreshHelps: true };
  if (kind === 'replay' && error?.status === 409) {
    const now = error.details?.values?.status;
    const known = typeof now === 'string' && OUTBOX_STATUSES.includes(now);
    return { message: known ? say('refused.notDeadNow', { status: say(`outbox.${now}`) }) : say('refused.notDead'), fields, refreshHelps: true };
  }
  return { ...describeStaffRefusal(error, language), fields };
}
