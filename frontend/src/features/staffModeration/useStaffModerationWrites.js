import { useCallback, useEffect, useRef, useState } from 'react';
import { getStaffModerationWriteApi } from '../../services/staffServices.js';
import { useLanguage } from '../../i18n/index.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { classifyStaffWriteFailure } from '../../utils/staffWriteOutcome.js';
import { checkDuration, checkReason } from '../../utils/staffModerationContract.js';
import { describeNotSent } from '../staff/staffModel.js';
import { checkDecisionDraft, checkRestrictionDraft, describeModerationRefusal } from './staffModerationModel.js';

/** A checked restriction as the contract takes it: no length means until it is revoked. */
const restrictionOf = (scope, durationDays) => {
  const days = checkDuration(durationDays).value;
  return { scope, ...(days === null ? {} : { durationDays: days }) };
};

/**
 * The three Staff Moderation writes, one at a time. A write starts only when the person confirms it, is sent ONCE (a second call while one is running is ignored: `busy` is a ref, so a double click or a second Enter can not start two), is
 * never retried and never undone, and nothing is changed on the screen before the server answers (no optimistic status, restriction or revocation). The answer of a write that arrives after the screen is gone (another session, another page)
 * is dropped. Each call returns what came of it, so the form that made it knows whether to keep its draft: 'success' (the server confirmed; the screen reads again), 'refused' (the contract's own refusal: nothing was done), 'uncertain' (it can
 * not be said: the draft stays, nothing more is sent, the person is offered a read), 'invalid' (the form is not valid: nothing was sent) or 'ignored' (another write is running). The reason lives only in the form and in this call: it is never
 * kept here, never logged and never put in browser storage.
 * @param {{ onApplied?: () => void }} options
 */
export function useModerationActions({ onApplied } = {}) {
  const language = useLanguage(); // a failure is worded in the language of the moment it happens
  const [running, setRunning] = useState(null); // 'decide' | 'grant' | 'revoke'
  const [refusal, setRefusal] = useState(null); // { kind, message, refreshHelps, stale }
  const [problems, setProblems] = useState({});
  const [notice, setNotice] = useState(null); // { kind: 'success' | 'uncertain', action: 'decide' | 'grant' | 'revoke', detail? }
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = useCallback(async (kind, send, detail) => {
    if (busy.current) return 'ignored';
    const generation = useAuthStore.getState().generation;
    busy.current = true;
    setRunning(kind);
    setRefusal(null);
    setProblems({});
    setNotice(null);
    const mine = () => alive.current && useAuthStore.getState().generation === generation;
    try {
      await send(generation);
      if (!mine()) return 'ignored';
      setNotice({ kind: 'success', action: kind, detail });
      onApplied?.();
      return 'success';
    } catch (error) {
      if (!mine()) return 'ignored';
      const outcome = classifyStaffWriteFailure(error);
      if (outcome === 'uncertain') {
        setNotice({ kind: 'uncertain', action: kind, detail });
        return 'uncertain';
      }
      setRefusal(outcome === 'not-sent' ? { kind, ...describeNotSent(language) } : { kind, ...describeModerationRefusal(error, kind, language) });
      return 'refused';
    } finally {
      busy.current = false;
      if (alive.current) setRunning(null);
    }
  }, [onApplied, language]);

  /** @param {{ postRevisionId: number, action: string, reason: string, reportId?: number, scope?: string, durationDays?: string | number | null }} input */
  const decide = useCallback(async ({ postRevisionId, action, reason, reportId, scope, durationDays }) => {
    if (busy.current) return 'ignored';
    const found = checkDecisionDraft({ action, reason, scope, days: durationDays }, language);
    if (Object.keys(found).length > 0) {
      setProblems(found);
      return 'invalid';
    }
    const restriction = action === 'RESTRICT' ? restrictionOf(scope, durationDays) : undefined;
    return run('decide', (generation) => getStaffModerationWriteApi().decide({ postRevisionId, action, reason: checkReason(reason).value, ...(reportId === undefined ? {} : { reportId }), ...(restriction === undefined ? {} : { restriction }), generation }), { action });
  }, [run, language]);

  /** @param {{ userId: number, scope: string, reason: string, durationDays?: string | number | null }} input */
  const grant = useCallback(async ({ userId, scope, reason, durationDays }) => {
    if (busy.current) return 'ignored';
    const found = checkRestrictionDraft({ reason, scope, days: durationDays }, language);
    if (Object.keys(found).length > 0) {
      setProblems(found);
      return 'invalid';
    }
    return run('grant', (generation) => getStaffModerationWriteApi().grantRestriction({ userId, reason: checkReason(reason).value, ...restrictionOf(scope, durationDays), generation }), { scope });
  }, [run, language]);

  /** @param {{ restrictionId: number, reason: string }} input */
  const revoke = useCallback(async ({ restrictionId, reason }) => {
    if (busy.current) return 'ignored';
    const checked = checkReason(reason, language);
    if (!checked.ok) {
      setProblems({ reason: checked.problem });
      return 'invalid';
    }
    return run('revoke', (generation) => getStaffModerationWriteApi().revokeRestriction({ restrictionId, reason: checked.value, generation }), { restrictionId });
  }, [run, language]);

  return { running, refusal, problems, notice, decide, grant, revoke, clearNotice: () => setNotice(null), clearRefusal: () => { setRefusal(null); setProblems({}); } };
}
