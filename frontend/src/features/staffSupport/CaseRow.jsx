import { Icon, StatusBadge } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { maskUsername } from '../../utils/credentialMask.js';
import { formatInstant } from '../../utils/dates.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { ListCard } from '../staff/StaffParts.jsx';
import { SUPPORT_MESSAGES } from './messages.js';
import { CATEGORY_ICONS, isPressing, priorityWord, STATUS_TONES } from './staffSupportModel.js';

/**
 * One case of the queue (FigCraft "Dukungan · Antrean"): the subject first with its status, then who opened it, the category and priority, the answer deadline the server reports and who has it, and the link to THIS case (its number, by its own
 * id). No message text, no internal note: the list has none.
 */
export function CaseRow({ supportCase }) {
  const t = useT(SUPPORT_MESSAGES);
  const language = useLanguage();
  const due = supportCase.firstResponseDueAt;
  return (
    <ListCard
      icon={CATEGORY_ICONS[supportCase.category]}
      tone={isPressing(supportCase.priority) ? 'attention' : 'calm'}
      title={<span className="line-clamp-2">{supportCase.subject}</span>}
      badge={<StatusBadge tone={STATUS_TONES[supportCase.status]}>{t(`status.${supportCase.status}`)}</StatusBadge>}
      meta={[
        { icon: 'priority-high', label: t('priority'), value: t('priority.of', { priority: priorityWord(supportCase.priority, language) }) },
        { icon: 'category', label: t('category'), value: t(`category.${supportCase.category}`) },
        { icon: 'person', label: t('customer'), value: maskUsername(supportCase.customer.username) },
        due === null ? null : { icon: 'schedule', label: t('due'), value: t('dueAt', { at: formatInstant(due, { language }) }) },
        supportCase.assignedTo ? { icon: 'support-agent', label: t('agent'), value: t('assignedTo', { name: supportCase.assignedTo.username }) } : null,
      ]}
    >
      <div><StaffLink to={`/staff/dukungan/${supportCase.caseId}`}>{t('case', { number: supportCase.caseNumber })}<Icon name="arrow-forward" size={18} className="ml-1.5" /></StaffLink></div>
    </ListCard>
  );
}
