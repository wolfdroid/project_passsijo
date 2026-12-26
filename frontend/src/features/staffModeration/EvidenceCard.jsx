import { useT } from '../../i18n/index.js';
import { CARD, CardHead } from '../staff/StaffParts.jsx';
import { MODERATION_MESSAGES } from './messages.js';

/** One kind of evidence: its icon, its name with how many there are, and the entries (none: the heading says 0 and that is all). `unreadable` entries were left out by the contract reader and are only COUNTED here, so the screen says that something is missing. */
export function EvidenceCard({ id, icon, title, count, unreadable = 0, children }) {
  const t = useT(MODERATION_MESSAGES);
  return (
    <section aria-labelledby={id} className={`${CARD} flex flex-col gap-3`}>
      <CardHead icon={icon} tone={count > 0 ? 'calm' : 'quiet'} id={id} title={`${title} (${count})`} />
      {children}
      {unreadable > 0 ? <p role="status" className="text-caption text-warning">{t('ev.unreadable', { count: unreadable })}</p> : null}
    </section>
  );
}
