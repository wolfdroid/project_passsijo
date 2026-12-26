import { StatusBadge, StockLogo } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { ProfileAvatar } from '../profile/ProfileAvatar.jsx';
import { OUTLINE_LINK, ProfileLink } from '../profile/ProfileLink.jsx';
import { MY_PROFILE_PATH, profilePath } from '../profile/profileLinks.js';
import { badgeWord } from '../profile/profileModel.js';
import { COMMUNITY_MESSAGES } from './messages.js';
import { CARD } from './writingParts.jsx';

const WIDE_LINK = `${OUTLINE_LINK} w-full`;

/** Who wrote it. Following and blocking are on the profile itself, where the whole relation is known. */
export function AuthorCard({ post }) {
  const t = useT(COMMUNITY_MESSAGES);
  const badge = badgeWord(post.authorBadge, useLanguage());
  return (
    <section aria-labelledby="penulis-title" className={CARD}>
      <h2 id="penulis-title" className="sr-only">{t('author')}</h2>
      <div className="flex min-w-0 items-center gap-3">
        <ProfileAvatar name={post.authorName} size="post" />
        <div className="min-w-0">
          <p className="break-words text-sub font-bold text-ink">{post.authorName}</p>
          <p className="break-all text-label text-ink-2">@{post.authorHandle}</p>
        </div>
      </div>
      {badge ? <StatusBadge tone="aktif" className="mt-3">{badge}</StatusBadge> : null}
      <ProfileLink to={post.isMine ? MY_PROFILE_PATH : profilePath(post.authorHandle)} className={`${WIDE_LINK} mt-5`}>
        <span className="mo-face">{t(post.isMine ? 'author.mine' : 'author.open')}</span>
      </ProfileLink>
      {post.isMine ? null : <p className="mt-3 text-label text-ink-2">{t('author.note')}</p>}
    </section>
  );
}

/** The stocks the post names. One that is not among the simulated stocks (any more) keeps its code and has no link. */
export function StocksCard({ stocks }) {
  const t = useT(COMMUNITY_MESSAGES);
  return (
    <section aria-labelledby="saham-postingan-title" className={CARD}>
      <h2 id="saham-postingan-title" className="text-section text-ink">{t('stocks.title')}</h2>
      <ul className="mt-4 flex flex-col gap-5">
        {stocks.map(({ symbol, name, instrumentId }) => (
          <li key={symbol}>
            <div className="flex items-center gap-3">
              <StockLogo symbol={symbol} />
              <div className="min-w-0">
                <p className="text-sub font-bold text-ink">{symbol}</p>
                {name ? <p className="break-words text-label text-ink-2">{name}</p> : null}
              </div>
            </div>
            {instrumentId ? <ProfileLink to={`/app/market/${instrumentId}`} className={`${WIDE_LINK} mt-3`}><span className="mo-face">{t('stocks.open', { symbol })}</span></ProfileLink> : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
