import { StatusBadge } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { formatInstant } from '../../utils/dates.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { ListCard } from '../staff/StaffParts.jsx';
import { MODERATION_MESSAGES } from './messages.js';
import { reasonWord, statusTone, statusWord } from './staffModerationModel.js';

/** One revision of the queue (FigCraft s65): the link to review it (post or reply, revision number), its status, how many open reports and why, the automated flags, the author's handle, whether it is an old revision, and how long it has waited. No text of the post. */
export function QueueRow({ item }) {
  const t = useT(MODERATION_MESSAGES);
  const language = useLanguage();
  const words = (codes) => [...new Set(codes)].map((code) => reasonWord(code, language)).join(', ');
  const reports = item.openReports > 0 ? t('openReports', { count: String(item.openReports) }) : t('noReports');
  return (
    <ListCard
      icon={item.parentPostId === null ? 'description' : 'forum'}
      tone={item.postStatus === 'HELD_FOR_REVIEW' ? 'attention' : 'calm'}
      title={<StaffLink to={`/staff/moderasi/revisi/${item.postRevisionId}`}>{t(item.parentPostId === null ? 'review.post' : 'review.reply', { id: item.postId, revision: item.revisionNo })}</StaffLink>}
      badge={<StatusBadge tone={statusTone(item.postStatus)}>{statusWord(item.postStatus, language)}</StatusBadge>}
      meta={[
        { icon: 'flag', label: t('reports'), value: item.reportReasons.length > 0 ? `${reports}: ${words(item.reportReasons)}` : reports },
        item.flags.length > 0 ? { icon: 'smart-toy', label: t('flags'), value: t('flagged', { reasons: words(item.flags.map((flag) => flag.reasonCode)) }) } : null,
        { icon: 'person', label: t('author'), value: t('byAuthor', { handle: item.authorHandle }) },
        item.isCurrentRevision ? null : { icon: 'history', label: t('revision'), value: t('oldRevision') },
        { icon: 'schedule', label: t('since'), value: t('sinceAt', { at: formatInstant(item.waitingSince, { language }) }) },
      ]}
    />
  );
}
