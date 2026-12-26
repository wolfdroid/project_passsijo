import { CommunityCard } from './CommunityCard.jsx';
import { DashboardHero } from './DashboardHero.jsx';
import { EquityCard } from './EquityCard.jsx';
import { IndexCard } from './IndexCard.jsx';
import { NextStepCards } from './NextStepCards.jsx';
import { PositionsCard } from './PositionsCard.jsx';
import { RecentOrdersCard } from './RecentOrdersCard.jsx';
import { ResearchCard } from './ResearchCard.jsx';

/**
 * The customer Beranda (prototype "Beranda · Nav atas"), as presentation: it draws what `data` holds and fetches nothing, mutates
 * nothing, and decides nothing about who may see it (the route guard and CustomerLayout do). The page frame, header, simulation
 * strip, "Pantauan" strip and disclaimer belong to CustomerLayout.
 *
 * Rows: hero; equity (480) + index over orders (776); positions across; three next steps; research (480) + community (776).
 * 776 to 480 is the golden ratio. From 1024 to 1279px the two halves are equal: the narrow side of a golden pair (about 300px of content) can not hold an amount or an order row there.
 *
 * @param {object} props
 * @param {Record<string, { status: string, data: any, stale: boolean, error: unknown, retry: () => void }>} props.sections one state per card, from useDashboardData()
 * @param {() => void} [props.onAskAssistant] opens the AI learning assistant; left out in a build that does not offer it
 */
export function DashboardPage({ sections, onAskAssistant }) {
  return (
    <div className="flex flex-col gap-6">
      <DashboardHero account={sections.hero.data} />
      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-golden-end">
        <EquityCard section={sections.equity} />
        <div className="flex min-w-0 flex-col gap-6">
          <IndexCard section={sections.index} />
          <RecentOrdersCard section={sections.orders} />
        </div>
      </div>
      <PositionsCard section={sections.positions} />
      <NextStepCards />
      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-golden-end">
        <ResearchCard section={sections.research} onAskAssistant={onAskAssistant} />
        <CommunityCard section={sections.community} />
      </div>
    </div>
  );
}
