import { EmptyState, ErrorState, IconButton, LoadingState, ModalFrame } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { canEdit, describeReadError } from '../profile/profileModel.js';
import { COMMUNITY_MESSAGES } from './messages.js';
import { PostForm } from './PostForm.jsx';

export const EDIT_TITLE_ID = 'popup-edit-title';
const PAD = 'px-4 sm:px-6';

/**
 * One of my posts, changed in a popup over the list it stands in (as the replies are, PostPopup.jsx): the page behind is blurred and stays where it was.
 * It reads the post afresh (the version the edit starts from) and draws the state of that read; it fetches nothing itself (src/app/pages/PostPopupHost.jsx reads it).
 * Saving closes it (`onSaved`, with the saved post); Batal, Escape and the close button close it without a change. A post that can no longer be changed says so.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'gone' | 'ready', data: object | null, error: any, retry: () => void, retrying: boolean }} props.post
 * @param {object} props.topics see useTopics
 * @param {object} props.actions see usePostDetail
 * @param {() => void} props.onClose
 * @param {(saved: object) => void} props.onSaved
 */
export function PostEditPopup({ post: section, topics, actions, onClose, onSaved }) {
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  const post = section.data;
  const save = async (body, from) => {
    const result = await actions.edit(body, from);
    if (result.ok) onSaved(result.answer);
    return result;
  };
  return (
    <ModalFrame shape="sheet" labelledBy={EDIT_TITLE_ID} onClose={onClose}>
      <header className={`flex shrink-0 items-center gap-2 border-b border-line py-2 ${PAD}`}>
        <span aria-hidden="true" className="size-11 shrink-0" />
        <h2 id={EDIT_TITLE_ID} tabIndex={-1} className="min-w-0 flex-1 truncate text-center text-sub font-bold text-ink outline-none">{t('editPost')}</h2>
        <IconButton icon="close" size={22} variant="soft" label={t('close')} onClick={onClose} />
      </header>
      <div className={`min-h-0 flex-1 overflow-y-auto overscroll-contain py-5 ${PAD}`}>
        {section.status === 'loading' ? <LoadingState embedded label={t('loadingPost')} shape="text" rows={5} /> : null}
        {section.status === 'error' ? <ErrorState embedded title={t('postError')} message={describeReadError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying} /> : null}
        {section.status === 'gone' ? <EmptyState embedded title={t('goneTitle')} description={t('goneText')} /> : null}
        {section.status === 'ready' && !canEdit(post) ? <EmptyState embedded title={t('edit.cannot')} description={t('edit.cannotText')} /> : null}
        {section.status === 'ready' && canEdit(post) ? (
          <PostForm post={post} topics={topics} labelledBy={EDIT_TITLE_ID} saving={actions.pending[`edit:${post.postId}`] === true} onSend={save} onCancel={onClose} onUpload={actions.upload} />
        ) : null}
      </div>
    </ModalFrame>
  );
}
