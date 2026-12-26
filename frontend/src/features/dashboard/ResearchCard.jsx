import { Button } from '../../components/index.js';
import { DashboardLink } from './DashboardLink.jsx';
import { Panel, PanelHeader } from './Panel.jsx';
import { SectionView } from './SectionView.jsx';
import { useT } from '../../i18n/index.js';
import { DASHBOARD_MESSAGES } from './messages.js';


/**
 * "Riset terbaru" card (FigCraft Beranda): the latest published research and the AI learning assistant: a button that opens it, or plain text
 * with "Segera hadir" in a build that does not offer it.
 *
 * Data: GET /research (newest first). The two reads that fail or are empty do not affect the assistant row, which is not data.
 *
 * @param {{ section: object, onAskAssistant?: () => void }} props
 */
export function ResearchCard({ section, onAskAssistant }) {
  const t = useT(DASHBOARD_MESSAGES);
  return (
    <Panel labelledBy="riset-title" busy={section.status === 'loading'}>
      <PanelHeader id="riset-title" title={t('research.title')} pillar="learn" pillarLabel="LEARN" action={<DashboardLink to="/app/research">{t('research.all')}</DashboardLink>} />
      <SectionView section={section} loadingLabel={t('research.loading')} emptyTitle={t('research.empty')} placeholderClass="min-h-[140px]" skeleton={{ shape: 'text', rows: 2 }}>
        {(research) => (
          <ul className="mo-rows mt-4">
            {research.map((item) => (
              <li key={item.id} className="border-b border-line py-3 first:pt-2">
                <DashboardLink to={`/app/research/${item.id}`} className="mo-link focus-ring flex min-h-11 items-center rounded-sm text-body text-ink"><span className="mo-link-text">{item.title}</span></DashboardLink>
                <p className="mt-1 text-label text-ink-2">{item.meta}</p>
              </li>
            ))}
          </ul>
        )}
      </SectionView>
      <div className="flex items-start justify-between gap-3 pt-4">
        <div className="min-w-0">
          <p className="text-body text-ink-2">{t('research.assistant')}</p>
          <p className="mt-1 text-label text-ink-3">{t('research.assistantText')}</p>
        </div>
        {onAskAssistant
          ? <span className="shrink-0"><Button variant="link" onClick={onAskAssistant}>{t('research.ask')}</Button></span>
          : <span className="shrink-0 rounded-badge bg-disabled px-3 py-1 text-label text-ink-2">{t('research.soon')}</span>}
      </div>
    </Panel>
  );
}
