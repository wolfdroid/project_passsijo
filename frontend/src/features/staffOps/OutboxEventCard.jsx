import { Button, StatusBadge, Timestamp } from '../../components/index.js';
import { OUTBOX_STATUS_WORDS, describeErrorCategory } from './staffOpsModel.js';

function Rows({ rows }) {
  return (
    <dl className="flex flex-col gap-1.5">
      {rows.map(([label, value]) => (
        <div key={label} className="flex min-w-0 flex-col sm:flex-row sm:gap-3">
          <dt className="shrink-0 text-caption text-ink-2 sm:w-40">{label}</dt>
          <dd className="min-w-0 break-words text-label text-ink">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The FULL facts of one outbox event, from the contract's fields only (no payload): the replay dialog shows them so the operator can check the exact job before confirming. Text of the server is drawn as plain text and may wrap anywhere. */
export function DetailList({ event }) {
  return (
    <Rows rows={[
      ['Jenis tugas', event.eventType],
      ['Terkait', `${event.aggregateType} ${event.aggregateKey}`],
      ['Kunci identitas', event.dedupeKey],
      ['Status', OUTBOX_STATUS_WORDS[event.status]],
      ['Percobaan', `${event.attemptCount} kali`],
      ['Alasan gagal', describeErrorCategory(event.lastErrorCode)],
      ['Gagal terakhir', <Timestamp key="last" value={event.lastAttemptAt} placeholder="Belum ada" />],
      ['Dibuat', <Timestamp key="created" value={event.createdAt} />],
    ]} />
  );
}

/**
 * One dead event as a card (FigCraft "Tugas #1042 · Gagal permanen"): the five facts an operator reads first (the kind of job, what it is about, why it failed, how many tries, when it last failed). The identity key and the creation time
 * are in the replay dialog. The replay button exists only when `canReplay`; otherwise the card says it is read only. The button names the event, so it can not be mistaken for another one.
 * @param {{ event: object, canReplay: boolean, disabled: boolean, onReplay: (event: object) => void }} props
 */
export function OutboxEventCard({ event, canReplay, disabled, onReplay }) {
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-card bg-panel p-5 shadow-card">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sub font-bold text-ink">Pekerjaan #{event.outboxEventId}</h3>
        <StatusBadge tone="turun">{OUTBOX_STATUS_WORDS[event.status]}</StatusBadge>
      </div>
      <Rows rows={[
        ['Jenis tugas', event.eventType],
        ['Terkait', `${event.aggregateType} ${event.aggregateKey}`],
        ['Alasan gagal', describeErrorCategory(event.lastErrorCode)],
        ['Percobaan', `${event.attemptCount} kali`],
        ['Gagal terakhir', <Timestamp key="last" value={event.lastAttemptAt} placeholder="Belum ada" />],
      ]} />
      {canReplay ? (
        <div><Button variant="secondary" disabled={disabled} onClick={() => onReplay(event)}>{`Kirim ulang #${event.outboxEventId}`}</Button></div>
      ) : (
        <p className="text-caption text-ink-2">Hanya baca: mengirim ulang memerlukan peran Operasi trading atau Admin.</p>
      )}
    </li>
  );
}
