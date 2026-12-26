import { useT } from '../../i18n/index.js';
import { SUPPORT_MESSAGES } from './messages.js';
import { SupportCard } from './SupportCard.jsx';
import { SupportMessage } from './SupportMessage.jsx';

/**
 * The message history of one case (DERIVED, Batch 19b; "SupportThread" of the batch plan): the messages oldest first, as the server gives them, and in words what can not be done here. It draws the messages only: the reply form (Batch 19c) is its own card under it, and for a finished case the line under the list says what the server says (a finished case takes no more replies).
 *
 * @param {{ messages: ReturnType<typeof import('./supportModel.js').describeMessages>, ongoing: boolean }} props
 */
export function SupportThread({ messages, ongoing }) {
  const t = useT(SUPPORT_MESSAGES);
  return (
    <SupportCard labelledBy="percakapan-title" className="flex flex-col gap-4">
      <h2 id="percakapan-title" className="text-section text-ink">{t('thread.title')}</h2>
      {messages.length === 0 ? (
        <p className="text-body text-ink-2">{t('thread.none')}</p>
      ) : (
        <ol aria-label={t('thread.list')} className="flex flex-col gap-3">
          {messages.map((message) => <SupportMessage key={message.id} message={message} />)}
        </ol>
      )}
      {ongoing ? null : <p className="rounded-md bg-disabled px-4 py-3 text-label text-ink">{t('thread.closed')}</p>}
    </SupportCard>
  );
}
