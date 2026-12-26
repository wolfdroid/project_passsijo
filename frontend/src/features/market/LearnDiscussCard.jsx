import { Icon } from '../../components/index.js';
import { cx } from '../../utils/cx.js';
import { MarketLink } from './MarketLink.jsx';
import { useT } from '../../i18n/index.js';
import { MARKET_MESSAGES } from './messages.js';

const BASE = import.meta.env.BASE_URL;

/**
 * "Pelajari dan diskusi" (FigCraft "Detail saham"): the way to the research and to the community, as two tiles in the colours of their pillars, the first with the illustration. The whole tile is the link. The picture is decorative (alt "").
 *
 * @param {{ items: { surface: string, icon: string, titleKey: string, to: string, picture?: boolean }[] }} props
 */
export function LearnDiscussCard({ items }) {
  const t = useT(MARKET_MESSAGES);
  return (
    <section aria-labelledby="belajar-title">
      <h2 id="belajar-title" className="sr-only">{t('learn.title')}</h2>
      <ul className="grid gap-6 lg:grid-cols-golden">
        {items.map((item) => (
          <li key={item.to} className="mo-tile min-w-0">
            <MarketLink to={item.to} className="focus-ring block rounded-card text-ink no-underline">
              <span className="mo-tile-face">
                <span className={cx('mo-tile-edge flex h-24 items-center gap-3 overflow-hidden rounded-card px-5 sm:px-8', item.surface)}>
                  <Icon name={item.icon} size={24} />
                  <span className="mo-link-text text-sub font-bold">{t(item.titleKey)}</span>
                  <span className="mo-arrow"><Icon name="arrow-forward" size={20} /></span>
                  {item.picture ? <img src={`${BASE}assets/illustrations/detail-saham-belajar.webp`} alt="" width={760} height={400} className="ml-auto hidden h-24 w-auto self-end object-contain sm:block" /> : null}
                </span>
              </span>
            </MarketLink>
          </li>
        ))}
      </ul>
    </section>
  );
}
