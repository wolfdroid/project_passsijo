import { useT } from '../../i18n/index.js';
import { MODERATION_MESSAGES } from './messages.js';
import { countInvisibleCharacters } from './staffModerationModel.js';

/**
 * One field of what a customer wrote, drawn as TEXT (React escapes it; no HTML and no link is made of it), with its line breaks kept, long words broken so they can not widen the page, and the direction of the text decided by the text
 * itself and kept inside this block (a right-to-left phrase can not reorder what is around it). When the text holds invisible direction or spacing characters, the moderator is TOLD how many (they are not removed: this is the text as it was saved).
 * @param {{ label: string, value: string | null }} props
 */
export function PostText({ label, value }) {
  const t = useT(MODERATION_MESSAGES);
  if (value === null || value === '') return null;
  const hidden = countInvisibleCharacters(value);
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <p className="text-caption font-bold text-ink-2">{label}</p>
      <p dir="auto" style={{ unicodeBidi: 'isolate' }} className="min-w-0 whitespace-pre-wrap break-words rounded-md bg-bg p-3 text-body text-ink">{value}</p>
      {hidden > 0 ? <p className="text-caption text-warning">{t('text.hidden', { count: hidden })}</p> : null}
    </div>
  );
}
