import { useEffect, useRef, useState } from 'react';
import { Button, EmptyState, ErrorState, Icon, IconButton, LoadingState, ModalFrame } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { PostCard } from '../profile/PostCard.jsx';
import { ProfileAvatar } from '../profile/ProfileAvatar.jsx';
import { ReportDialog } from '../profile/ProfileDialogs.jsx';
import { canEdit, describeReadError, formatCount } from '../profile/profileModel.js';
import { describeSent } from './communityModel.js';
import { COMMUNITY_MESSAGES } from './messages.js';
import { ReplyForm } from './ReplyForm.jsx';
import { ProfileNeeded } from './writingParts.jsx';

export const POPUP_TITLE_ID = 'popup-postingan-title';
const REPLIES_ID = 'popup-balasan-title';
const PAD = 'px-4 sm:px-6';

/** The replies, oldest first, as comments; one of mine can be changed in its place. */
function Replies({ replies, actions, isOpen, onPageChange, onReport, done, setDone, about }) {
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  const [editing, setEditing] = useState(null); // the id of one of my replies
  const { data } = replies;
  const change = async (body, from) => {
    const result = await actions.edit(body, from);
    if (result.ok) {
      setEditing(null);
      setDone({ what: 'edit', post: result.answer });
      document.getElementById(REPLIES_ID)?.focus(); // the form is about to go
    }
    return result;
  };
  const go = (page) => {
    onPageChange(page);
    document.getElementById(REPLIES_ID)?.focus();
  };
  return (
    <section aria-labelledby={REPLIES_ID} className={`border-t border-line py-4 ${PAD}`}>
      <h3 id={REPLIES_ID} tabIndex={-1} className="text-label font-bold text-ink outline-none">
        {data === null || data.total === 0 ? t('replies.none') : t('replies.count', { count: formatCount(data.total, language) })}
      </h3>
      {replies.status === 'loading' ? <LoadingState embedded label={t('replies.loading')} shape="text" rows={3} className="mt-3" /> : null}
      {replies.status === 'error' ? <ErrorState embedded className="mt-3" title={t('replies.error')} message={describeReadError(replies.error, language)} requestId={replies.error?.requestId ?? null} onRetry={replies.retry} retrying={replies.retrying} /> : null}
      {replies.status === 'empty' ? <p className="mt-2 text-label text-ink-2">{t(isOpen ? 'replies.empty' : 'replies.closed')}</p> : null}
      {done ? <p role="status" className="mt-3 rounded-md bg-gain-soft px-4 py-3 text-label text-gain">{describeSent(done.post, done.what, language)}</p> : null}
      {replies.status === 'ready' ? (
        <div className="mt-3 flex flex-col gap-4">
          {data.posts.map((reply) =>
            editing === reply.postId && canEdit(reply) ? (
              <div key={reply.postId} className="rounded-md bg-bg p-4">
                <ReplyForm reply={reply} saving={actions.pending[`edit:${reply.postId}`] === true} onSend={change} onCancel={() => { setEditing(null); document.getElementById(REPLIES_ID)?.focus(); }} about={about} />
              </div>
            ) : (
              <PostCard
                key={reply.postId}
                variant="reply"
                post={reply}
                pending={actions.pending[`post:${reply.postId}`] === true}
                message={actions.messages[`post:${reply.postId}`]}
                onReact={actions.canReact ? actions.react : null}
                onReport={onReport}
                onEdit={() => { setDone(null); setEditing(reply.postId); }}
              />
            ),
          )}
        </div>
      ) : null}
      {replies.status === 'ready' && data.pageCount > 1 ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3" role="group" aria-label={t('replies.pages')}>
          <Button variant="secondary" disabled={data.page <= 1} onClick={() => go(data.page - 1)}>{t('replies.previous')}</Button>
          <span className="text-caption text-ink-2">{t('replies.page', { page: data.page, pages: data.pageCount })}</span>
          <Button variant="secondary" disabled={data.page >= data.pageCount} onClick={() => go(data.page + 1)}>{t('replies.next')}</Button>
        </div>
      ) : null}
    </section>
  );
}

/** The foot of the popup: "Balas sebagai …" ("Reply as …"), which unfolds into the form. Folded away, the form keeps what was typed. */
function Composer({ me, actions, onSent, about }) {
  const t = useT(COMMUNITY_MESSAGES);
  const [open, setOpen] = useState(false);
  const box = useRef(null);
  useEffect(() => {
    if (open) box.current?.querySelector('textarea[name="body"]')?.focus();
  }, [open]);
  if (me.status === 'loading') return <LoadingState embedded label={t('loadingMe')} shape="text" rows={1} />;
  if (me.status === 'none') return <ProfileNeeded what="reply" />;
  const send = async (body) => {
    const result = await actions.reply(body);
    if (result.ok) {
      setOpen(false);
      onSent(result);
    }
    return result;
  };
  const name = me.data?.displayName;
  return (
    <div className="flex min-w-0 items-start gap-3">
      {name ? <ProfileAvatar name={name} size="post" /> : null}
      <div className="min-w-0 flex-1">
        {open ? null : (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="mo-control mo-tint focus-ring flex min-h-11 w-full items-center rounded-pill bg-bg px-4 text-left text-body text-ink-2 hover:bg-line"
          >
            <span className="mo-face min-w-0 flex-1">
              <span className="min-w-0 flex-1 truncate">{name ? t('replyAs', { name }) : t('reply.write')}</span>
              <span className="mo-icon text-primary"><Icon name="chat-bubble" size={20} /></span>
            </span>
          </button>
        )}
        <div ref={box} hidden={!open} className="mo-enter max-h-[55dvh] overflow-y-auto">
          <ReplyForm reply={null} saving={actions.pending.reply === true} onSend={send} onCancel={() => setOpen(false)} about={about} />
        </div>
      </div>
    </div>
  );
}

/**
 * A post opened over the list it stands in, as social apps do: the page behind is blurred, the post with its picture and counts comes first, its replies follow as comments,
 * and "Balas sebagai …" waits at the foot. It draws the state of the reads it is given and fetches nothing (src/app/pages/PostPopupHost.jsx reads them).
 * Escape and the close button close it; its own page (/app/community/posts/:id) stays the address to share and the place to change the post.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'gone' | 'ready', data: object | null, error: any, retry: () => void, retrying: boolean }} props.post
 * @param {object} props.replies see PostSection
 * @param {object} props.me my profile, see useMyProfile
 * @param {object} props.actions see usePostDetail
 * @param {(page: number) => void} props.onPageChange of the replies
 * @param {() => void} props.onClose
 */
export function PostPopup({ post: section, replies, me, actions, onPageChange, onClose }) {
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  const [reported, setReported] = useState(null);
  const [done, setDone] = useState(null); // { what, post }
  const body = useRef(null);
  const post = section.data;
  const withMe = { ...actions, canReact: me.status !== 'none' };
  const report = (target) => {
    actions.clearMessages(); // an old failure does not belong to the dialog that opens now
    setReported(target);
  };
  const sent = (result) => {
    setDone({ what: 'reply', post: result.answer });
    if (result.page !== replies.data?.page) onPageChange(result.page); // a new reply stands at the end
    requestAnimationFrame(() => { if (body.current) body.current.scrollTop = body.current.scrollHeight; });
  };
  let title = t('popup.titleLoading');
  if (section.status === 'ready') title = t('popup.title', { name: post.authorName });
  else if (section.status === 'gone') title = t('popup.gone');
  return (
    <ModalFrame shape="sheet" labelledBy={POPUP_TITLE_ID} onClose={onClose}>
      <header className={`flex shrink-0 items-center gap-2 border-b border-line py-2 ${PAD}`}>
        <span aria-hidden="true" className="size-11 shrink-0" />
        <h2 id={POPUP_TITLE_ID} tabIndex={-1} className="min-w-0 flex-1 truncate text-center text-sub font-bold text-ink outline-none">{title}</h2>
        <IconButton icon="close" size={22} variant="soft" label={t('close')} onClick={onClose} />
      </header>

      <div ref={body} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {section.status === 'loading' ? <div className={`py-6 ${PAD}`}><LoadingState embedded label={t('loadingPost')} shape="text" rows={5} /></div> : null}
        {section.status === 'error' ? <div className={`py-6 ${PAD}`}><ErrorState embedded title={t('postError')} message={describeReadError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying} /></div> : null}
        {section.status === 'gone' ? <div className={`py-6 ${PAD}`}><EmptyState embedded title={t('goneTitle')} description={t('goneText')} /></div> : null}
        {section.status === 'ready' ? (
          <>
            <PostCard
              variant="popup"
              post={post}
              pending={actions.pending[`post:${post.postId}`] === true}
              message={actions.messages[`post:${post.postId}`]}
              onReact={withMe.canReact ? actions.react : null}
              onReport={report}
            />
            <Replies replies={replies} actions={withMe} isOpen={post.status === 'PUBLISHED'} onPageChange={onPageChange} onReport={report} done={done} setDone={setDone} about={post.symbols} />
          </>
        ) : null}
      </div>

      {section.status === 'ready' && post.status === 'PUBLISHED' ? (
        <footer className={`shrink-0 border-t border-line py-3 ${PAD}`}>
          <Composer me={me} actions={actions} onSent={sent} about={post.symbols} />
        </footer>
      ) : null}
      {reported ? <ReportDialog post={reported} pending={actions.pending.report === true} message={actions.messages.report} onReport={actions.report} onClose={() => setReported(null)} returnFocusId={POPUP_TITLE_ID} /> : null}
    </ModalFrame>
  );
}
