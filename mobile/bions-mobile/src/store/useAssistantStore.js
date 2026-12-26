import { create } from 'zustand';
import { getLanguage } from '../i18n/language';
import { askQuestion } from '../services/educationService';
import { useAuthStore } from './useAuthStore';

/**
 * Percakapan dengan Asisten belajar, hanya di memori: tetap ada saat pindah layar, hilang saat keluar.
 * Satu pertanyaan pada satu waktu.
 */
let controller = null;

export const useAssistantStore = create((set, get) => ({
  /** @type {Array<{ question: string, answer?: import('../services/educationService').EducationAnswer, error?: any }>} */
  turns: [],
  isAsking: false,

  /** @returns {Promise<boolean>} true bila jawabannya datang. */
  ask: async (question) => {
    if (controller) return false;
    const current = new AbortController();
    controller = current;
    const earlier = get().turns;
    const finish = (result) => {
      if (current !== controller) return;
      controller = null;
      set({ turns: [...earlier, { question, ...result }], isAsking: false });
    };
    set({ turns: [...earlier, { question }], isAsking: true });
    const history = earlier
      .filter((turn) => turn.answer?.answer)
      .map((turn) => ({ question: turn.question, answer: turn.answer.answer }));
    try {
      finish({ answer: await askQuestion({ question, language: getLanguage(), history }, current.signal) });
      return true;
    } catch (error) {
      finish({ error });
      return false;
    }
  },

  reset: () => {
    controller?.abort();
    controller = null;
    set({ turns: [], isAsking: false });
  },
}));

useAuthStore.subscribe((state, previous) => {
  if (previous.status === 'signedIn' && state.status !== 'signedIn') useAssistantStore.getState().reset();
});
