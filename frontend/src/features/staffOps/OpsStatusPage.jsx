import { Button, ErrorState, LoadingState, StaleNotice, StatusBadge, Timestamp } from '../../components/index.js';
import { ATTENTION_WORDS } from '../../utils/staffContract.js';
import { describeStaffReadError } from '../staff/staffModel.js';
import { OpsRoleLine } from './OpsRoleLine.jsx';
import { describeAge } from './staffOpsModel.js';

export const STATUS_HEADING_ID = 'staff-status-heading';

function Fact({ label, value }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption text-ink-2">{label}</dt>
      <dd className="min-w-0 break-words text-body font-bold text-ink">{value}</dd>
    </div>
  );
}

function Group({ title, badge = null, children }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-card bg-panel p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sub font-bold text-ink">{title}</h3>
        {badge}
      </div>
      <dl className="grid gap-3 sm:grid-cols-2">{children}</dl>
    </section>
  );
}

const age = (seconds) => describeAge(seconds) ?? 'Tidak ada';

/**
 * Status layanan (FigCraft s75): the numbers the server reports, as it reports them, with the time of the answer and a manual refresh. NOTHING is computed, graded or concluded here: the page says what needs attention only with the
 * codes the server lists (a code this app does not know is shown as plain text, with no meaning guessed), and a figure is drawn only when the answer has it. No polling.
 * `roleText` is the sentence of what this session may do (describeOpsRole); `onShowFailed` (only when the user may read the failed jobs) moves to that list. The visible title is the one of the Staff header, so the h1 keeps its words for assistive
 * technology and for the focus after a navigation without drawing the title twice.
 * @param {{ read: { status: string, data: object | null, error: any, retry: () => void, refreshing: boolean, retrying: boolean, stale: boolean }, roleText?: string, onShowFailed?: () => void, children?: import('react').ReactNode }} props
 */
export function OpsStatusPage({ read, roleText, onShowFailed, children }) {
  const data = read.data;
  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 id={STATUS_HEADING_ID} tabIndex={-1} className="sr-only focus:outline-none">Status layanan</h1>
          <p className="text-body text-ink-2">Antrean, penyelesaian, order yang belum pasti, dan koneksi database.</p>
        </div>
        {read.status === 'ready' ? <Button variant="secondary" onClick={read.retry} loading={read.refreshing} loadingLabel="Memuat ulang…">Muat ulang</Button> : null}
      </div>
      {roleText ? <OpsRoleLine text={roleText} /> : null}
      {read.status === 'loading' ? <LoadingState label="Memuat status layanan…" shape="facts" /> : null}
      {read.status === 'error' ? <ErrorState title="Status layanan tidak dapat dimuat" message={describeStaffReadError(read.error)} requestId={read.error?.requestId ?? null} onRetry={read.retry} retrying={read.retrying} /> : null}
      {read.status === 'ready' ? (
        <>
          {read.stale ? <StaleNotice asOf={data.asOf} message="Pembaruan terakhir gagal. Angka di bawah mungkin sudah berubah." onRefresh={read.retry} refreshing={read.refreshing} /> : null}
          <p className="text-label text-ink-2">Data per <Timestamp value={data.asOf} withSeconds />. Halaman ini tidak memperbarui dirinya sendiri: gunakan Muat ulang.</p>
          <section aria-label="Perlu perhatian" role="status" className={`rounded-md px-4 py-3 text-label ${data.attention.length + data.unknownAttention.length > 0 ? 'bg-warning-soft text-warning' : 'bg-bg text-ink-2'}`}>
            {data.attention.length + data.unknownAttention.length === 0 ? (
              <p>Server tidak melaporkan hal yang perlu perhatian.</p>
            ) : (
              <>
                <p className="font-bold">Perlu perhatian menurut server:</p>
                <ul className="mt-1 list-disc pl-5">
                  {data.attention.map((code) => <li key={code}>{ATTENTION_WORDS[code]}</li>)}
                  {data.unknownAttention.map((code) => <li key={code}>Kode yang belum dikenal aplikasi ini: {code}</li>)}
                </ul>
                {onShowFailed && data.outbox.dead > 0 ? <div className="mt-1"><Button variant="link" onClick={onShowFailed}>Lihat tugas yang gagal</Button></div> : null}
              </>
            )}
          </section>
          <div className="grid gap-4 xl:grid-cols-2">
            <Group title="Antrean kirim">
              <Fact label="Menunggu diproses" value={data.outbox.due} />
              <Fact label="Tertua menunggu" value={age(data.outbox.oldestDueAgeSeconds)} />
              <Fact label="Waktu proses habis" value={data.outbox.expiredClaims} />
              <Fact label="Gagal permanen" value={data.outbox.dead} />
            </Group>
            <Group title="Penyelesaian">
              <Fact label="Terlambat" value={data.settlements.overdue} />
              <Fact label="Tertua terlambat" value={age(data.settlements.oldestDueAgeSeconds)} />
            </Group>
            <Group title="Order yang belum pasti">
              <Fact label="Jumlah" value={data.unknownOrders.count} />
              <Fact label="Tertua" value={age(data.unknownOrders.oldestAgeSeconds)} />
            </Group>
            <Group title="Data pasar">
              <Fact label="Harga terbaru" value={<Timestamp value={data.market.newestQuoteAt} placeholder="Tidak ada" withSeconds />} />
              <Fact label="Umur harga terbaru" value={age(data.market.newestQuoteAgeSeconds)} />
            </Group>
            <Group title="Pemeriksaan data" badge={<StatusBadge tone={data.validation.violations === 0 ? 'aktif' : 'turun'}>{data.validation.violations === 0 ? 'Lolos' : 'Ada pelanggaran'}</StatusBadge>}>
              <Fact label="Pelanggaran" value={data.validation.violations} />
            </Group>
            <Group title="Koneksi database">
              <Fact label="Terbuka" value={data.databasePool.open} />
              <Fact label="Dipakai" value={data.databasePool.inUse} />
              <Fact label="Maksimum" value={data.databasePool.max} />
            </Group>
          </div>
          {data.attentionAfterSeconds === null ? null : <p className="text-caption text-ink-2">Server menandai antrean sebagai tertunda setelah {data.attentionAfterSeconds} detik.</p>}
        </>
      ) : null}
      {children}
    </div>
  );
}
