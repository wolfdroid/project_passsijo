import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { HeldSymbolsContext } from '../../features/community/affiliation.js';
import { describeSent } from '../../features/community/communityModel.js';
import { COMMUNITY_MESSAGES } from '../../features/community/messages.js';
import { PostEditPopup } from '../../features/community/PostEditPopup.jsx';
import { PostPopup } from '../../features/community/PostPopup.jsx';
import { usePostDetail } from '../../features/community/usePostDetail.js';
import { useHeldSymbols } from '../../features/community/useHeldSymbols.js';
import { PostOpenerContext } from '../../features/profile/profileLinks.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { useAuthStore } from '../../stores/useAuthStore.js';
import { parseRouteId } from '../../utils/identifiers.js';

/** What is open over a list is part of the address: a post with its replies (`?balasan=203`), one of my posts being changed (`?ubah=203`). Back closes it, a refresh opens it again. Each id is checked like a route id. */
export const POPUP_PARAM = 'balasan';
export const EDIT_PARAM = 'ubah';

function Popup({ postId, onClose }) {
  const [page, setPage] = useState(1);
  const data = usePostDetail({ postId, page, editing: false });
  return <PostPopup {...data} onPageChange={setPage} onClose={onClose} />;
}

function EditPopup({ postId, onClose, onSaved }) {
  const { post, topics, actions } = usePostDetail({ postId, page: 1, editing: true, withReplies: false });
  return <PostEditPopup post={post} topics={topics} actions={actions} onClose={onClose} onSaved={onSaved} />;
}

/** Said after a change was saved in a popup that has closed: the list behind is read again, this says it was done. It stays until it is closed or another popup opens. */
function Saved({ post, onClose }) {
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  return (
    <div role="status" className="mo-enter fixed inset-x-4 bottom-4 z-40 mx-auto flex max-w-md items-center gap-3 rounded-lg bg-ink py-1 pl-4 pr-1 text-label text-panel shadow-overlay">
      <p className="min-w-0 flex-1 py-2">{describeSent(post, 'edit', language)}</p>
      <button type="button" onClick={onClose} className="mo-control mo-tint focus-ring inline-flex min-h-11 shrink-0 items-center rounded-pill px-4 font-bold text-panel hover:bg-ink-2"><span className="mo-face">{t('close')}</span></button>
    </div>
  );
}

/**
 * Wraps a page that lists posts (the feed, a profile) so that nothing there needs a page of its own: "Balas" and the count of replies open a post with its replies over the page
 * (features/community/PostPopup.jsx), and Edit opens the form of my post over it (PostEditPopup.jsx), also over the replies when it was asked for there. The rest of the query stays as it is.
 * Keyed by the post and by who is signed in, so another post starts clean and nothing typed by one customer is there for the next. The list is read again when a popup closes (`onClosed`),
 * so what was done there shows in the list too.
 *
 * @param {{ onClosed?: () => void, children: React.ReactNode }} props
 */
export function PostPopupHost({ onClosed, children }) {
  const [params, setParams] = useSearchParams();
  const [saved, setSaved] = useState(null); // the post a closed edit saved
  const [version, setVersion] = useState(0); // a saved edit reads the post under it again
  const generation = useAuthStore((state) => state.generation);
  const held = useHeldSymbols(); // the affiliation of a new post or reply starts from it (features/community/affiliation.js)
  const postId = parseRouteId(params.get(POPUP_PARAM));
  const editId = parseRouteId(params.get(EDIT_PARAM));
  const change = (name, value, options) => setParams((before) => {
    const next = new URLSearchParams(before);
    if (value === null) next.delete(name);
    else next.set(name, String(value));
    return next;
  }, options);
  const opener = {
    open: (post) => {
      setSaved(null);
      change(POPUP_PARAM, post.postId);
    },
    edit: (post) => {
      setSaved(null);
      change(EDIT_PARAM, post.postId);
    },
  };
  const close = (name) => () => {
    change(name, null, { replace: true });
    onClosed?.();
  };
  const closeEdit = close(EDIT_PARAM);
  return (
    <HeldSymbolsContext.Provider value={held}>
    <PostOpenerContext.Provider value={opener}>
      {children}
      {postId === null ? null : <Popup key={`${generation}:${postId}:${version}`} postId={postId} onClose={close(POPUP_PARAM)} />}
      {editId === null ? null : (
        <EditPopup
          key={`${generation}:${editId}`}
          postId={editId}
          onClose={closeEdit}
          onSaved={(post) => {
            closeEdit();
            setVersion((value) => value + 1);
            setSaved(post);
          }}
        />
      )}
      {saved ? <Saved post={saved} onClose={() => setSaved(null)} /> : null}
    </PostOpenerContext.Provider>
    </HeldSymbolsContext.Provider>
  );
}
