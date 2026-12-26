import { useContext, useEffect, useId, useRef, useState } from 'react';
import { Button, LoadingState } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { cx } from '../../utils/cx.js';
import { PostCard } from '../profile/PostCard.jsx';
import { PostSection } from '../profile/PostSection.jsx';
import { ProfileAvatar } from '../profile/ProfileAvatar.jsx';
import { ReportDialog } from '../profile/ProfileDialogs.jsx';
import { ProfileLink, TEXT_LINK } from '../profile/ProfileLink.jsx';
import { PostOpenerContext, postPath } from '../profile/profileLinks.js';
import { CommunityRules } from './CommunityRules.jsx';
import { describeEmptyFeed, describeSent } from './communityModel.js';
import { COMMUNITY_MESSAGES } from './messages.js';
import { PostForm } from './PostForm.jsx';
import { CARD, ProfileNeeded } from './writingParts.jsx';

const TITLE_ID = 'komunitas-title';
const BASE = import.meta.env.BASE_URL;
const SCOPES = ['all', 'following'];

/** What the feed shows: everybody or the people I follow, and one topic or all of them. The choice goes to the address (the caller does that). */
function FeedFilters({ scope, topic, topics, onFilter }) {
  const t = useT(COMMUNITY_MESSAGES);
  const id = useId();
  const isListed = topic === null || topics.list.some(({ slug }) => slug === topic);
  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-3">
      <div role="group" aria-label={t('scope.group')} className="inline-flex max-w-full rounded-pill bg-disabled">
        {SCOPES.map((value) => (
          <button
            key={value}
            type="button"
            aria-pressed={scope === value}
            onClick={() => onFilter({ scope: value, topic })}
            className={cx('mo-tint focus-ring min-h-11 rounded-pill px-4 text-label text-ink', scope === value && 'bg-panel font-bold shadow-card')}
          >
            {t(`scope.${value}`)}
          </button>
        ))}
      </div>
      <div className="flex min-w-0 max-w-full items-center gap-2">
        <label htmlFor={id} className="text-label text-ink-2">{t('topic')}</label>
        <select id={id} value={topic ?? ''} onChange={(event) => onFilter({ scope, topic: event.target.value || null })} className="mo-tint focus-ring min-h-11 min-w-0 max-w-full flex-1 rounded-pill border border-line bg-panel px-4 text-label text-ink hover:border-ink-3">
          <option value="">{t('allTopics')}</option>
          {topics.list.map(({ slug, name }) => <option key={slug} value={slug}>{name}</option>)}
          {isListed ? null : <option value={topic}>{topic}</option>}
        </select>
      </div>
    </div>
  );
}

/** Said after a post was sent, above the form that closes then: it takes the focus, so it is on the screen too. A post that is held is in no list, so this link is the way to it. */
function Sent({ post }) {
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  const held = post.status !== 'PUBLISHED';
  const box = useRef(null);
  const opener = useContext(PostOpenerContext); // the post opens over the feed where the route can do that
  useEffect(() => {
    box.current.focus();
  }, []);
  return (
    <div ref={box} tabIndex={-1} role="status" className={cx('mb-5 outline-none flex flex-wrap items-center gap-x-3 rounded-md px-4 py-1 text-label', held ? 'bg-warning-soft text-warning' : 'mo-enter bg-gain-soft text-gain')}>
      <p className="py-2">{describeSent(post, 'post', language)}</p>
      {opener ? (
        <button type="button" aria-haspopup="dialog" onClick={() => opener.open(post)} className={TEXT_LINK}>{t('seePost')}</button>
      ) : (
        <ProfileLink to={postPath(post.postId)} className={TEXT_LINK}>{t('seePost')}</ProfileLink>
      )}
    </div>
  );
}

/**
 * The community (FigCraft "Komunitas"): write a post, and read what others wrote, one page of the server at a time. It draws the state of the reads it is given and fetches nothing.
 *
 * Not from the design: "Riset yang sering dirujuk" (the contract has no such list) and following from the list (a post does not say whether I follow its writer; the profile does).
 *
 * @param {object} props
 * @param {{ scope: 'all' | 'following', topic: string | null, page: number }} props.filters
 * @param {(filters: { scope: string, topic: string | null }) => void} props.onFilter
 * @param {(page: number) => void} props.onPageChange
 * @param {object} props.me my profile, see useMyProfile
 * @param {object} props.topics see useTopics
 * @param {object} props.feed see PostSection
 * @param {object} props.actions see useCommunityPage
 */
export function CommunityPage({ filters, onFilter, onPageChange, me, topics, feed, actions }) {
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  const [sent, setSent] = useState(null);
  const [reported, setReported] = useState(null);
  const { scope, topic } = filters;

  const write = async (body) => {
    setSent(null);
    const result = await actions.write(body);
    if (result.ok) setSent(result.answer);
    return result;
  };
  const report = (post) => {
    actions.clearMessages(); // an old failure does not belong to the dialog that opens now
    setReported(post);
  };
  const showAll = topic === null ? null : <Button variant="secondary" onClick={() => onFilter({ scope, topic: null })}>{t('showAllTopics')}</Button>;

  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby={TITLE_ID} className="relative isolate mt-2 overflow-hidden rounded-[36px] bg-surface-blush">
        <div className="relative z-10 flex min-h-[200px] flex-col justify-center px-6 py-8 sm:px-12 md:max-w-[52%] lg:min-h-[280px] lg:py-0">
          <h1 id={TITLE_ID} tabIndex={-1} className="text-page font-bold text-on-bright outline-none">{t('title')}</h1>
          <p className="mt-1 text-body text-on-bright">{t('intro')}</p>
        </div>
        <img
          src={`${BASE}assets/illustrations/komunitas-hero.webp`}
          alt=""
          width={1200}
          height={798}
          className="pointer-events-none absolute bottom-0 right-0 hidden h-full w-auto max-w-[56%] object-contain object-right-bottom md:block"
        />
      </section>
      <div className="grid items-start gap-6 lg:grid-cols-golden">
        <div className="flex min-w-0 flex-col gap-6">
          <section aria-label={t('writePost')} className="min-w-0 rounded-card bg-panel p-4 shadow-card sm:px-6">
            {sent ? <Sent key={sent.postId} post={sent} /> : null}
            {me.status === 'loading' ? <LoadingState embedded label={t('loadingMe')} shape="text" rows={3} /> : null}
            {me.status === 'none' ? <ProfileNeeded what="write" /> : null}
            {me.status === 'ready' || me.status === 'error' ? (
              <PostForm
                post={null}
                topics={topics}
                saving={actions.pending.write === true}
                onSend={write}
                onUpload={actions.upload}
                avatar={<ProfileAvatar name={me.data?.displayName} size="post" />}
                prompt={me.data?.displayName ? t('prompt', { name: me.data.displayName.split(' ')[0] }) : undefined}
              />
            ) : null}
          </section>
          <PostSection
            id="feed-title"
            plain
            title={t('feed')}
            section={feed}
            empty={{ ...describeEmptyFeed(filters, language), action: showAll }}
            onPageChange={onPageChange}
            toolbar={<FeedFilters scope={scope} topic={topic} topics={topics} onFilter={onFilter} />}
            renderPost={(post) => (
              <PostCard
                key={post.postId}
                variant="feed"
                post={post}
                pending={actions.pending[`post:${post.postId}`] === true}
                message={actions.messages[`post:${post.postId}`]}
                onReact={me.status === 'none' ? null : actions.react}
                onReport={report}
              />
            )}
          />
        </div>
        <CommunityRules />
      </div>
      {reported ? <ReportDialog post={reported} pending={actions.pending.report === true} message={actions.messages.report} onReport={actions.report} onClose={() => setReported(null)} returnFocusId={TITLE_ID} /> : null}
    </div>
  );
}
