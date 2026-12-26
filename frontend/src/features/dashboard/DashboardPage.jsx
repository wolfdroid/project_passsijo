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
 * Rows of the FigCraft frame: hero; equity (480) + index (776); positions (776) + orders (480); three next steps; research (480) + community (776).
 *
 * @param {object} props
 * @param {Record<string, { status: string, data: any, stale: boolean, error: unknown, retry: () => void }>} props.sections one state per card, from useDashboardData()
 * @param {() => void} [props.onAskAssistant] opens the AI learning assistant; left out in a build that does not offer it
 */
export function DashboardPage({ sections, onAskAssistant }) {
  return (
    <div className="flex flex-col gap-6">
      <DashboardHero account={sections.hero.data} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,480px)_minmax(0,1fr)]">
        <EquityCard section={sections.equity} />
        <IndexCard section={sections.index} />
      </div>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,480px)]">
        <PositionsCard section={sections.positions} />
        <RecentOrdersCard section={sections.orders} />
      </div>
      <NextStepCards />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,480px)_minmax(0,1fr)]">
        <ResearchCard section={sections.research} onAskAssistant={onAskAssistant} />
        <CommunityCard section={sections.community} />
      </div>
    </div>
  );
}
