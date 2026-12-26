/**
 * How many questions one user may ask: `perDay` in one calendar day in Jakarta, and `atOnce` at the same time.
 * Each question costs at most two Gemini calls of a bounded size, so this is also the daily token budget of a user.
 */
import { tooManyRequests } from '../../shared/errors.js';
import { jakartaDayRange } from '../../shared/time.js';

// shortcut: the counts live in this process and start again when it restarts; use a shared store before running more than one API instance (guide 12).
export function createQuestionLimiter({ perDay, atOnce, clock }) {
  const asked = new Map();
  const running = new Map();
  let dayEnd = 0;

  return async function limited(userId, work) {
    const now = clock.now();
    if (now >= dayEnd) {
      asked.clear();
      dayEnd = jakartaDayRange(now).end;
    }
    const today = asked.get(userId) ?? 0;
    const open = running.get(userId) ?? 0;
    if (today >= perDay) throw tooManyRequests('TOO_MANY_QUESTIONS', `You can ask at most ${perDay} questions per day.`, Math.ceil((dayEnd - now) / 1000));
    if (open >= atOnce) throw tooManyRequests('TOO_MANY_REQUESTS', 'Wait for the answer to your last question first.', 5);
    asked.set(userId, today + 1);
    running.set(userId, open + 1);
    try {
      return await work();
    } finally {
      const left = running.get(userId) - 1;
      if (left > 0) running.set(userId, left);
      else running.delete(userId);
    }
  };
}
