import { buttonClass } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { HOME_MESSAGES } from './messages.js';

const BASE = import.meta.env.BASE_URL;

const PRIMARY = buttonClass('primary', 'min-h-12 px-6');
const SECONDARY = buttonClass('secondary', 'min-h-12 px-6');

const FEATURES = [
  { id: 'latih', surface: 'bg-surface-peach', image: 'beranda-latih-order.webp' },
  { id: 'pelajari', surface: 'bg-surface-lavender', image: 'beranda-pelajari.webp' },
  { id: 'evaluasi', surface: 'bg-surface-butter', image: 'beranda-evaluasi.webp' },
];

/** A plain link, for when no router link is given (tests, the page drawn on its own). */
function PlainLink({ to, className, children }) {
  return <a href={to} className={className}>{children}</a>;
}

/** The two ways in, or the way back into the app for somebody already signed in. */
function Actions({ signedIn, Link, className }) {
  const t = useT(HOME_MESSAGES);
  if (signedIn) {
    return (
      <div className={className}>
        <Link to="/app" className={PRIMARY}><span className="mo-face">{t('openApp')}</span></Link>
        <p className="text-label text-ink-2">{t('signedIn')}</p>
      </div>
    );
  }
  return (
    <div className={className}>
      <Link to="/register" className={PRIMARY}><span className="mo-face">{t('start')}</span></Link>
      <Link to="/login" className={SECONDARY}><span className="mo-face">{t('signIn')}</span></Link>
    </div>
  );
}

/**
 * The public front page (/): what BIONS is, what a visitor can do there, how to start, and the ways in. Information only: it reads nothing and holds no data.
 * The pictures of the features are decorative (alt ""): their titles carry the meaning.
 *
 * @param {{ signedIn?: boolean, Link?: (props: { to: string, className?: string, children: React.ReactNode }) => React.ReactNode }} props `Link` is the router's link, from the route
 */
export function HomePage({ signedIn = false, Link = PlainLink }) {
  const t = useT(HOME_MESSAGES);
  return (
    <div className="flex flex-col gap-16 pb-8">
      <section aria-labelledby="home-title" className="relative isolate overflow-hidden rounded-[36px] bg-surface-lime">
        {/* the picture has the larger part only from xl: below it the longest word of the title does not fit the smaller one */}
        <div className="grid items-center gap-8 px-6 py-10 sm:px-12 lg:grid-cols-golden xl:grid-cols-golden-end lg:py-14">
          <div className="flex flex-col items-start gap-5">
            <span className="inline-flex min-h-6 items-center rounded-badge bg-sim px-2 py-1 text-caption font-bold text-on-bright">{t('eyebrow')}</span>
            <h1 id="home-title" className="max-w-xl text-display-sm font-bold text-ink sm:text-display">{t('title')}</h1>
            <p className="max-w-xl text-sub text-ink-2">{t('lead')}</p>
            <Actions signedIn={signedIn} Link={Link} className="mt-2 flex flex-wrap items-center gap-3" />
          </div>
          <img
            src={`${BASE}assets/illustrations/beranda-hero.webp`}
            alt={t('heroAlt')}
            width={1360}
            height={600}
            className="mx-auto block h-auto w-full max-w-[640px]"
          />
        </div>
      </section>

      <section aria-labelledby="home-features">
        <h2 id="home-features" className="text-section text-ink">{t('features.title')}</h2>
        <ul className="mt-6 grid gap-6 md:grid-cols-3">
          {FEATURES.map((feature) => (
            <li key={feature.id} className="min-w-0 rounded-card bg-panel p-4 sm:p-5">
              <div className={`aspect-[410/200] overflow-hidden rounded-card ${feature.surface}`}>
                <img src={`${BASE}assets/illustrations/${feature.image}`} alt="" width={820} height={399} loading="lazy" className="size-full object-cover" />
              </div>
              <h3 className="mt-4 text-sub font-bold text-ink">{t(`features.${feature.id}.title`)}</h3>
              <p className="mt-2 text-body text-ink-2">{t(`features.${feature.id}.text`)}</p>
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="home-steps">
        <h2 id="home-steps" className="text-section text-ink">{t('steps.title')}</h2>
        <ol className="mt-6 grid gap-6 md:grid-cols-3">
          {[1, 2, 3].map((step) => (
            <li key={step} className="flex min-w-0 gap-4 rounded-card border border-line bg-panel p-5">
              <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-pill bg-primary-soft text-body font-bold text-primary-ink">{step}</span>
              <div className="min-w-0">
                <h3 className="text-sub font-bold text-ink">{t(`steps.${step}.title`)}</h3>
                <p className="mt-1 text-body text-ink-2">{t(`steps.${step}.text`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
