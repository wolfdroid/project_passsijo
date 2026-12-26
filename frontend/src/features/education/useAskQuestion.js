import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '../../i18n/index.js';
import { askEducationQuestion } from '../../services/educationApi.js';
import { useAuthStore } from '../../stores/useAuthStore.js';

/** One question at a time: while it runs another one is ignored, and leaving the page stops it. Questions and answers live in memory only. */
export function useAskQuestion() {
  const language = useLanguage();
  const [state, setState] = useState({ busy: false, question: null, answer: null, error: null });
  const running = useRef(null);
  useEffect(() => () => running.current?.abort(), []);

  const ask = useCallback(async (question) => {
    if (running.current) return;
    const controller = new AbortController();
    running.current = controller;
    setState({ busy: true, question, answer: null, error: null });
    try {
      const answer = await askEducationQuestion({ question, language, generation: useAuthStore.getState().generation, signal: controller.signal });
      setState({ busy: false, question, answer, error: null });
    } catch (error) {
      setState({ busy: false, question, answer: null, error });
    } finally {
      running.current = null;
    }
  }, [language]);

  return { ...state, ask };
}
