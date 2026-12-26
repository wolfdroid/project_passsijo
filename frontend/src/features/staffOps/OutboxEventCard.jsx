import { Button, StatusBadge, Timestamp } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatInstant } from '../../utils/dates.js';
import { formatCount } from '../staff/staffModel.js';
import { FactRows, ListCard } from '../staff/StaffParts.jsx';
import { OPS_MESSAGES } from './messages.js';
import { describeErrorCategory } from './staffOpsModel.js';

/** The FULL facts of one outbox event, from the contract's fields only (no payload): the replay dialog shows them so the operator can check the exact job before confirming. Text of the server is drawn as plain text and may wrap anywhere. */
export function DetailList({ event }) {
  const t = useT(OPS_MESSAGES);
  const language = useLanguage();
  return (
    <FactRows rows={[
      { label: t('dead.type'), value: event.eventType },
      { label: t('dead.about'), value: `${event.aggregateType} ${event.aggregateKey}` },
      { label: t('dead.key'), value: event.dedupeKey },
      { label: t('dead.status'), value: t(`outbox.${event.status}`) },
      { label: t('dead.attempts'), value: t('dead.attemptCount', { count: formatCount(event.attemptCount, language) }) },
      { label: t('dead.why'), value: describeErrorCategory(event.lastErrorCode, language) },
      { label: t('dead.last'), value: <Timestamp value={event.lastAttemptAt} placeholder={t('dead.never')} /> },
      { label: t('dead.created'), value: <Timestamp value={event.createdAt} /> },
    ]} />
  );
}

/**
 * One dead event (FigCraft "Tugas #1042 · Gagal permanen"): the five facts an operator reads first (why it failed, the kind of job, what it is about, how many tries, when it last failed). The identity key and the creation time are in the
 * replay dialog. The replay button exists only when `canReplay`, and names the event, so it can not be mistaken for another one.
 * @param {{ event: object, canReplay: boolean, disabled: boolean, onReplay: (event: object) => void }} props
 */
export function OutboxEventCard({ event, canReplay, disabled, onReplay }) {
  const t = useT(OPS_MESSAGES);
  const language = useLanguage();
  return (
    <ListCard
      icon="warning"
      tone="danger"
      title={<h3>{t('dead.job', { id: event.outboxEventId })}</h3>}
      badge={<StatusBadge tone="turun">{t(`outbox.${event.status}`)}</StatusBadge>}
      meta={[
        { icon: 'info', label: t('dead.why'), value: describeErrorCategory(event.lastErrorCode, language) },
        { icon: 'category', label: t('dead.type'), value: event.eventType },
        { icon: 'description', label: t('dead.about'), value: `${event.aggregateType} ${event.aggregateKey}` },
        { icon: 'refresh', label: t('dead.attempts'), value: t('dead.tried', { count: formatCount(event.attemptCount, language) }) },
        { icon: 'schedule', label: t('dead.last'), value: event.lastAttemptAt === null ? t('dead.never') : t('dead.lastAt', { at: formatInstant(event.lastAttemptAt, { language }) }) },
      ]}
    >
      {canReplay ? <Button variant="secondary" className="sm:min-w-48 sm:self-start" disabled={disabled} onClick={() => onReplay(event)}>{t('replay', { id: event.outboxEventId })}</Button> : null}
    </ListCard>
  );
}
