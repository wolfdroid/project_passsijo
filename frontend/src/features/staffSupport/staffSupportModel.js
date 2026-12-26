import { translate, wordsIn } from '../../i18n/translate.js';
import { CASE_STATUSES } from '../../utils/staffSupportContract.js';
import { describeStaffRefusal } from '../staff/staffModel.js';
import { SUPPORT_MESSAGES } from './messages.js';

/** The models of Staff Support: pure functions that put codes into words. The language is the last argument, Indonesian when it is left out. */

export const STATUS_TONES = Object.freeze({ OPEN: 'menunggu', ASSIGNED: 'aktif', RESOLVED: 'netral', CLOSED: 'netral' });
export const CATEGORY_ICONS = Object.freeze({ ACCOUNT: 'person', TRADING: 'trending-up', FUNDING: 'funds', TECHNICAL: 'settings', AI: 'smart-toy', COMMUNITY: 'community', APPEAL: 'gavel', OTHER: 'help' });
/** The two tabs of the queue (UX-1B.4, FigCraft "Kasus saya" and "Antrean"). Each is ONE scope of the server; there is no merged "Semua" list. */
export const TABS = Object.freeze(['mine', 'queue']);

export const priorityWord = (code, language = 'id') => translate(SUPPORT_MESSAGES, language, `priority.${code}`);
/** Whether a priority asks for the eye. */
export const isPressing = (code) => code === 'URGENT' || code === 'HIGH';

/** What a REFUSED write says to a person (status and code only, never the server's text). `refreshHelps`: reading the case again explains it. */
export function describeSupportRefusal(error, language = 'id') {
  const say = wordsIn(SUPPORT_MESSAGES, language);
  if (error?.status === 404) return { message: say('refused.gone'), refreshHelps: true };
  if (error?.status === 409) {
    const status = error.details?.values?.status;
    const now = typeof status === 'string' && CASE_STATUSES.includes(status) ? say('refused.now', { status: say(`status.${status}`) }) : '';
    return { message: say(error.code === 'CASE_NOT_ASSIGNABLE' ? 'refused.taken' : 'refused.notYours', { now }), refreshHelps: true };
  }
  return describeStaffRefusal(error, language);
}
