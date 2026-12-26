import { Button, StatusBadge, Timestamp } from '../../components/index.js';
import { DECIDER_WORDS, durationWords, restrictionState, scopeWord } from './staffModerationModel.js';

const TH = 'px-3 py-2 text-left text-label font-bold text-ink-2';
const TD = 'min-w-0 px-3 py-3 align-top text-body text-ink';

/**
 * One restriction of a user as a row of the table (FigCraft "Pembatasan pengguna"): what it stops, from when until when, why, who decided it, whether it is active NOW (the server works that out) and, when it was revoked, when and why.
 * An active one has the way to revoke it (`onRevoke`) when the person may; the button names the exact restriction. Text of reasons is drawn as plain text. It draws what the server listed and sends nothing.
 * @param {{ restriction: object, onRevoke?: (restriction: object) => void, disabled?: boolean }} props
 */
function RestrictionRow({ restriction, onRevoke, disabled }) {
  const state = restrictionState(restriction);
  return (
    <tr className="border-b border-line last:border-b-0">
      <th scope="row" className={`${TD} font-normal`}>
        <span className="block break-words font-bold">Pembatasan #{restriction.restrictionId} · {scopeWord(restriction.scope)}</span>
        <span className="mt-0.5 block text-caption text-ink-2">Diputuskan oleh {DECIDER_WORDS[restriction.decidedBy]}{restriction.sourceActionId === null ? '' : ` (keputusan #${restriction.sourceActionId})`}</span>
      </th>
      <td className={TD}><Timestamp value={restriction.startsAt} /></td>
      <td className={TD}>{durationWords(restriction)}</td>
      <td className={TD}>
        <p dir="auto" className="min-w-0 whitespace-pre-wrap break-words">{restriction.reason}</p>
        {restriction.revokedAt !== null ? <p className="mt-1 min-w-0 break-words text-caption text-ink-2">Dicabut <Timestamp value={restriction.revokedAt} />{restriction.revokeReason ? `: ${restriction.revokeReason}` : '.'}</p> : null}
      </td>
      <td className={TD}><StatusBadge tone={restriction.active ? 'menunggu' : 'netral'}>{state}</StatusBadge></td>
      <td className={TD}>
        {restriction.active && onRevoke ? (
          <Button variant="secondary" onClick={() => onRevoke(restriction)} disabled={disabled}>Cabut pembatasan #{restriction.restrictionId}…</Button>
        ) : <span className="sr-only">Tidak ada aksi</span>}
      </td>
    </tr>
  );
}

/**
 * The restrictions of a user as a table (columns: cakupan, mulai, berakhir, alasan, status, aksi). It keeps a readable width inside a labelled region that scrolls sideways by keyboard when the screen is narrower, so no column is squeezed
 * and the page itself never scrolls sideways. The region is `relative`, so screen-reader-only text inside it cannot leave it.
 * @param {{ restrictions: object[], onRevoke?: (restriction: object) => void, disabled?: boolean }} props
 */
export function RestrictionTable({ restrictions, onRevoke, disabled = false }) {
  return (
    <div role="region" aria-label="Tabel pembatasan (dapat digulir)" tabIndex={0} className="focus-ring relative overflow-x-auto rounded-card bg-panel shadow-card">
      <table className="w-full min-w-[820px] border-collapse text-left">
        <caption className="sr-only">Pembatasan pengguna ini, dengan cakupan, waktu, alasan, status, dan aksi.</caption>
        <thead>
          <tr className="border-b border-line">
            <th scope="col" className={TH}>Cakupan</th>
            <th scope="col" className={TH}>Mulai</th>
            <th scope="col" className={TH}>Berakhir</th>
            <th scope="col" className={TH}>Alasan</th>
            <th scope="col" className={TH}>Status</th>
            <th scope="col" className={TH}>Aksi</th>
          </tr>
        </thead>
        <tbody>
          {restrictions.map((restriction) => <RestrictionRow key={restriction.restrictionId} restriction={restriction} onRevoke={onRevoke} disabled={disabled} />)}
        </tbody>
      </table>
    </div>
  );
}
