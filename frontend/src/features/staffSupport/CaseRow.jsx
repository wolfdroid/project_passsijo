import { StatusBadge, Timestamp } from '../../components/index.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { maskUsername } from '../../utils/credentialMask.js';
import { CATEGORY_WORDS, PRIORITY_WORDS, STATUS_TONES, STATUS_WORDS } from './staffSupportModel.js';

/**
 * One case of the queue (FigCraft "Dukungan · Antrean"): the subject first, then who opened it and the number (the number is the link to THIS case, by its own id), the category and priority, the status, the answer deadline the server reports and who has it. No message
 * text, no internal note: the list has none.
 */
export function CaseRow({ supportCase }) {
  return (
    <li className="flex min-w-0 flex-col gap-2 rounded-card bg-panel p-5 shadow-card">
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
        <p className="min-w-0 flex-1 break-words text-body font-bold text-ink">{supportCase.subject}</p>
        <StatusBadge tone={STATUS_TONES[supportCase.status]}>{STATUS_WORDS[supportCase.status]}</StatusBadge>
      </div>
      <p className="min-w-0 break-words text-label text-ink-2"><span>{maskUsername(supportCase.customer.username)}</span> · <StaffLink to={`/staff/dukungan/${supportCase.caseId}`}>{`Kasus ${supportCase.caseNumber}`}<span aria-hidden="true" className="ml-1.5">→</span></StaffLink></p>
      <p className="text-caption text-ink-2">{CATEGORY_WORDS[supportCase.category]} · Prioritas {PRIORITY_WORDS[supportCase.priority]}</p>
      <p className="text-caption text-ink-2">Batas balasan pertama <Timestamp value={supportCase.firstResponseDueAt} placeholder="tidak ditetapkan" />. {supportCase.assignedTo ? `Ditugaskan kepada ${supportCase.assignedTo.username}.` : 'Belum ada petugas.'}</p>
    </li>
  );
}
