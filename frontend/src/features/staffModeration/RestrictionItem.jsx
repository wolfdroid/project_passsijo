import { Button, StatusBadge, Timestamp } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatInstant } from '../../utils/dates.js';
import { MODERATION_MESSAGES } from './messages.js';
import { durationWords, restrictionState, scopeWord } from './staffModerationModel.js';

const TD = 'min-w-0 px-3 py-3 align-top text-label text-ink';
const COLUMNS = ['scope', 'start', 'end', 'reason', 'state', 'actions'];

/**
 * One restriction of a user as a row of the table (FigCraft "Pembatasan pengguna"): what it stops, from when until when, why, who decided it, whether it is active NOW (the server works that out) and, when it was revoked, when and why.
 * An active one has the way to revoke it (`onRevoke`) when the person may; the button names the exact restriction. Text of reasons is drawn as plain text. It draws what the server listed and sends nothing.
 * @param {{ restriction: object, onRevoke?: (restriction: object) => void, disabled?: boolean }} props
 */
function RestrictionRow({ restriction, onRevoke, disabled }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  const id = restriction.restrictionId;
  return (
    <tr className="border-b border-line last:border-b-0">
      <th scope="row" className={`${TD} text-left font-normal`}>
        <span className="block break-words font-bold">{t('res.one', { id, scope: scopeWord(restriction.scope, language) })}</span>
        <span className="mt-0.5 block text-caption text-ink-2">{t('res.decidedBy', { who: t(`decider.${restriction.decidedBy}`) })}{restriction.sourceActionId === null ? '' : ` ${t('res.decision', { id: restriction.sourceActionId })}`}</span>
      </th>
      <td className={TD}><Timestamp value={restriction.startsAt} /></td>
      <td className={TD}>{durationWords(restriction, language)}</td>
      <td className={TD}>
        <p dir="auto" className="min-w-0 whitespace-pre-wrap break-words">{restriction.reason}</p>
        {restriction.revokedAt !== null ? <p className="mt-1 min-w-0 break-words text-caption text-ink-2">{t('res.revokedAt', { at: formatInstant(restriction.revokedAt, { language }) })}{restriction.revokeReason ? `: ${restriction.revokeReason}` : '.'}</p> : null}
      </td>
      <td className={TD}><StatusBadge tone={restriction.active ? 'menunggu' : 'netral'}>{t(`state.${restrictionState(restriction)}`)}</StatusBadge></td>
      <td className={TD}>
        {restriction.active && onRevoke ? <Button variant="secondary" className="min-w-60" onClick={() => onRevoke(restriction)} disabled={disabled}>{t('res.revoke', { id })}</Button> : <span className="sr-only">{t('res.noAction')}</span>}
      </td>
    </tr>
  );
}

/**
 * The restrictions of a user as a table. It keeps a readable width inside a labelled region that scrolls sideways by keyboard when the screen is narrower, so no column is squeezed
 * and the page itself never scrolls sideways. The region is `relative`, so screen-reader-only text inside it cannot leave it.
 * @param {{ restrictions: object[], onRevoke?: (restriction: object) => void, disabled?: boolean }} props
 */
export function RestrictionTable({ restrictions, onRevoke, disabled = false }) {
  const t = useT(MODERATION_MESSAGES);
  return (
    <div role="region" aria-label={t('res.region')} tabIndex={0} className="focus-ring relative overflow-x-auto rounded-card bg-panel shadow-card">
      <table className="w-full min-w-[820px] border-collapse text-left">
        <caption className="sr-only">{t('res.caption')}</caption>
        <thead>
          <tr className="border-b border-line">{COLUMNS.map((column) => <th key={column} scope="col" className="px-3 py-2 text-left text-label font-normal text-ink-2">{t(`res.${column}`)}</th>)}</tr>
        </thead>
        <tbody>{restrictions.map((restriction) => <RestrictionRow key={restriction.restrictionId} restriction={restriction} onRevoke={onRevoke} disabled={disabled} />)}</tbody>
      </table>
    </div>
  );
}
