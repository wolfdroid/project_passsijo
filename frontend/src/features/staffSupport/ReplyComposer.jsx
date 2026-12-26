import { useState } from 'react';
import { Button, FormField, Icon } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { MESSAGE_MAX } from '../../utils/staffSupportContract.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { formatCount } from '../staff/staffModel.js';
import { AREA } from '../staff/StaffParts.jsx';
import { SUPPORT_MESSAGES } from './messages.js';

/**
 * The reply to the CUSTOMER (FigCraft "Balasan untuk pelanggan"): ONLY customer-visible messages come from this form, and it can not send an internal note (the visibility is fixed here). The text under the title says who reads it, and the button names
 * what it does. After a CONFIRMED send the text is cleared; after a refusal or an uncertain outcome the draft stays (it lives only here, in memory, never in storage). It sends nothing itself: it calls `onSubmit({ body, visibility: 'CUSTOMER' })` and reads
 * the result ('success' clears it).
 *
 * @param {{ submitting: boolean, busy: boolean, problems: { body?: string, scope?: string | null }, onSubmit: (input: { body: string, visibility: string }) => Promise<string> }} props `busy`: another write is on the wire (this one is then off too)
 */
export function ReplyComposer({ submitting, busy, problems, onSubmit }) {
  const t = useT(SUPPORT_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  const language = useLanguage();
  const [body, setBody] = useState('');
  const mine = problems.scope === 'CUSTOMER' ? problems : {};
  const submit = async (event) => {
    event.preventDefault();
    const outcome = await onSubmit({ body, visibility: 'CUSTOMER' });
    if (outcome === 'success') setBody('');
  };
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-3" aria-label={t('reply')}>
      <h3 className="text-body font-bold text-ink">{t('reply')}</h3>
      <p data-visibility-notice="customer" className="flex items-start gap-2 text-label text-ink-2"><Icon name="info" size={20} />{t('replyText')}</p>
      <FormField label={t('replyLabel')} required error={mine.body} hint={t('limit', { max: formatCount(MESSAGE_MAX, language) })}>
        {({ invalid, ...control }) => <textarea {...control} value={body} onChange={(event) => setBody(event.target.value)} rows={4} disabled={submitting} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
      </FormField>
      <Button type="submit" loading={submitting} loadingLabel={shared('sending')} disabled={busy && !submitting} className="sm:min-w-52 sm:self-start">{t('send')}</Button>
    </form>
  );
}
