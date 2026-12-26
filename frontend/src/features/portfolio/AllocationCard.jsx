import { Reveal } from '../../components/index.js';
import { AllocationDonut } from './AllocationDonut.jsx';
import { CardState } from './CardState.jsx';
import { AllocationLegendItem } from './AllocationLegendItem.jsx';
import { PILL_LINK_CLASS, PortfolioLink, SECONDARY_PILL_LINK_CLASS } from './PortfolioLink.jsx';
import { PortfolioCard } from './PortfolioCard.jsx';
import { canDrawSlices, formatShare, SWATCHES } from './portfolioFormat.js';
import { useT } from '../../i18n/index.js';
import { PORTFOLIO_MESSAGES } from './messages.js';


/**
 * "Komposisi aset" (FigCraft "Portofolio"): a ring of the shares given, a legend with each name, share and amount, and the two funding actions. The shares and the amounts are GIVEN; this
 * card does not work them out. Shares that cannot form one whole are not drawn ("Grafik komposisi belum tersedia."), and the legend still says what it was given. "Tambah dana virtual" is a link to
 * the funding route (as on the Beranda); "Tarik dana" opens the same page on a withdrawal.
 *
 * The contract has no allocation read and gives no percentages, and this card does not work them out (the cash and the stock value are in "Total ekuitas"): from the data layer it is `unavailable` and says so (PORT-05).
 *
 * @param {{ section: { status: string, data: null | { slices: { id: string, label: string, share: number | null, amount: string | null }[] } } }} props
 */
export function AllocationCard({ section }) {
  const t = useT(PORTFOLIO_MESSAGES);
  const slices = section.status === 'ready' && section.data ? section.data.slices : null;
  const drawable = slices !== null && canDrawSlices(slices.map((slice) => ({ id: slice.id, share: slice.share })));
  return (
    <PortfolioCard labelledBy="komposisi-title" className="flex flex-col">
      <h2 id="komposisi-title" className="text-section text-ink">{t('allocation.title')}</h2>
      <Reveal status={section.status}>
        {slices === null ? (
          <CardState section={section.status === 'ready' ? { status: 'unavailable' } : section} loadingLabel={t('allocation.loading')} skeleton={{ shape: 'facts', rows: 4 }} unavailableText={t('allocation.unavailable')} title={t('allocation.error')} />
        ) : (
          <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-6">
            <div role="img" aria-label={t('allocation.label', { parts: slices.map((slice) => `${slice.label} ${formatShare(slice.share) ?? t('allocation.missing')}`).join(', ') })}>
              <AllocationDonut slices={drawable ? slices.map((slice) => ({ id: slice.id, share: slice.share })) : []} centerLabel={t('allocation.kinds', { count: slices.length })} />
            </div>
            <ul aria-label={t('allocation.list')} className="flex min-w-0 flex-col gap-4">
              {slices.map((slice, index) => (
                <AllocationLegendItem key={slice.id} label={slice.label} share={slice.share} amount={slice.amount} swatchClass={SWATCHES[index] ?? 'text-ink-3'} />
              ))}
            </ul>
          </div>
        )}
      </Reveal>
      <div className="mt-auto flex flex-wrap gap-3 pt-8">
        <div className="flex-auto whitespace-nowrap"><PortfolioLink to="/app/funding" className={PILL_LINK_CLASS}><span className="mo-face">{t('addFunds')}</span></PortfolioLink></div>
        <div className="flex-auto whitespace-nowrap"><PortfolioLink to="/app/funding?direction=WITHDRAW" className={SECONDARY_PILL_LINK_CLASS}><span className="mo-face">{t('withdraw')}</span></PortfolioLink></div>
      </div>
    </PortfolioCard>
  );
}
