import { Button, Icon, StatusBadge, Timestamp } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatInstant } from '../../utils/dates.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { CARD, CardHead, FactRows, PAGE, PageTop, ReadState, RoleLine } from '../staff/StaffParts.jsx';
import { formatCount } from '../staff/staffModel.js';
import { OPS_MESSAGES } from './messages.js';
import { describeAge } from './staffOpsModel.js';

export const STATUS_HEADING_ID = 'staff-status-heading';

function Group({ icon, title, badge = null, rows }) {
  return (
    <section className={`${CARD} flex flex-col gap-2`}>
      <CardHead icon={icon} title={title} level="h3">{badge}</CardHead>
      <FactRows rows={rows} />
    </section>
  );
}

/** What needs attention, with the codes the server lists: a code this app does not know is shown as plain text, with no meaning guessed. */
function Attention({ data, onShowFailed }) {
  const t = useT(OPS_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  const urgent = data.attention.length + data.unknownAttention.length > 0;
  return (
    <section aria-label={t('status.attention')} role="status" className={`flex items-start gap-3 rounded-md px-4 py-3 text-label ${urgent ? 'bg-warning-soft text-warning' : 'bg-panel text-ink-2'}`}>
      <Icon name={urgent ? 'warning' : 'check-circle'} size={20} />
      {urgent ? (
        <div className="min-w-0 flex-1">
          <p className="font-bold">{t('status.some')}</p>
          <ul className="list-disc pl-5">
            {data.attention.map((code) => <li key={code}>{shared(`attention.${code}`)}</li>)}
            {data.unknownAttention.map((code) => <li key={code} className="break-words">{t('status.unknown', { code })}</li>)}
          </ul>
          {onShowFailed && data.outbox.dead > 0 ? <Button variant="link" onClick={onShowFailed}>{t('status.showFailed')}</Button> : null}
        </div>
      ) : <p className="min-w-0">{t('status.none')}</p>}
    </section>
  );
}

/**
 * Status layanan (FigCraft s75): the numbers the server reports, as it reports them, with the time of the answer and a manual refresh. NOTHING is computed, graded or concluded here, and a figure is drawn only when the answer has it. No polling.
 * `roleText` is the sentence of what this session may do (describeOpsRole); `onShowFailed` (only when the user may read the failed jobs) moves to that list.
 * @param {{ read: { status: string, data: object | null, error: any, retry: () => void, refreshing: boolean, retrying: boolean, stale: boolean }, roleText?: string, onShowFailed?: () => void, children?: import('react').ReactNode }} props
 */
export function OpsStatusPage({ read, roleText, onShowFailed, children }) {
  const t = useT(OPS_MESSAGES);
  const language = useLanguage();
  const data = read.data;
  const ready = read.status === 'ready';
  const count = (value) => formatCount(value, language);
  const age = (seconds) => describeAge(seconds, language) ?? t('none');
  return (
    <div className={PAGE}>
      <PageTop headingId={STATUS_HEADING_ID} title={t('status.title')} lead={ready ? t('status.asOf', { at: formatInstant(data.asOf, { withSeconds: true, language }) }) : t('status.lead')} read={ready ? read : null} />
      {roleText ? <RoleLine area="ops">{roleText}</RoleLine> : null}
      <ReadState read={read} loadingLabel={t('status.loading')} title={t('status.error')} shape="facts" asOf={data?.asOf} />
      {ready ? (
        <>
          <Attention data={data} onShowFailed={onShowFailed} />
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
            <Group icon="inbox" title={t('group.outbox')} rows={[
              { label: t('fact.due'), value: count(data.outbox.due) },
              { label: t('fact.oldestDue'), value: age(data.outbox.oldestDueAgeSeconds) },
              { label: t('fact.expired'), value: count(data.outbox.expiredClaims) },
              { label: t('fact.dead'), value: count(data.outbox.dead) },
            ]} />
            <Group icon="check-circle" title={t('group.settlements')} rows={[
              { label: t('fact.overdue'), value: count(data.settlements.overdue) },
              { label: t('fact.oldestOverdue'), value: age(data.settlements.oldestDueAgeSeconds) },
            ]} />
            <Group icon="help" title={t('group.orders')} rows={[
              { label: t('fact.count'), value: count(data.unknownOrders.count) },
              { label: t('fact.oldest'), value: age(data.unknownOrders.oldestAgeSeconds) },
            ]} />
            <Group icon="trending-up" title={t('group.market')} rows={[
              { label: t('fact.quote'), value: <Timestamp value={data.market.newestQuoteAt} placeholder={t('none')} withSeconds /> },
              { label: t('fact.quoteAge'), value: age(data.market.newestQuoteAgeSeconds) },
            ]} />
            <Group icon="description" title={t('group.validation')} badge={<StatusBadge tone={data.validation.violations === 0 ? 'aktif' : 'turun'}>{t(data.validation.violations === 0 ? 'validation.ok' : 'validation.bad')}</StatusBadge>} rows={[{ label: t('fact.violations'), value: count(data.validation.violations) }]} />
            <Group icon="database" title={t('group.pool')} rows={[
              { label: t('fact.open'), value: count(data.databasePool.open) },
              { label: t('fact.inUse'), value: count(data.databasePool.inUse) },
              { label: t('fact.max'), value: count(data.databasePool.max) },
            ]} />
          </div>
          {data.attentionAfterSeconds === null ? null : <p className="text-caption text-ink-2">{t('status.after', { seconds: count(data.attentionAfterSeconds) })}</p>}
        </>
      ) : null}
      {children}
    </div>
  );
}
