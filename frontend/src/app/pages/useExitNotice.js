import { useEffect, useState } from 'react';
import { describeExitNotice } from '../../features/auth/exitFeedback.js';
import { useAuthStore } from '../../stores/useAuthStore.js';

/**
 * Notices already put in front of the user, by identity. Memory only (gone with the page, never stored): a notice is the
 * answer to ONE event (this sign-out), so a later visit to /login for another reason does not show it again. The store still
 * holds the notice (the guard's single-consumption of the session-ended dialog is untouched); this only remembers it was shown.
 */
const shown = new WeakSet();

/** The store's notice for the current anonymous context, if it belongs to this context and is one of the sign-out kinds. */
const selectExitNotice = (state) => (
  state.status === 'anonymous' && state.sessionNotice?.generation === state.generation && describeExitNotice(state.sessionNotice) !== null
    ? state.sessionNotice
    : null
);

/**
 * The notice /login shows, once per event. The notice that is new when this screen renders is kept for the life of the screen
 * (so it stays readable while the user types, fails a sign-in or is sent to the code screen and back within the visit) and is
 * marked as shown after it was painted. A notice that was shown on an earlier visit is not shown again, and neither is
 * a notice of an older context: it only shows while it is still the store's notice of the current anonymous context.
 * No timer, no store write. The notice is kept, not its words: they are read in the `language` it is shown in.
 */
export function useExitNotice(language) {
  const current = useAuthStore(selectExitNotice);
  const [kept, setKept] = useState(null);

  if (current !== null && current !== kept && !shown.has(current)) setKept(current);

  useEffect(() => {
    if (kept !== null) shown.add(kept);
  }, [kept]);

  return kept !== null && kept === current ? describeExitNotice(kept, language) : null;
}
