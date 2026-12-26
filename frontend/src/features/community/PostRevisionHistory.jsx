import { useState } from 'react';
import { Button, EmptyState, ErrorState, Icon, LoadingState, StaleNotice } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { describeReadError } from '../profile/profileModel.js';
import { formatInstant } from '../../utils/dates.js';
import { COMMUNITY_MESSAGES } from './messages.js';
import { usePostRevisions } from './usePostRevisions.js';
import { CARD } from './writingParts.jsx';

const FIELDS = ['title', 'body', 'thesis', 'evidenceText', 'riskStatement', 'investmentHorizon', 'conflictDisclosure']; // revisions.field.<name> of messages.js

/** One revision, as the server sent it: only the texts that exist, as plain text (never as HTML or a link). Nothing is added to it. */
function Revision({ revision }) {
  const t = useT(COMMUNITY_MESSAGES);
  const when = formatInstant(revision.createdAt, { language: useLanguage() });
  return (
    <li className="border-t border-line py-4 first:border-t-0 first:pt-0">
      <h3 className="text-label font-bold text-ink">
        {t('revisions.revision', { no: revision.revisionNo })}
        {revision.isCurrent ? <span className="ml-2 rounded-sm bg-gain-soft px-2 py-0.5 text-caption font-semibold text-gain">{t('revisions.current')}</span> : null}
      </h3>
      {when ? <p className="text-caption text-ink-2"><time dateTime={revision.createdAt}>{when}</time></p> : null}
      <dl className="mt-3 flex flex-col gap-3">
        {FIELDS.filter((field) => revision.content[field]).map((field) => (
          <div key={field}>
            <dt className="text-caption font-semibold text-ink-2">{t(`revisions.field.${field}`)}</dt>
            <dd className="whitespace-pre-wrap break-words text-label text-ink">{revision.content[field]}</dd>
          </div>
        ))}
        {revision.sponsorship.sponsored ? (
          <div>
            <dt className="text-caption font-semibold text-ink-2">{t('revisions.sponsor')}</dt>
            <dd className="break-words text-label text-ink">{revision.sponsorship.sponsorName ?? t('revisions.sponsored')}</dd>
          </div>
        ) : null}
      </dl>
    </li>
  );
}

/**
 * The history of a post that was changed (Batch 20c, read only): closed until the customer asks for it; then the revisions the server shows this reader, oldest first, as plain text. It does not compare the revisions,
 * explain the changes or say why anything was changed: the contract has no such data. It fetches through its own hook, reads once per opening and keeps nothing.
 *
 * @param {{ postId: number, revisionNo: number }} props revisionNo: the revision the page shows now
 */
export function PostRevisionHistory({ postId, revisionNo }) {
  const [open, setOpen] = useState(false);
  const history = usePostRevisions({ postId, enabled: open });
  const t = useT(COMMUNITY_MESSAGES);
  const language = useLanguage();
  const titleId = `riwayat-${postId}-title`;
  return (
    <section aria-labelledby={titleId} className={CARD}>
      <h2 id={titleId} className="text-section text-ink">{t('revisions.title')}</h2>
      <p className="mt-1 text-label text-ink-2">{t('revisions.lead', { no: revisionNo })}</p>
      <div className="mt-3">
        <Button variant="secondary" aria-expanded={open} aria-controls={`riwayat-${postId}-isi`} onClick={() => setOpen((value) => !value)}>
          {t(open ? 'revisions.hide' : 'revisions.show')}
          <span className="mo-chevron"><Icon name="chevron-down" size={16} /></span>
        </Button>
      </div>
      <div id={`riwayat-${postId}-isi`} className="mt-4" aria-live="polite">
        {open ? (
          <div className="mo-enter">
            {history.status === 'loading' ? <LoadingState embedded label={t('revisions.loading')} shape="text" rows={4} /> : null}
            {history.status === 'error' ? <ErrorState title={t('revisions.error')} message={describeReadError(history.error, language)} requestId={history.error?.requestId ?? null} onRetry={history.retry} retrying={history.retrying} /> : null}
            {history.status === 'gone' ? <EmptyState title={t('revisions.gone')} description={t('revisions.goneText')} /> : null}
            {history.status === 'ready' ? (
              <>
                {history.stale ? <StaleNotice onRefresh={history.retry} refreshing={history.retrying} /> : null}
                {history.data.revisions.length === 0 ? (
                  <EmptyState title={t('revisions.none')} />
                ) : (
                  <ol className="flex flex-col" aria-label={t('revisions.list')}>
                    {history.data.revisions.map((revision) => <Revision key={revision.revisionNo} revision={revision} />)}
                  </ol>
                )}
              </>
            ) : null}
          </div>
        ) : null}
      </div>
    </section>
  );
}
