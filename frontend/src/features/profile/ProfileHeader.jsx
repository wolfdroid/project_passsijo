import { Button, buttonClass, StatusBadge } from '../../components/index.js';
import { ProfileAvatar } from './ProfileAvatar.jsx';
import { ProfileCover } from './ProfileCover.jsx';
import { ProfileIdentity, ProfileStats } from './ProfileIdentity.jsx';
import { ProfileLink, TEXT_LINK } from './ProfileLink.jsx';
import { EDIT_PROFILE_PATH, MY_PROFILE_PATH } from './profileLinks.js';
import { useT } from '../../i18n/index.js';
import { PROFILE_MESSAGES } from './profileMessages.js';


/** Follow and block, for somebody else's profile. A viewer without a profile is told what is missing (the server refuses both without one). */
function RelationActions({ profile, actions, onBlock }) {
  const t = useT(PROFILE_MESSAGES);
  const { relation } = profile;
  if (relation === null) {
    return (
      <p className="max-w-xs text-label text-ink-2">
        {t('header.needProfile')}{' '}
        <ProfileLink to={MY_PROFILE_PATH} className={TEXT_LINK}>{t('make')}</ProfileLink>
      </p>
    );
  }
  const message = actions.messages.follow ?? actions.messages.block;
  return (
    <div className="flex flex-col gap-2 sm:items-end">
      <div className="flex flex-wrap items-center gap-3">
        {relation.blocking ? null : (
          <Button variant={relation.following ? 'secondary' : 'primary'} loading={actions.pending.follow === true} onClick={() => actions.follow(!relation.following)}>
            {t(relation.following ? 'unfollow' : 'follow')}
          </Button>
        )}
        <Button variant="secondary" loading={relation.blocking && actions.pending.block === true} onClick={relation.blocking ? () => actions.block(false) : onBlock}>
          {t(relation.blocking ? 'unblock' : 'block')}
        </Button>
      </div>
      {message ? <p role="alert" className="text-label text-loss">{message}</p> : null}
    </div>
  );
}

/**
 * The top of a profile page: the cover (the same one as in the profile card), the initials over it, who this is, what they wrote about themselves, and the numbers. Text of the person is drawn as text only.
 *
 * @param {object} props
 * @param {object} props.profile a public profile (utils/profileContract.js)
 * @param {object} props.actions see useProfilePage
 * @param {boolean} [props.editing] the form is already open below
 * @param {(() => void) | null} [props.onEdit] on my own page: open the form there. Without it, my profile links to that page
 * @param {() => void} props.onBlock asks first (BlockDialog)
 * @param {(list: 'followers' | 'following') => void} props.onOpenFollows opens the people behind a number (FollowPopup)
 */
export function ProfileHeader({ profile, actions, editing = false, onEdit = null, onBlock, onOpenFollows }) {
  const t = useT(PROFILE_MESSAGES);
  let action = <RelationActions profile={profile} actions={actions} onBlock={onBlock} />;
  if (profile.isMe) {
    if (editing) action = null;
    else if (onEdit) action = <Button variant="secondary" onClick={onEdit}>{t('edit')}</Button>;
    else action = <ProfileLink to={EDIT_PROFILE_PATH} className={buttonClass('secondary')}><span className="mo-face">{t('edit')}</span></ProfileLink>;
  }
  return (
    <section aria-labelledby="profil-title" className="mt-2 overflow-hidden rounded-[36px] bg-panel shadow-card">
      <ProfileCover handle={profile.handle} size="page" />
      <div className="px-5 pb-6 sm:px-8 sm:pb-8">
        <div className="-mt-12 sm:-mt-14">
          <ProfileAvatar name={profile.displayName} size="page" />
        </div>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-x-8 gap-y-4">
          <ProfileIdentity profile={profile} as="h1" nameId="profil-title" size="page" />
          {action}
        </div>
        {profile.relation?.followedBy ? <StatusBadge tone="netral" className="mt-3">{t('followsYou')}</StatusBadge> : null}
        {profile.bio ? <p className="mt-4 max-w-col-major whitespace-pre-line break-words text-body text-ink">{profile.bio}</p> : null}
        <div className="mt-6">
          <ProfileStats stats={profile.stats} size="page" onOpen={profile.relation?.blocking ? null : onOpenFollows} />
        </div>
      </div>
    </section>
  );
}
