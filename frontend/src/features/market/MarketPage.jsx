import { IndexSummaryCards } from './IndexSummaryCards.jsx';
import { MarketHero } from './MarketHero.jsx';
import { StockListCard } from './StockListCard.jsx';

/**
 * The customer Pasar (FigCraft "Pasar"), as presentation: hero, the index cards, and the list of instruments. It draws the state of each read it is given and
 * fetches nothing, mutates nothing, and decides nothing about who may see it (the route guard and CustomerLayout do). Header, simulation strip, "Pantauan" strip and
 * disclaimer belong to CustomerLayout.
 *
 * @param {object} props
 * @param {{ name: string, detail: string } | null} props.hero the account box (information only), when the account is known
 * @param {object} props.indices see IndexSummaryCards
 * @param {object} props.list see StockListCard
 * @param {number} props.page the page being shown
 * @param {(page: number) => void} props.onPageChange
 */
export function MarketPage({ hero, indices, list, page, onPageChange }) {
  return (
    <div className="flex flex-col gap-6">
      <MarketHero account={hero} />
      <IndexSummaryCards section={indices} />
      <StockListCard section={list} page={page} onPageChange={onPageChange} />
    </div>
  );
}
