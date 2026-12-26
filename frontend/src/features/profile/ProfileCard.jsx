import { Button, buttonClass, MaskedValue, Skeleton, StatusBadge } from '../../components/index.js';
import { ProfileAvatar } from './ProfileAvatar.jsx';
import { ProfileCover } from './ProfileCover.jsx';
import { ProfileIdentity, ProfileStats } from './ProfileIdentity.jsx';
import { ProfileLink } from './ProfileLink.jsx';
import { EDIT_PROFILE_PATH, MY_PROFILE_PATH } from './profileLinks.js';
import { useT } from '../../i18n/index.js';
import { PROFILE_MESSAGES } from './profileMessages.js';


/**
 * The profile card: the top of the account panel. The same cover as the profile pages, the initials over it, the name, the numbers, and the sign-in data that only the owner sees (username, e-mail).
 * It draws the read it is given and fetches nothing. A customer without a profile is asked to make one; a failed read keeps the rest of the panel usable.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'none' | 'ready', data: object | null, retry: () => void, retrying: boolean }} props.section my profile (useOwnProfile)
 * @param {{ username: string, email: string | null, emailVerified: boolean } | null} props.user the signed-in user
 * @param {() => void} props.onNavigate called when a link of the card is followed (the panel closes)
 */
export function ProfileCard({ section, user, onNavigate }) {
  const t = useT(PROFILE_MESSAGES);
  const profile = section.data;
  return (
    <div>
      <ProfileCover handle={profile?.handle ?? null} size="card" />
      <div className="px-4 pb-4">
        <div className="-mt-8">
          <ProfileAvatar name={profile?.displayName ?? user?.username} size="card" />
        </div>

        <div className="mt-3 flex flex-col gap-4">
          {section.status === 'loading' ? (
            <>
              <p role="status" className="text-label text-ink-2">{t('loading')}</p>
              <Skeleton shape="facts" rows={3} />
            </>
          ) : null}
          {section.status === 'error' ? (
            <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-label text-ink-2">
              <p>{t('card.error')}</p>
              <Button variant="link" onClick={section.retry} loading={section.retrying}>{t('retry')}</Button>
            </div>
          ) : null}
          {section.status === 'none' ? (
            <>
              <p className="text-body text-ink-2">{t('card.none')}</p>
              <ProfileLink to={MY_PROFILE_PATH} onClick={onNavigate} className={buttonClass('primary')}><span className="mo-face">{t('make')}</span></ProfileLink>
            </>
          ) : null}
          {section.status === 'ready' ? (
            <>
              {section.stale ? <p role="status" className="rounded-md bg-warning-soft px-3 py-2 text-label text-warning">{t('card.stale')}</p> : null}
              <ProfileIdentity profile={profile} size="card" />
              <ProfileStats stats={profile.stats} size="card" />
              <div className="flex gap-3">
                <ProfileLink to={MY_PROFILE_PATH} onClick={onNavigate} className={buttonClass('primary', 'flex-1')}><span className="mo-face">{t('see')}</span></ProfileLink>
                <ProfileLink to={EDIT_PROFILE_PATH} onClick={onNavigate} className={buttonClass('secondary')}><span className="mo-face">{t('edit')}</span></ProfileLink>
              </div>
            </>
          ) : null}
        </div>

        {user ? (
          <dl className="mt-4 flex flex-col gap-3 border-t border-line pt-4 text-label">
            <div>
              <dt className="text-ink-2">{t('username')}</dt>
              <dd className="text-ink"><MaskedValue value={user.username} kind="username" label={t('username')} /></dd>
            </div>
            <div>
              <dt className="text-ink-2">{t('email')}</dt>
              <dd className="flex flex-wrap items-center gap-x-2 gap-y-1 text-ink">
                {user.email ? <MaskedValue value={user.email} kind="email" label={t('email')} /> : <span className="min-w-0 break-all">{t('email.none')}</span>}
                {user.email ? <StatusBadge tone={user.emailVerified ? 'naik' : 'menunggu'}>{t(user.emailVerified ? 'email.verified' : 'email.unverified')}</StatusBadge> : null}
              </dd>
            </div>
          </dl>
        ) : null}
      </div>
    </div>
  );
}
