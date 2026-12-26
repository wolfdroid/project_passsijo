import { DashboardLink } from './DashboardLink.jsx';
import { useT } from '../../i18n/index.js';
import { DASHBOARD_MESSAGES } from './messages.js';


const BASE = import.meta.env.BASE_URL;

const STEPS = [
  { id: 'pelajari', surface: 'bg-surface-lavender', image: 'beranda-pelajari.webp', to: '/app/research' },
  { id: 'latih', surface: 'bg-surface-peach', image: 'beranda-latih-order.webp', to: '/app/market' },
  { id: 'evaluasi', surface: 'bg-surface-butter', image: 'beranda-evaluasi.webp', to: '/app/portfolio' },
];

function Arrow() {
  return (
    <svg width="16" height="12" viewBox="0 0 16 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="mo-arrow shrink-0">
      <path d="M1 6h13M9 1l5 5-5 5" />
    </svg>
  );
}

/** The link of a card: `after` stretches its target over the card. The arrow says that it opens something before anybody hovers; the line under the words grows on hover and focus. */
const STEP_LINK_CLASS = 'focus-ring inline-flex min-h-11 items-center gap-2 -mx-1 rounded-sm px-1 text-label font-bold text-ink after:absolute after:inset-0';

/**
 * Three "next step" cards (FigCraft Beranda): an illustration on a tinted surface, a title, one sentence and a link. The pictures are
 * decorative (alt ""): the title and the sentence carry the meaning. The link covers its whole card, so the card that lifts under the pointer is also the card that opens; the list item (the target) stays still.
 */
export function NextStepCards() {
  const t = useT(DASHBOARD_MESSAGES);
  return (
    <section aria-labelledby="langkah-title">
      <h2 id="langkah-title" className="sr-only">{t('steps.title')}</h2>
      <ul className="grid gap-6 md:grid-cols-3">
        {STEPS.map((step) => (
          <li key={step.id} className="mo-tile min-w-0">
            <div className="mo-tile-face">
              <div className={`mo-tile-edge aspect-[410/200] overflow-hidden rounded-card ${step.surface}`}>
                <img src={`${BASE}assets/illustrations/${step.image}`} alt="" width={820} height={399} className="size-full object-cover" />
              </div>
              <h3 className="mt-4 text-section text-ink">{t(`steps.${step.id}.title`)}</h3>
              <p className="mt-3 text-sub text-ink-2">{t(`steps.${step.id}.text`)}</p>
              <p className="mt-3">
                <DashboardLink to={step.to} className={STEP_LINK_CLASS}>
                  <span className="mo-link-text">{t(`steps.${step.id}.action`)}</span>
                  <Arrow />
                </DashboardLink>
              </p>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}
