import { Timestamp } from '../../components/index.js';
import { maskUsername } from '../../utils/credentialMask.js';
import { INTERNAL_LABEL } from './staffSupportModel.js';

/**
 * One message of a case, for STAFF. The three kinds are told apart IN WORDS (never by colour alone), and an INTERNAL note is boxed and labelled "Internal — Tidak terlihat oleh nasabah":
 *   - the customer's message ("Nasabah"),
 *   - a staff reply the customer can read ("Petugas · Terlihat oleh nasabah"),
 *   - an internal note (INTERNAL, whoever wrote it).
 * The text is drawn as TEXT (React escapes it; no HTML, no link is made of it), with its line breaks kept and long words broken so it can not widen the page.
 * The customer's user name is masked (it can be shown in the facts of the case); a colleague's is not.
 * @param {{ message: { messageId: number, authorType: string, authorUsername: string, visibility: string, body: string, createdAt: string } }} props
 */
export function CaseMessage({ message }) {
  const internal = message.visibility === 'INTERNAL';
  const fromCustomer = message.authorType === 'CUSTOMER' && !internal;
  const label = internal ? INTERNAL_LABEL : fromCustomer ? 'Nasabah' : 'Petugas · Terlihat oleh nasabah';
  const frame = internal ? 'border-2 border-dashed border-warning bg-warning-soft' : fromCustomer ? 'bg-bg' : 'border border-line bg-panel';
  return (
    <li data-kind={internal ? 'internal' : fromCustomer ? 'customer' : 'staff'} className={`flex min-w-0 flex-col gap-1.5 rounded-md p-4 ${frame}`}>
      <p className={`text-caption font-bold ${internal ? 'text-warning' : 'text-ink-2'}`}>{label}</p>
      <p className="text-caption text-ink-2">{message.authorType === 'CUSTOMER' ? maskUsername(message.authorUsername) : message.authorUsername} · <Timestamp value={message.createdAt} /></p>
      <p className="min-w-0 whitespace-pre-wrap break-words text-body text-ink">{message.body}</p>
    </li>
  );
}
