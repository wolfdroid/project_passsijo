import { InlineNotice } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { UncertainNotice } from '../staff/StaffParts.jsx';
import { OPS_MESSAGES } from './messages.js';
import { serviceWord, switchWord } from './staffOpsModel.js';

/**
 * What came of a write, next to the thing it was about. A success is said only after the server confirmed it ("Berhasil"); an outcome that could not be established is "Belum pasti" and is never worded as done or failed, with the one
 * action that is safe: read again (nothing is sent). Nothing here sends a write.
 * @param {{ notice: { kind: 'success' | 'uncertain', serviceCode?: string, action?: string, enabled?: boolean, outboxEventId?: number } | null, onRefresh: () => void, refreshing: boolean, onDismiss: () => void }} props
 */
export function ServiceChangeNotice({ notice, ...rest }) {
  const t = useT(OPS_MESSAGES);
  const language = useLanguage();
  if (!notice) return null;
  if (notice.kind === 'success') return <InlineNotice tone="success" onDismiss={rest.onDismiss}>{t(`done.${notice.action}`, { service: serviceWord(notice.serviceCode, language) })}</InlineNotice>;
  return <UncertainNotice {...rest} label={t('uncertain.switchReload')}>{t('uncertain.switch', { action: switchWord(notice.serviceCode, notice.action, language) })}</UncertainNotice>;
}

export function ReplayNotice({ notice, ...rest }) {
  const t = useT(OPS_MESSAGES);
  if (!notice) return null;
  if (notice.kind === 'success') return <InlineNotice tone="success" onDismiss={rest.onDismiss}>{t('replay.done', { id: notice.outboxEventId })}</InlineNotice>;
  return <UncertainNotice {...rest} label={t('replay.uncertainReload')}>{t('replay.uncertain', { id: notice.outboxEventId })}</UncertainNotice>;
}
