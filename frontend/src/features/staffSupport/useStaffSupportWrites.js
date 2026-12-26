import { useCallback, useEffect, useRef, useState } from 'react';
import { translate, useLanguage } from '../../i18n/index.js';
import { getStaffSupportWriteApi } from '../../services/staffServices.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { classifyStaffWriteFailure } from '../../utils/staffWriteOutcome.js';
import { checkMessageText, checkResolutionNote, VISIBILITIES } from '../../utils/staffSupportContract.js';
import { describeNotSent } from '../staff/staffModel.js';
import { SUPPORT_MESSAGES } from './messages.js';
import { describeSupportRefusal } from './staffSupportModel.js';

/**
 * The three Staff Support writes of ONE case, one at a time. A write starts only when the person asks for it, is sent ONCE (a second call while one is running is ignored: `busy` is a ref, so a double click or a second Enter can not start two),
 * is never retried and never undone, and nothing is changed on the screen before the server answers (no optimistic message, assignment or status). The answer of a write that arrives after the screen is gone (another session, another page) is
 * dropped. Each call returns what came of it, so the form that made it knows whether to keep its draft: 'success' (the server confirmed; the screen reads the case again), 'refused' (the contract's own refusal: nothing was done), 'uncertain'
 * (it can not be said: the draft stays, nothing more is sent, the person is offered a read), 'invalid' (the form is not valid: nothing was sent) or 'ignored' (another write is running). The text of a message lives only in the form and in this
 * call: it is never kept here, never logged and never put in browser storage.
 * @param {{ caseId: number, onApplied: () => void }} options
 */
export function useCaseActions({ caseId, onApplied }) {
  const language = useLanguage(); // a failure is worded in the language of the moment it happens
  const [running, setRunning] = useState(null); // 'assign' | 'message' | 'resolve'
  const [runningVisibility, setRunningVisibility] = useState(null); // which message form is on the wire (the reply and the note are two forms)
  const [refusal, setRefusal] = useState(null); // { action, message, refreshHelps }
  const [problems, setProblems] = useState({});
  const [notice, setNotice] = useState(null); // { kind: 'success' | 'uncertain', action, visibility? }
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const run = useCallback(async (action, send, { visibility } = {}) => {
    if (busy.current) return 'ignored';
    const generation = useAuthStore.getState().generation;
    busy.current = true;
    setRunning(action);
    setRunningVisibility(visibility ?? null);
    setRefusal(null);
    setProblems({});
    setNotice(null);
    const mine = () => alive.current && useAuthStore.getState().generation === generation;
    try {
      await send(generation);
      if (!mine()) return 'ignored';
      setNotice({ kind: 'success', action, visibility });
      onApplied?.();
      return 'success';
    } catch (error) {
      if (!mine()) return 'ignored';
      const outcome = classifyStaffWriteFailure(error);
      if (outcome === 'uncertain') {
        setNotice({ kind: 'uncertain', action, visibility });
        return 'uncertain';
      }
      setRefusal(outcome === 'not-sent' ? { action, ...describeNotSent(language) } : { action, ...describeSupportRefusal(error, language) });
      return 'refused';
    } finally {
      busy.current = false;
      if (alive.current) {
        setRunning(null);
        setRunningVisibility(null);
      }
    }
  }, [onApplied, language]);

  const assign = useCallback(() => run('assign', (generation) => getStaffSupportWriteApi().assignCase({ caseId, generation })), [run, caseId]);

  const postMessage = useCallback(async ({ body, visibility }) => {
    if (busy.current) return 'ignored';
    const found = { scope: VISIBILITIES.includes(visibility) ? visibility : null }; // `scope`: the form the problems belong to (the reply and the note are two forms)
    if (!VISIBILITIES.includes(visibility)) found.visibility = translate(SUPPORT_MESSAGES, language, 'visibility');
    const checked = checkMessageText(body, language);
    if (!checked.ok) found.body = checked.problem;
    if (found.visibility || found.body) {
      setProblems(found);
      return 'invalid';
    }
    return run('message', (generation) => getStaffSupportWriteApi().postMessage({ caseId, body: checked.value, visibility, generation }), { visibility });
  }, [run, caseId, language]);

  const resolve = useCallback(async ({ note }) => {
    if (busy.current) return 'ignored';
    const checked = checkResolutionNote(note, language);
    if (!checked.ok) {
      setProblems({ note: checked.problem });
      return 'invalid';
    }
    return run('resolve', (generation) => getStaffSupportWriteApi().resolveCase({ caseId, note: checked.value, generation }));
  }, [run, caseId, language]);

  return { running, runningVisibility, refusal, problems, notice, assign, postMessage, resolve, clearNotice: () => setNotice(null), clearRefusal: () => { setRefusal(null); setProblems({}); } };
}
