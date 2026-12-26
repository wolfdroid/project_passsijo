import { useT } from '../../i18n/index.js';
import { PAGE, PageTop, ReadState, RoleLine } from '../staff/StaffParts.jsx';
import { OPS_MESSAGES } from './messages.js';
import { ServiceControlCard } from './ServiceControlCard.jsx';
import { ServiceChangeNotice } from './WriteNotice.jsx';

export const CONTROLS_HEADING_ID = 'staff-controls-heading';

/**
 * Kontrol simulasi (FigCraft s60-s62), drawn from what it is given: the six switches that the server reports, the result of the last write, and a manual refresh. A card has a button only for a service the user may switch. Nothing is
 * fetched here and nothing is sent: the buttons call `onSwitch` and `onRefresh`. `roleText` is the sentence of what this session may do (describeOpsRole).
 *
 * @param {{ roleText?: string, read: { status: string, data: any[] | null, error: any, retry: () => void, refreshing: boolean, retrying: boolean, stale: boolean }, canSwitch: (serviceCode: string) => boolean, writing: boolean, notice: object | null, onSwitch: Function, onDismissNotice: () => void }} props
 */
export function ServiceControlsPage({ roleText, read, canSwitch, writing, notice, onSwitch, onDismissNotice }) {
  const t = useT(OPS_MESSAGES);
  const ready = read.status === 'ready';
  return (
    <div className={PAGE}>
      <PageTop headingId={CONTROLS_HEADING_ID} title={t('controls.title')} lead={t('controls.lead')} read={ready ? read : null} />
      {roleText ? <RoleLine area="ops">{roleText}</RoleLine> : null}
      <ServiceChangeNotice notice={notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={onDismissNotice} />
      <ReadState read={read} loadingLabel={t('controls.loading')} title={t('controls.error')} />
      {ready ? (
        <ul aria-label={t('controls.list')} className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {read.data.map((control) => <ServiceControlCard key={control.serviceCode} control={control} canSwitch={canSwitch(control.serviceCode)} disabled={writing} onSwitch={onSwitch} />)}
        </ul>
      ) : null}
    </div>
  );
}
