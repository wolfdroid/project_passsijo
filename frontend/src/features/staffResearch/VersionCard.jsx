import { Button, StatusBadge, Timestamp } from '../../components/index.js';
import { workflowStepsFor } from '../../utils/staffResearchPermissions.js';
import { canEditVersion } from '../../utils/staffResearchPermissions.js';
import { VersionFilePanel } from './VersionFilePanel.jsx';
import { ACTION_WORDS, EVENT_WORDS, ROLE_WORDS, VERSION_STATUS_TONES, WHY_WORDS, stageGuideOf, versionStatusWord } from './staffResearchModel.js';

/**
 * One version of a document, as the server lists it: its state, the PDF and its scan state, the authors, the trading ideas (read only: this app does not edit them), the workflow history with who did each step, and the steps this person can take NOW.
 * A step that exists but is not available says why (four eyes, a file that is not CLEAN, a schedule); the server stays the judge. Nothing is sent from here: the buttons call the functions the page gives.
 * @param {{ version: object, user: object | null, now?: number, onStep: (action: string) => void, onEdit: () => void, onDownload: () => void, onCheckFile: () => void, downloading: boolean, checking: boolean, checked: object | null, disabled: boolean }} props
 */
export function VersionCard({ version, user, now, onStep, onEdit, onDownload, onCheckFile, downloading, checking, checked, disabled }) {
  const steps = workflowStepsFor(version, user, now);
  const file = checked ?? version.file;
  const next = stageGuideOf(version, user, { steps })?.next ?? null;
  return (
    <li className="flex min-w-0 flex-col gap-4 rounded-card bg-panel p-5 shadow-card" aria-label={`Versi ${version.versionNo}`}>
      <div className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-section font-bold text-ink">Versi {version.versionNo}</h3>
          <StatusBadge tone={VERSION_STATUS_TONES[version.status] ?? 'netral'}>{versionStatusWord(version.status)}</StatusBadge>
        </div>
        <p className="min-w-0 break-words text-caption text-ink-2">
          Dibuat <Timestamp value={version.createdAt} />{version.reportingPeriod ? ` · periode ${version.reportingPeriod}` : ''}
          {version.publishedAt ? <> · terbit <Timestamp value={version.publishedAt} /></> : null}
          {version.scheduledPublishAt ? <> · dijadwalkan terbit <Timestamp value={version.scheduledPublishAt} /></> : null}
        </p>
        {next ? <p className="min-w-0 break-words text-label text-ink"><span className="font-bold">Berikutnya: </span>{next}</p> : null}
      </div>
      <VersionFilePanel version={version} file={file} checkedResult={checked?.scan?.result ?? null} onCheck={onCheckFile} onDownload={onDownload} checking={checking} downloading={downloading} disabled={disabled} />
      <div className="grid items-start gap-4 xl:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1">
          <p className="text-caption font-bold text-ink-2">Penulis</p>
          <ul className="flex flex-col gap-1">
            {version.authors.map((author) => <li key={author.authorId} className="min-w-0 break-words text-label text-ink">{author.displayName} · {ROLE_WORDS[author.role]}<span className="block text-caption text-ink-2">Benturan kepentingan: {author.conflictDisclosure}</span></li>)}
          </ul>
        </div>
        {version.tradingIdeas.length > 0 ? (
          <div className="flex min-w-0 flex-col gap-1">
            <p className="text-caption font-bold text-ink-2">Ide trading (hanya baca)</p>
            <p className="text-caption text-ink-2">Tidak diubah di aplikasi ini; tampil apa adanya dari server.</p>
            <ul className="flex flex-col gap-1">{version.tradingIdeas.map((idea) => <li key={idea.symbol} className="min-w-0 break-words text-label text-ink">{idea.symbol} · {idea.direction === 'BUY' ? 'Beli' : 'Jual'} · {idea.investmentHorizon}</li>)}</ul>
          </div>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-1">
        <p className="text-caption font-bold text-ink-2">Riwayat</p>
        <ul className="flex flex-col gap-1">
          {version.events.map((event, index) => (
            <li key={`${event.eventType}-${index}`} className="min-w-0 break-words text-caption text-ink-2">
              {EVENT_WORDS[event.eventType]} oleh {event.actorUsername} (ID {event.actorUserId}) · <Timestamp value={event.occurredAt} />{event.reason ? `: ${event.reason}` : ''}
            </li>
          ))}
        </ul>
      </div>
      {steps.length > 0 || canEditVersion(version) ? (
        <div className="flex min-w-0 flex-col gap-2 border-t border-line pt-3">
          <div className="flex flex-wrap gap-2">
            {canEditVersion(version) ? <Button variant="secondary" onClick={onEdit} disabled={disabled}>Ubah versi {version.versionNo}</Button> : null}
            {steps.filter((step) => step.available).map((step) => <Button key={step.action} variant={step.action === 'withdraw' ? 'secondary' : 'primary'} onClick={() => onStep(step.action)} disabled={disabled}>{ACTION_WORDS[step.action].label}…</Button>)}
          </div>
          {steps.filter((step) => !step.available).map((step) => <p key={step.action} className="min-w-0 break-words text-caption text-ink-2">{ACTION_WORDS[step.action].label} tidak tersedia: {WHY_WORDS[step.why]}</p>)}
        </div>
      ) : null}
    </li>
  );
}
