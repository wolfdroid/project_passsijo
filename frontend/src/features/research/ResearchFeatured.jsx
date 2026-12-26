import { buttonClass } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { RESEARCH_MESSAGES } from './messages.js';
import { VersionLine } from './ResearchCard.jsx';
import { ResearchLink } from './ResearchLink.jsx';

/**
 * The newest document, drawn large at the top of the list (FigCraft s25): the day and version, the title, the line where the design has a summary (`about`, from the model: the contract has none), the publisher with a round avatar of its initials, whether
 * the PDF can be downloaded, and "Baca riset". It is the first document of page 1 in the server's order (newest publication first); nothing is chosen or sorted here, and it fetches nothing.
 *
 * @param {{ item: ReturnType<typeof import('./researchModel.js').describeResearchItem> }} props
 */
export function ResearchFeatured({ item }) {
  const t = useT(RESEARCH_MESSAGES);
  const version = item.version;
  return (
    <section aria-label={t('featured.label')} className="min-w-0 rounded-card bg-panel p-5 sm:p-8">
      <article aria-label={item.title}>
        <p className="text-label text-ink-2 [overflow-wrap:anywhere]"><VersionLine version={version} /></p>
        <h2 className="mt-3 text-section text-ink [overflow-wrap:anywhere]">{item.title}</h2>
        <p className="mt-4 text-body text-ink-2 [overflow-wrap:anywhere]">{item.about}</p>
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex min-w-0 items-center gap-3">
            <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-pill bg-primary-soft text-label font-bold text-primary-ink">{item.initials}</span>
            <div className="min-w-0">
              <p className="text-label text-ink [overflow-wrap:anywhere]">{item.publisher}</p>
              {version ? <p className="text-caption text-ink-2">{version.fileAvailable ? t('card.pdf') : t('card.noPdf')}</p> : null}
            </div>
          </div>
          <ResearchLink to={`/app/research/${item.id}`} aria-label={t('card.read', { title: item.title })} className={buttonClass('secondary', 'shrink-0')}>
            <span className="mo-face">{t('card.open')}</span>
          </ResearchLink>
        </div>
      </article>
    </section>
  );
}
