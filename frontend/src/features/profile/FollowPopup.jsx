import { useRef } from 'react';
import { Button, EmptyState, ErrorState, Icon, LoadingState, ModalFrame } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { POST_MESSAGES } from './postMessages.js';
import { ProfileAvatar } from './ProfileAvatar.jsx';
import { ProfileLink } from './ProfileLink.jsx';
import { profilePath } from './profileLinks.js';
import { PROFILE_MESSAGES } from './profileMessages.js';
import { badgeWord, describeReadError, formatCount } from './profileModel.js';

const TITLE_ID = 'daftar-ikuti-title';

/** One person: who they are, as a link to their profile, and the button to follow them or stop: "Mengikuti" once I do, as in the mobile app (the longer "Berhenti mengikuti" leaves no room for the name on a phone). No button for me, or for a viewer without a profile. */
function Person({ person, pending, message, onFollow }) {
  const t = useT(PROFILE_MESSAGES);
  const badge = badgeWord(person.badge, useLanguage());
  const following = person.relation?.following;
  const word = t(following ? 'stats.following' : 'follow');
  return (
    <li>
      <div className="flex items-center gap-3">
        <ProfileLink to={profilePath(person.handle)} className="focus-ring flex min-h-14 min-w-0 flex-1 items-center gap-3 rounded-md hover:underline">
          <ProfileAvatar name={person.displayName} size="post" />
          <span className="min-w-0">
            <span className="block truncate text-body font-bold text-ink">{person.displayName}</span>
            <span className="block truncate text-label text-ink-2">@{person.handle}{badge ? ` · ${badge}` : null}</span>
          </span>
        </ProfileLink>
        {person.relation ? (
          <Button variant={following ? 'secondary' : 'primary'} aria-label={`${word} ${person.displayName}`} title={following ? t('unfollow') : undefined} loading={pending} loadingLabel={word} onClick={() => onFollow(person, !following)} className="shrink-0">
            {word}
          </Button>
        ) : null}
      </div>
      {message ? <p role="alert" className="pb-2 text-label text-loss">{message}</p> : null}
    </li>
  );
}

/**
 * The people behind the numbers of a profile, in a popup over it: its followers, or whom it follows. Somebody I stop following stays in the list while it is open, so a slip is one press to undo.
 *
 * @param {object} props
 * @param {object} props.follows see useProfilePage (useFollowList), with a list open
 * @param {{ pending: object, messages: object }} props.actions see useProfilePage
 */
export function FollowPopup({ follows, actions }) {
  const t = useT(PROFILE_MESSAGES);
  const tPost = useT(POST_MESSAGES);
  const language = useLanguage();
  const heading = useRef(null);
  const { view, section } = follows;
  const { people, page, pageCount } = section.data ?? {};
  const go = (next) => {
    follows.go(next);
    heading.current?.focus(); // the pressed button is about to go with its page
  };
  return (
    <ModalFrame labelledBy={TITLE_ID} returnFocusId="profil-title" onClose={follows.close}>
      <div className="flex items-center justify-between gap-3">
        <h2 id={TITLE_ID} ref={heading} tabIndex={-1} className="min-w-0 text-section text-ink outline-none">{t(`stats.${view.list}`)}</h2>
        <button type="button" onClick={follows.close} data-tip={tPost('close')} className="mo-control mo-tint mo-tip mo-tip-end focus-ring inline-flex size-11 shrink-0 items-center justify-center rounded-pill bg-bg text-ink hover:bg-line">
          <span className="mo-face"><span className="mo-icon"><Icon name="close" size={22} /></span></span>
          <span className="sr-only">{tPost('close')}</span>
        </button>
      </div>
      {/* One height for every state, so the popup does not jump; the side padding keeps the focus rings whole. */}
      <div className="-mx-2 h-[min(24rem,55dvh)] overflow-y-auto overscroll-contain px-2">
        {section.status === 'loading' ? <LoadingState embedded label={t('people.loading')} shape="text" rows={5} /> : null}
        {section.status === 'error' ? <ErrorState embedded title={t('people.error')} message={describeReadError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying} /> : null}
        {people?.length === 0 ? <EmptyState embedded title={t(`people.none.${view.list}`)} /> : null}
        {people?.length > 0 ? (
          <ul className="flex flex-col gap-1 py-1">
            {people.map((person) => <Person key={person.handle} person={person} pending={actions.pending[`follow:${person.handle}`] === true} message={actions.messages[`follow:${person.handle}`]} onFollow={follows.follow} />)}
          </ul>
        ) : null}
      </div>
      {pageCount > 1 || page > 1 ? (
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2" role="group" aria-label={t('people.pages')}>
          <Button variant="secondary" disabled={page <= 1} onClick={() => go(page - 1)}>{tPost('previous')}</Button>
          <span className="order-first w-full text-center text-caption text-ink-2 sm:order-none sm:w-auto">{t('people.page', { page: formatCount(page, language), pages: formatCount(pageCount, language) })}</span>
          <Button variant="secondary" disabled={page >= pageCount} onClick={() => go(page + 1)}>{tPost('next')}</Button>
        </div>
      ) : null}
    </ModalFrame>
  );
}
