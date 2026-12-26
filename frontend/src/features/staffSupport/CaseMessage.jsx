import { Icon, Timestamp } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { maskUsername } from '../../utils/credentialMask.js';
import { SUPPORT_MESSAGES } from './messages.js';

const KINDS = Object.freeze({
  internal: { icon: 'lock', frame: 'border-2 border-dashed border-warning bg-panel', words: 'text-warning' },
  customer: { icon: 'person', frame: 'bg-bg sm:mr-12', words: 'text-ink-2' },
  staff: { icon: 'support-agent', frame: 'bg-primary-soft sm:ml-12', words: 'text-primary-ink' },
});

/**
 * One message of a case, for STAFF. The three kinds are told apart IN WORDS (never by colour or side alone), and an INTERNAL note is boxed and labelled "Internal — Tidak terlihat oleh nasabah":
 *   - the customer's message ("Nasabah"),
 *   - a staff reply the customer can read ("Petugas · Terlihat oleh nasabah"),
 *   - an internal note (INTERNAL, whoever wrote it).
 * The text is drawn as TEXT (React escapes it; no HTML, no link is made of it), with its line breaks kept and long words broken so it can not widen the page.
 * The customer's user name is masked (it can be shown in the facts of the case); a colleague's is not.
 * @param {{ message: { messageId: number, authorType: string, authorUsername: string, visibility: string, body: string, createdAt: string } }} props
 */
export function CaseMessage({ message }) {
  const t = useT(SUPPORT_MESSAGES);
  const kind = message.visibility === 'INTERNAL' ? 'internal' : message.authorType === 'CUSTOMER' ? 'customer' : 'staff';
  const { icon, frame, words } = KINDS[kind];
  return (
    <li data-kind={kind} className={`flex min-w-0 flex-col gap-1.5 rounded-md p-4 ${frame}`}>
      <p className={`flex items-center gap-1.5 text-caption font-bold ${words}`}><Icon name={icon} size={16} />{t(`from.${kind}`)}</p>
      <p className="min-w-0 whitespace-pre-wrap break-words text-body text-ink">{message.body}</p>
      <p className="text-caption text-ink-2">{message.authorType === 'CUSTOMER' ? maskUsername(message.authorUsername) : message.authorUsername} · <Timestamp value={message.createdAt} /></p>
    </li>
  );
}
