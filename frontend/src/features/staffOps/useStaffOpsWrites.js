import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/index.js';
import { getStaffOpsWriteApi } from '../../services/staffServices.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { buildServiceChange, checkReason, jakartaLocalToOffset } from '../../utils/staffOpsContract.js';
import { classifyStaffWriteFailure } from '../../utils/staffWriteOutcome.js';
import { describeNotSent } from '../staff/staffModel.js';
import { describeRefusal } from './staffOpsModel.js';

/**
 * The state of ONE Staff Ops write, shared by the two hooks below. A write starts only when the person asks for it (`submit`), is sent ONCE (a second call while one is running is ignored: `busy` is a ref, so a double click or a
 * second Enter can not start two), is never retried, and is never undone. The dialog can not be closed while it is on the wire, so its answer can not be lost behind a closed dialog. Nothing is changed on the screen before the
 * server answers (no optimistic update). A result that arrives after the screen is gone (another session, another page) is dropped. The outcome is one of: success (the server confirmed), refused (the contract's own refusal: nothing was
 * done), uncertain (it can not be said) and "not sent" (the call did not leave).
 */
function useGuardedWrite() {
  const language = useLanguage(); // a failure is worded in the language of the moment it happens
  const [submitting, setSubmitting] = useState(false);
  const [refusal, setRefusal] = useState(null); // { message, fields, refreshHelps }
  const [notice, setNotice] = useState(null); // { kind: 'success' | 'uncertain', ... }
  const busy = useRef(false);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  /** @param {(generation: number) => Promise<any>} send  @param {{ kind: 'service' | 'replay', onSuccess: (result) => object, onUncertain: () => object, onSettled?: () => void }} handlers */
  const run = useCallback(async (send, { kind, onSuccess, onUncertain, onDone }) => {
    if (busy.current) return;
    const generation = useAuthStore.getState().generation;
    busy.current = true;
    setSubmitting(true);
    setRefusal(null);
    const mine = () => alive.current && useAuthStore.getState().generation === generation;
    try {
      const result = await send(generation);
      if (!mine()) return;
      setNotice(onSuccess(result));
      onDone?.('success');
    } catch (error) {
      if (!mine()) return;
      const outcome = classifyStaffWriteFailure(error);
      if (outcome === 'uncertain') {
        setNotice(onUncertain());
        onDone?.('uncertain');
      } else if (outcome === 'not-sent') {
        setRefusal({ ...describeNotSent(language), fields: {} });
      } else setRefusal(describeRefusal(error, { kind }, language));
    } finally {
      busy.current = false;
      if (alive.current) setSubmitting(false);
    }
  }, [language]);

  return { language, submitting, refusal, setRefusal, notice, setNotice, run };
}

/**
 * Switching a service on or off: `open` (an explicit choice of ONE service and ONE action: the target is a snapshot, so another card can never be changed by mistake), `submit` (the reason and the end time of the form), `close`.
 * After a CONFIRMED success `onApplied` runs (the screen reads the six switches again); an uncertain outcome sends nothing more and offers the read, and a new attempt needs `open` again.
 * @param {{ onApplied: () => void }} options
 */
export function useServiceControlChange({ onApplied }) {
  const [target, setTarget] = useState(null); // { serviceCode, action }
  const [problems, setProblems] = useState({});
  const guarded = useGuardedWrite();
  const { language, submitting, refusal, setRefusal, notice, setNotice, run } = guarded;

  const open = useCallback((serviceCode, action) => {
    if (submitting) return;
    setNotice(null);
    setRefusal(null);
    setProblems({});
    setTarget({ serviceCode, action });
  }, [submitting, setNotice, setRefusal]);
  const close = useCallback(() => {
    if (submitting) return;
    setTarget(null);
    setProblems({});
    setRefusal(null);
  }, [submitting, setRefusal]);

  const submit = useCallback(({ reason, expiresLocal }) => {
    if (target === null) return;
    const local = typeof expiresLocal === 'string' ? expiresLocal.trim() : '';
    const built = buildServiceChange({ action: target.action, reason, expiresAt: local === '' ? null : (jakartaLocalToOffset(local) ?? 'invalid') }, Date.now(), language);
    if (!built.ok) {
      setProblems(built.problems);
      return;
    }
    setProblems({});
    const { serviceCode, action } = target;
    run((generation) => getStaffOpsWriteApi().changeServiceControl({ serviceCode, ...built.body, generation }), {
      kind: 'service',
      onSuccess: (state) => ({ kind: 'success', serviceCode, action, enabled: state.enabled }),
      onUncertain: () => ({ kind: 'uncertain', serviceCode, action }),
      onDone: (outcome) => {
        setTarget(null);
        if (outcome === 'success') onApplied?.(); // only a CONFIRMED write reads again by itself; after an uncertain one the person asks
      },
    });
  }, [target, run, onApplied, language]);

  return { target, open, close, submit, submitting, problems: { ...(refusal?.fields ?? {}), ...problems }, refusal, notice, dismissNotice: () => setNotice(null) };
}

/**
 * Replaying one dead outbox event: `open` takes the EXACT event the person chose (a snapshot of what was on screen), `submit` takes the reason. One POST per confirmation, never repeated by the app.
 * @param {{ onApplied: () => void }} options
 */
export function useOutboxReplay({ onApplied }) {
  const [target, setTarget] = useState(null); // the event as it was shown
  const [problems, setProblems] = useState({});
  const { language, submitting, refusal, setRefusal, notice, setNotice, run } = useGuardedWrite();

  const open = useCallback((event) => {
    if (submitting) return;
    setNotice(null);
    setRefusal(null);
    setProblems({});
    setTarget(event);
  }, [submitting, setNotice, setRefusal]);
  const close = useCallback(() => {
    if (submitting) return;
    setTarget(null);
    setProblems({});
    setRefusal(null);
  }, [submitting, setRefusal]);

  const submit = useCallback(({ reason }) => {
    if (target === null) return;
    const checked = checkReason(reason, language);
    if (!checked.ok) {
      setProblems({ reason: checked.problem });
      return;
    }
    setProblems({});
    const { outboxEventId } = target;
    run((generation) => getStaffOpsWriteApi().replayOutboxEvent({ outboxEventId, reason: checked.value, generation }), {
      kind: 'replay',
      onSuccess: () => ({ kind: 'success', outboxEventId }),
      onUncertain: () => ({ kind: 'uncertain', outboxEventId }),
      onDone: (outcome) => {
        setTarget(null);
        if (outcome === 'success') onApplied?.(); // only a CONFIRMED write reads again by itself; after an uncertain one the person asks
      },
    });
  }, [target, run, onApplied, language]);

  const refusedRefresh = refusal?.refreshHelps === true;
  return { target, open, close, submit, submitting, problems: { ...(refusal?.fields ?? {}), ...problems }, refusal, refusedRefresh, notice, dismissNotice: () => setNotice(null) };
}
