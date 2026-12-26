import { Icon, Timestamp } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { RESEARCH_MESSAGES } from './messages.js';
import { eventWord } from './staffResearchModel.js';

const ICONS = Object.freeze({ DRAFT_CREATED: 'add', SUBMITTED: 'send', CHANGES_REQUESTED: 'undo', APPROVED: 'check-circle', PUBLISHED: 'menu-book', WITHDRAWN: 'visibility-off', SUPERSEDED: 'swap-horiz' });

/** Workflow events, in the order they are given: what happened, who did it and when, and the reason as it was typed. An event with a `versionNo` (the history of a whole document) names its version. */
export function VersionEvents({ events }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  return (
    <ol className="mo-rows flex flex-col divide-y divide-line">
      {events.map((event, index) => (
        <li key={`${event.versionNo ?? ''}-${event.eventType}-${index}`} className="flex min-w-0 items-start gap-3 py-3 first:pt-0 last:pb-0">
          <Icon name={ICONS[event.eventType] ?? 'history'} size={20} className="mt-0.5 text-ink-3" />
          <div className="min-w-0">
            <p className="break-words text-label font-bold text-ink">{event.versionNo ? `${t('ver.one', { version: event.versionNo })} · ` : ''}{eventWord(event.eventType, language)}</p>
            <p className="break-words text-caption text-ink-2">{t('event.by', { name: event.actorUsername, id: event.actorUserId })} · <Timestamp value={event.occurredAt} />{event.reason ? `: ${event.reason}` : ''}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}
