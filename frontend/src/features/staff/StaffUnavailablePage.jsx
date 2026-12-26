import { useT } from '../../i18n/index.js';
import { STAFF_MESSAGES } from './messages.js';
import { CARD, CardHead, PAGE, PageTop } from './StaffParts.jsx';

/** "Log Audit" (FigCraft s63): the server has no way to read the audit records from this console. The page says so plainly, shows no record, no filter and no action, and fetches nothing. */
export function StaffUnavailablePage() {
  const t = useT(STAFF_MESSAGES);
  return (
    <div className={PAGE}>
      <PageTop title={t('audit.title')} lead={t('audit.lead')} />
      <section aria-labelledby="belum-tersedia" className={`${CARD} flex max-w-2xl flex-col gap-3`}>
        <CardHead icon="receipt-long" tone="quiet" id="belum-tersedia" title={t('audit.heading')} />
        <p className="text-label font-bold text-ink-2">{t('unavailable')}</p>
        <p className="text-body text-ink-2">{t('audit.text')}</p>
      </section>
    </div>
  );
}
