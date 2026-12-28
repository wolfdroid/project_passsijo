import { useT } from '../../i18n/index.js';
import { PORTFOLIO_MESSAGES } from './messages.js';

const BASE = import.meta.env.BASE_URL;

/**
 * Hero of the Portofolio (FigCraft "Portofolio"): the title, a sentence, the account box, and the illustration, on the butter surface. The account box is information only (one account:
 * nothing to choose, no chevron, no selector; the Account Selector is deferred) and appears only when the account is known.
 *
 * @param {{ account?: { name: string, detail: string } | null }} props
 */
export function PortfolioHero({ account = null }) {
  const t = useT(PORTFOLIO_MESSAGES);
  return (
    <section aria-labelledby="portofolio-title" className="relative isolate mt-2 overflow-hidden rounded-[36px] bg-surface-butter">
      <div className="relative z-10 flex min-h-[200px] flex-col justify-center gap-4 px-6 py-8 sm:px-12 lg:min-h-[280px] lg:py-0">
        <div>
          <h1 id="portofolio-title" className="text-page font-bold text-ink">{t('hero.title')}</h1>
          {/* the picture takes up to 56% */}
          <p className="mt-1 text-body text-ink-2 md:max-w-[44%]">{t('hero.intro')}</p>
        </div>
        {account ? (
          <div role="group" aria-label={t('hero.account')} className="w-fit max-w-full rounded-md border border-ink-3 bg-panel px-4 py-2">
            <p className="text-body font-bold text-ink">{account.name}</p>
            <p className="text-label text-ink-2">{account.detail}</p>
          </div>
        ) : null}
      </div>
      <img
        src={`${BASE}assets/illustrations/portofolio-hero.webp`}
        alt=""
        width={1360}
        height={595}
        className="pointer-events-none absolute bottom-0 right-0 hidden h-full w-auto max-w-[56%] object-contain object-right-bottom md:block"
      />
    </section>
  );
}
