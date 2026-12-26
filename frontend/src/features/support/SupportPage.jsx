import { useT } from '../../i18n/index.js';
import { SUPPORT_MESSAGES } from './messages.js';
import { SupportCaseForm } from './SupportCaseForm.jsx';
import { SupportCaseList } from './SupportCaseList.jsx';

/**
 * The customer "Bantuan" page (FigCraft s45, "Bantuan · Desktop 1440"; Batch 19b): the title and one line under it, the list "Pertanyaan saya" on the left and the form "Kirim pertanyaan" (Batch 19c: it sends) on the right, side by side from 1024px
 * and one under the other below (the form after the list). The list is the real read of the customer's cases; the form sends a question (SupportCaseForm). The account picker of the design is NOT drawn: the contract
 * has no account on a case, so a picker would promise a choice the server does not take (decision D-S6). The simulation banner and the navigation come from the customer layout. It fetches nothing.
 *
 * @param {{ view: { list: object, create: object }, onPageChange: (page: number) => void }} props
 */
export function SupportPage({ view, onPageChange }) {
  const t = useT(SUPPORT_MESSAGES);
  return (
    <div className="flex flex-col gap-6">
      <header className="mt-2">
        <h1 className="text-page font-bold text-ink">{t('title')}</h1>
        <p className="mt-1 text-body text-ink-2">{t('lead')}</p>
      </header>
      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
        <SupportCaseList list={view.list} onPageChange={onPageChange} />
        <SupportCaseForm create={view.create} />
      </div>
    </div>
  );
}
