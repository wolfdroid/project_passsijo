import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/index.js';
import { askEducationQuestion } from '../../services/educationApi.js';
import { useAuthStore } from '../../stores/useAuthStore.js';

/** The questions of this chat and their answers, in memory only. One at a time: while one runs another is ignored, and signing out stops it. `ask` tells whether an answer came. */
export function useAskQuestion() {
  const language = useLanguage();
  const [turns, setTurns] = useState([]);
  const [busy, setBusy] = useState(false);
  const running = useRef(null);
  useEffect(() => () => running.current?.abort(), []);

  const ask = useCallback(async (question) => {
    if (running.current) return true;
    const controller = new AbortController();
    running.current = controller;
    const finish = (result) => {
      setTurns((all) => [...all.slice(0, -1), { question, ...result }]);
      setBusy(false);
    };
    setBusy(true);
    setTurns((all) => [...all, { question }]);
    const history = turns.filter((turn) => turn.answer?.answer).map((turn) => ({ question: turn.question, answer: turn.answer.answer }));
    try {
      finish({ answer: await askEducationQuestion({ question, language, history, generation: useAuthStore.getState().generation, signal: controller.signal }) });
      return true;
    } catch (error) {
      finish({ error });
      return false;
    } finally {
      running.current = null;
    }
  }, [language, turns]);

  return { turns, busy, ask };
}
