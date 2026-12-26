import { useState } from 'react';
import { EmptyState, ErrorState, LoadingState, Reveal, StaleNotice } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { POST_PAD, PostCard } from '../profile/PostCard.jsx';
import { PostSection } from '../profile/PostSection.jsx';
import { ReportDialog } from '../profile/ProfileDialogs.jsx';
import { ProfileLink, TEXT_LINK } from '../profile/ProfileLink.jsx';
import { COMMUNITY_PATH, postPath } from '../profile/profileLinks.js';
import { canEdit, describeReadError, formatCount } from '../profile/profileModel.js';
import { describeSent } from './communityModel.js';
import { COMMUNITY_MESSAGES } from './messages.js';
import { PostForm } from './PostForm.jsx';
import { AuthorCard, StocksCard } from './PostSideCards.jsx';
import { ReplyForm } from './ReplyForm.jsx';
import { CARD, ProfileNeeded } from './writingParts.jsx';

const TITLE_ID = 'detail-postingan-title';
function Back() {
  return <ProfileLink to={COMMUNITY_PATH}>{useT(COMMUNITY_MESSAGES)('detail.back')}</ProfileLink>;
}

const TONES = { PUBLISHED: 'bg-gain-soft text-gain' };
function Notice({ post, what }) {
  return <p role="status" className={`rounded-md px-4 py-3 text-label ${TONES[post.status] ?? 'bg-warning-soft text-warning'}`}>{describeSent(post, what, useLanguage())}</p>;
}

/** The page while there is no post to show: loading, failed, or taken away. A post that is gone and one that never was get the same neutral words, and nothing of it stays on the screen. */
function WithoutPost({ post }) {
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  const gone = post.status === 'gone';
  return (
    <div className="flex flex-col gap-6">
      <h1 id={TITLE_ID} tabIndex={-1} className="text-page font-bold text-ink outline-none">{t(gone ? 'popup.gone' : 'detail.title')}</h1>
      {post.status === 'loading' ? <LoadingState label={t('loadingPost')} shape="text" rows={5} /> : null}
      {post.status === 'error' ? <ErrorState title={t('postError')} message={describeReadError(post.error, language)} requestId={post.error?.requestId ?? null} onRetry={post.retry} retrying={post.retrying} /> : null}
      {gone ? <EmptyState title={t('goneTitle')} description={t('detail.goneText')} action={<Back />} /> : null}
    </div>
  );
}

/** The replies, oldest first, with the form for a new one below them, and the form of one that is being changed in its place. */
function Replies({ post, me, replies, actions, onPageChange, onReport }) {
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  const [editing, setEditing] = useState(null); // the id of one of my replies
  const [done, setDone] = useState(null); // { what, post }
  const isOpen = post.status === 'PUBLISHED';

  const send = async (body) => {
    setDone(null);
    const result = await actions.reply(body);
    if (result.ok) {
      setDone({ what: 'reply', post: result.answer });
      if (result.page !== replies.data?.page) onPageChange(result.page); // a new reply stands at the end
    }
    return result;
  };
  const change = async (body, from) => {
    const result = await actions.edit(body, from);
    if (result.ok) {
      setEditing(null);
      setDone({ what: 'edit', post: result.answer });
      document.getElementById('balasan-title')?.focus(); // the form is about to go
    }
    return result;
  };

  return (
    <PostSection
      id="balasan-title"
      title={replies.data === null || replies.data.total === 0 ? t('replies.none') : t('replies.count', { count: formatCount(replies.data.total, language) })}
      noun="balasan"
      section={replies}
      empty={{ title: t('replies.emptyTitle'), description: isOpen ? undefined : t('replies.closed') }}
      onPageChange={onPageChange}
      toolbar={done?.what === 'edit' ? <div className="mt-4"><Notice {...done} /></div> : null}
      renderPost={(reply) =>
        editing === reply.postId && canEdit(reply) ? (
          <div key={reply.postId} className="border-b border-line py-6 last:border-b-0">
            <ReplyForm reply={reply} saving={actions.pending[`edit:${reply.postId}`] === true} onSend={change} onCancel={() => { setEditing(null); document.getElementById('balasan-title')?.focus(); }} about={post.symbols} />
          </div>
        ) : (
          <PostCard
            key={reply.postId}
            variant="reply"
            post={reply}
            pending={actions.pending[`post:${reply.postId}`] === true}
            message={actions.messages[`post:${reply.postId}`]}
            onReact={me.status === 'none' ? null : actions.react}
            onReport={onReport}
            onEdit={() => { setDone(null); setEditing(reply.postId); }}
          />
        )
      }
    >
      {done?.what === 'reply' ? <div className="mt-6"><Notice {...done} /></div> : null}
      {isOpen ? (
        <div className="mt-6 border-t border-line pt-6">
          {me.status === 'loading' ? <LoadingState embedded label={t('loadingMe')} shape="text" rows={3} /> : null}
          {me.status === 'none' ? <ProfileNeeded what="reply" /> : null}
          {me.status === 'ready' || me.status === 'error' ? <ReplyForm reply={null} saving={actions.pending.reply === true} onSend={send} about={post.symbols} /> : null}
        </div>
      ) : null}
    </PostSection>
  );
}

/**
 * One post with its replies (FigCraft "Detail postingan"), or one reply on its own with the way to the post it answers. It draws the state of the reads it is given and fetches nothing.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'gone' | 'ready', data: object | null, error: any, stale: boolean, retry: () => void, retrying: boolean }} props.post
 * @param {object} props.replies see PostSection
 * @param {object} props.me my profile, see useMyProfile
 * @param {object} props.topics see useTopics
 * @param {{ symbol: string, name: string | null, instrumentId: number | null }[]} props.stocks
 * @param {object} props.actions see usePostDetail
 * @param {boolean} props.editing the form is asked for; it opens only for my own post that can still be changed
 * @param {(open: boolean) => void} props.onEditingChange
 * @param {(page: number) => void} props.onPageChange of the replies
 * @param {import('react').ReactNode} [props.history] the history of an edited post (Batch 20c), made by the route; nothing when there is none
 */
export function PostDetailPage({ post: section, replies, me, topics, stocks, actions, editing, onEditingChange, onPageChange, history = null }) {
  const t = useT(COMMUNITY_MESSAGES);
  const [reported, setReported] = useState(null);
  const [saved, setSaved] = useState(null);
  if (section.status !== 'ready') return <Reveal status={section.status}><WithoutPost post={section} /></Reveal>; // the same region as the post below, so a slow post comes in once

  const post = section.data;
  const isReply = post.parentPostId !== null;
  const formOpen = editing && canEdit(post);
  const closeForm = () => {
    onEditingChange(false);
    document.getElementById(TITLE_ID)?.focus();
  };
  const save = async (body, from) => {
    const result = await actions.edit(body, from);
    if (result.ok) {
      setSaved(result.answer);
      closeForm();
    }
    return result;
  };
  const report = (target) => {
    actions.clearMessages(); // an old failure does not belong to the dialog that opens now
    setReported(target);
  };
  const form = { saving: actions.pending[`edit:${post.postId}`] === true, onSend: save, onCancel: closeForm };
  const postForm = { ...form, onUpload: actions.upload };

  return (
    <Reveal status={section.status} className="flex flex-col gap-6">
      <h1 id={TITLE_ID} tabIndex={-1} className="break-words text-page font-bold text-ink outline-none">
        <ProfileLink to={COMMUNITY_PATH} className="mo-link focus-ring inline-flex min-h-11 items-center rounded-sm"><span className="mo-link-text">{t('title')}</span></ProfileLink> / {t(isReply ? 'popup.titleReply' : 'popup.title', { name: post.authorName })}
      </h1>
      {section.stale ? <StaleNotice onRefresh={section.retry} refreshing={section.retrying} /> : null}
      <div className="grid items-start gap-6 lg:grid-cols-golden">
        <div className="flex min-w-0 flex-col gap-6">
          {saved && !formOpen ? <Notice what="edit" post={saved} /> : null}
          <section aria-label={t(isReply ? 'detail.thisReply' : 'detail.thisPost')} className={formOpen ? CARD : 'min-w-0 overflow-hidden rounded-card bg-panel pb-1 shadow-card'}>
            {isReply ? <p className={formOpen ? 'mb-4 text-label text-ink-2' : `${POST_PAD} pt-4 text-label text-ink-2`}>{t('detail.replyNote')} <ProfileLink to={postPath(post.parentPostId)} className={TEXT_LINK}>{t('detail.seeParent')}</ProfileLink></p> : null}
            {formOpen ? (
              isReply ? <ReplyForm reply={post} {...form} /> : <PostForm post={post} topics={topics} {...postForm} />
            ) : (
              <PostCard
                variant="detail"
                post={post}
                pending={actions.pending[`post:${post.postId}`] === true}
                message={actions.messages[`post:${post.postId}`]}
                onReact={me.status === 'none' ? null : actions.react}
                onReport={report}
                onEdit={() => { setSaved(null); onEditingChange(true); }}
              />
            )}
          </section>
          {isReply ? null : <Replies post={post} me={me} replies={replies} actions={actions} onPageChange={onPageChange} onReport={report} />}
        </div>
        <div className="flex min-w-0 flex-col gap-6">
          <AuthorCard post={post} />
          {stocks.length > 0 ? <StocksCard stocks={stocks} /> : null}
          {post.edited ? history : null}
        </div>
      </div>
      {reported ? <ReportDialog post={reported} pending={actions.pending.report === true} message={actions.messages.report} onReport={actions.report} onClose={() => setReported(null)} returnFocusId={TITLE_ID} /> : null}
    </Reveal>
  );
}
