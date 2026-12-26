import { StatusBadge } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { badgeWord, dayOf, formatCount } from './profileModel.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { PROFILE_MESSAGES } from './profileMessages.js';


/** Who this is: the name (with its badge in words), the handle, and since when. The page gives the name its `h1`; the card draws it as text. */
export function ProfileIdentity({ profile, as: Name = 'p', nameId, size = 'page' }) {
  const t = useT(PROFILE_MESSAGES);
  const language = useLanguage();
  const badge = badgeWord(profile.badge, language);
  return (
    <div className="min-w-0">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Name id={nameId} tabIndex={nameId ? -1 : undefined} className={cx('min-w-0 break-words font-bold text-ink outline-none', size === 'page' ? 'text-page' : 'text-sub')}>{profile.displayName}</Name>
        {badge ? <StatusBadge tone="aktif">{badge}</StatusBadge> : null}
      </div>
      <p className={cx('mt-1 break-words text-ink-2', size === 'page' ? 'text-body' : 'text-label')}>
        <span className="block sm:inline">@{profile.handle}</span>
        <span aria-hidden="true" className="hidden sm:inline">{' · '}</span>
        <span className="block sm:inline">{t('joined', { day: dayOf(profile.joinedAt, language) })}</span>
      </p>
    </div>
  );
}

const STATS = ['followers', 'following', 'posts'];

/** The three public numbers of a profile. On the page they stand in a row; in the card (`size="card"`) they are three tiles of the same width and height, the number over its word, centred.
 * With `onOpen` the numbers of people are buttons that open their list; the whole of number and word takes the press. */
export function ProfileStats({ stats, size = 'page', onOpen = null }) {
  const t = useT(PROFILE_MESSAGES);
  const language = useLanguage();
  return (
    <dl className={size === 'page' ? 'flex flex-wrap gap-x-10 gap-y-3' : 'grid grid-cols-3 gap-2'}>
      {STATS.map((key) => {
        const count = formatCount(stats[key], language);
        const word = t(`stats.${key}`);
        return (
          <div key={key} className={size === 'page' ? 'relative flex flex-col-reverse' : 'flex min-w-0 flex-col-reverse items-center justify-center rounded-lg bg-bg px-2 py-3 text-center'}>
            <dt className="text-label text-ink-2">{word}</dt>
            <dd className={cx('text-ink', size === 'page' ? 'text-section' : 'text-sub')}>
              {onOpen && key !== 'posts' ? (
                <button type="button" aria-label={`${count} ${word}`} onClick={() => onOpen(key)} className="mo-link focus-ring cursor-pointer rounded-sm after:absolute after:-inset-x-2 after:inset-y-0"><span className="mo-link-text">{count}</span></button>
              ) : count}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
