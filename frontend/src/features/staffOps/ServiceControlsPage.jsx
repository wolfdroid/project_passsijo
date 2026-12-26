import { Button, ErrorState, LoadingState, StaleNotice } from '../../components/index.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { OpsRoleLine } from './OpsRoleLine.jsx';
import { ServiceControlCard } from './ServiceControlCard.jsx';
import { ServiceChangeNotice } from './WriteNotice.jsx';

export const CONTROLS_HEADING_ID = 'staff-controls-heading';

/**
 * Kontrol simulasi (FigCraft s60-s62), drawn from what it is given: the six switches that the server reports, the result of the last write, and a manual refresh. A card has a button only for a service the user may switch. Nothing is
 * fetched here and nothing is sent: the buttons call `onSwitch` and `onRefresh`.
 *
 * `roleText` is the sentence of what this session may do (describeOpsRole). The visible title is the one of the Staff header, so the h1 keeps its words for assistive technology and for the focus after a navigation without drawing the title twice.
 *
 * @param {{ roleText?: string, read: { status: string, data: any[] | null, error: any, retry: () => void, refreshing: boolean, retrying: boolean, stale: boolean }, canSwitch: (serviceCode: string) => boolean, writing: boolean, notice: object | null, onSwitch: Function, onDismissNotice: () => void }} props
 */
export function ServiceControlsPage({ roleText, read, canSwitch, writing, notice, onSwitch, onDismissNotice }) {
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id={CONTROLS_HEADING_ID} tabIndex={-1} className="sr-only focus:outline-none">Kontrol simulasi</h1>
          <p className="text-body text-ink-2">Saklar layanan simulasi. Setiap perubahan memerlukan alasan dan dicatat oleh server.</p>
        </div>
        {read.status === 'ready' ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      {roleText ? <OpsRoleLine text={roleText} /> : null}
      <ServiceChangeNotice notice={notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={onDismissNotice} />
      {read.status === 'loading' ? <LoadingState label="Memuat saklar layanan…" shape="text" rows={4} /> : null}
      {read.status === 'error' ? <ErrorState title="Saklar layanan tidak dapat dimuat" message={describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
      {read.status === 'ready' ? (
        <>
          {read.stale ? <StaleNotice message="Pembaruan terakhir gagal. Saklar di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
          <ul aria-label="Saklar layanan" className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {read.data.map((control) => (
              <ServiceControlCard key={control.serviceCode} control={control} canSwitch={canSwitch(control.serviceCode)} disabled={writing} onSwitch={onSwitch} />
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
