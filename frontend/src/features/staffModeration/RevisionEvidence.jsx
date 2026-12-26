import { MaskedValue, StatusBadge, Timestamp } from '../../components/index.js';
import { ACTION_WORDS, DECIDER_WORDS, flagEvidence, reasonWord, reportStatusWord } from './staffModerationModel.js';

const NOTE = (n, what) => (n > 0 ? <p role="status" className="text-caption text-warning">{n} {what} tidak dapat dibaca dan tidak ditampilkan.</p> : null);

/**
 * The evidence of one revision, as the server lists it: the customers' reports (who, why, what they wrote), the automated flags (the phrase of OUR list that matched, never more of the text) and the decisions already made. The fields come
 * from lists that the OpenAPI types only as "object": an entry that could not be read was left out by the contract reader and is only COUNTED here, so the screen says something is missing instead of showing a half-read record.
 * What a reporter wrote and the reason of a decision are drawn as plain text.
 * @param {{ revision: { reports: object[], unreadableReports: number, flags: object[], unreadableFlags: number, actions: object[], unreadableActions: number } }} props
 */
export function RevisionEvidence({ revision }) {
  return (
    <>
      <section aria-labelledby="mod-reports" className="flex min-w-0 flex-col gap-3">
        <h2 id="mod-reports" className="text-section font-bold text-ink">Laporan pengguna ({revision.reports.length})</h2>
        {revision.reports.length === 0 ? <p className="text-body text-ink-2">Tidak ada laporan pada revisi ini.</p> : null}
        <ul className="flex flex-col gap-3">
          {revision.reports.map((report) => (
            <li key={report.reportId} className="flex min-w-0 flex-col gap-1.5 rounded-md border border-line bg-panel p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-label font-bold text-ink">Laporan #{report.reportId} · {reasonWord(report.reasonCode)}</p>
                <StatusBadge tone={report.status === 'OPEN' || report.status === 'REVIEWING' ? 'menunggu' : 'netral'}>{reportStatusWord(report.status)}</StatusBadge>
              </div>
              <p className="text-caption text-ink-2">Pelapor: {report.reporter ? <><MaskedValue value={report.reporter.username} kind="username" label={`nama pelapor ID ${report.reporter.userId}`} /> (ID {report.reporter.userId})</> : 'tidak tersedia'} · <Timestamp value={report.createdAt} /></p>
              {report.detail ? <p dir="auto" className="min-w-0 whitespace-pre-wrap break-words text-body text-ink">{report.detail}</p> : <p className="text-caption text-ink-2">Pelapor tidak menambahkan keterangan.</p>}
            </li>
          ))}
        </ul>
        {NOTE(revision.unreadableReports, 'laporan')}
      </section>
      <section aria-labelledby="mod-flags" className="flex min-w-0 flex-col gap-3">
        <h2 id="mod-flags" className="text-section font-bold text-ink">Tanda otomatis ({revision.flags.length})</h2>
        {revision.flags.length === 0 ? <p className="text-body text-ink-2">Tidak ada tanda dari penyaringan otomatis.</p> : null}
        <ul className="flex flex-col gap-3">
          {revision.flags.map((flag) => (
            <li key={flag.flagId} className="flex min-w-0 flex-col gap-1 rounded-md border border-line bg-panel p-4">
              <p className="text-label font-bold text-ink">{reasonWord(flag.reasonCode)} · {flag.detectorCode}{flag.score === null ? '' : ` · skor ${flag.score}`}</p>
              <p className="min-w-0 break-words text-caption text-ink-2">Bukti: {flagEvidence(flag.evidence)} · <Timestamp value={flag.detectedAt} /></p>
            </li>
          ))}
        </ul>
        {NOTE(revision.unreadableFlags, 'tanda')}
      </section>
      <section aria-labelledby="mod-actions" className="flex min-w-0 flex-col gap-3">
        <h2 id="mod-actions" className="text-section font-bold text-ink">Keputusan sebelumnya ({revision.actions.length})</h2>
        {revision.actions.length === 0 ? <p className="text-body text-ink-2">Belum ada keputusan pada revisi ini.</p> : null}
        <ul className="flex flex-col gap-3">
          {revision.actions.map((action) => (
            <li key={action.actionId} className="flex min-w-0 flex-col gap-1 rounded-md border border-line bg-panel p-4">
              <p className="text-label font-bold text-ink">{ACTION_WORDS[action.action].short} · {DECIDER_WORDS[action.actorType]}{action.moderatorUsername ? ` (${action.moderatorUsername})` : ''}</p>
              <p dir="auto" className="min-w-0 whitespace-pre-wrap break-words text-body text-ink">{action.reason}</p>
              <p className="text-caption text-ink-2"><Timestamp value={action.createdAt} />{action.reportId === null ? '' : ` · laporan #${action.reportId}`}</p>
            </li>
          ))}
        </ul>
        {NOTE(revision.unreadableActions, 'keputusan')}
      </section>
    </>
  );
}
