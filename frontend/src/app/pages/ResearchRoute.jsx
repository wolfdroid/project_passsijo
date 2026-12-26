import { Link, useSearchParams } from 'react-router';
import { ResearchLinkContext } from '../../features/research/researchLinks.js';
import { ResearchPage } from '../../features/research/ResearchPage.jsx';
import { useResearchList } from '../../features/research/useResearchList.js';
import { isAiEnabled } from '../../services/educationApi.js';
import { parseResearchFilters, researchFilterSearch } from '../../utils/researchFilters.js';

const renderLink = (props) => <Link {...props} />;

/**
 * Route element of /app/research (Batch 20b): "Riset" with the list of research the customer may read. The filters and the page are part of the address (`?type=EDUCATION&symbol=BNSA&page=2`), so a reload, the back button and a shared link give the
 * same list; changing one asks the server and nothing of the old page is kept, and a new filter starts at page 1. A value the contract does not have is ignored and said. The route guard has already decided that a signed-in customer is here; when the
 * session ends the layout, and with it every read, goes away. There is no sample data on this route in any mode (in mock mode the documents come from the mock API through the same service).
 */
export function ResearchRoute() {
  const [params, setParams] = useSearchParams();
  const filters = parseResearchFilters(params);
  const list = useResearchList(filters);
  return (
    <ResearchLinkContext.Provider value={renderLink}>
      <ResearchPage
        view={{ list, filters }}
        assistantReady={isAiEnabled()}
        onApplyFilters={({ documentType, symbol }) => setParams(researchFilterSearch({ documentType, symbol, page: 1 }))}
        onResetFilters={() => setParams({})}
        onPageChange={(page) => setParams(researchFilterSearch({ ...filters, page }))}
      />
    </ResearchLinkContext.Provider>
  );
}
