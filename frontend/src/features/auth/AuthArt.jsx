import { Icon } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { AUTH_MESSAGES } from './messages.js';

const BASE = import.meta.env.BASE_URL;

/** The three things BIONS offers, each at the left edge of its white card in the picture. */
const OFFERS = [{ id: 'order', left: 'left-[10%]' }, { id: 'research', left: 'left-[39%]' }, { id: 'community', left: 'left-[68%]' }];

/**
 * The left panel of the sign-in, registration and "Lupa sandi" pages on large screens, kept in one place so they always show the same one.
 * The picture has no words in it: they are text over it, in the chosen language, sized by the width of the panel (cqw) so they stay in their places.
 * The picture keeps its own proportions and sits at the top of its column, whatever the height of the card beside it: never stretched or cropped.
 */
export function AuthIllustration() {
  const t = useT(AUTH_MESSAGES);
  return (
    <div className="@container relative hidden text-on-bright lg:block lg:self-start">
      <img src={`${BASE}assets/illustrations/masuk-panel-tanpa-teks.webp`} width={1200} height={1161} alt="" className="block aspect-[1200/1161] h-auto w-full rounded-[40px]" />
      <div className="absolute left-[7.7%] top-[9%] w-[45%]">
        <p className="text-[4.3cqw] font-bold leading-[1.25]">{t('hero.title')}</p>
        <p className="mt-[2.2cqw] text-[max(12px,1.9cqw)] leading-[1.6] opacity-80">{t('hero.text')}</p>
      </div>
      <ul>
        {OFFERS.map(({ id, left }) => (
          <li key={id} className={`absolute top-[82.6%] w-[24%] ${left}`}>
            <p className="text-[max(12px,1.95cqw)] font-bold leading-[1.4]">{t(`hero.${id}.title`)}</p>
            <p className="mt-[0.4cqw] hidden text-[max(11px,1.6cqw)] leading-[1.4] opacity-80 @min-[600px]:block">{t(`hero.${id}.text`)}</p>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** The card those pages share: an icon, the title of the page and one sentence, then the page's own content. */
export function AuthCard({ id, icon, title, intro, children }) {
  return (
    <section aria-labelledby={id} className="mx-auto w-full max-w-[478px] rounded-[40px] border border-line bg-panel p-6 shadow-card sm:p-10 lg:mx-0 lg:flex lg:flex-col lg:justify-center">
      <div className="flex items-center gap-4">
        <span className="inline-flex size-12 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary-ink"><Icon name={icon} /></span>
        <h1 id={id} className="min-w-0 text-display-sm font-bold text-ink">{title}</h1>
      </div>
      <p className="mt-4 text-body text-ink-2">{intro}</p>
      {children}
    </section>
  );
}
