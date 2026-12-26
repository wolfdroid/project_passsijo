import { useState } from 'react';
import { Button, FormField, InlineNotice, StatusBadge } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { CARD, CardHead, FIELD, GOLDEN, MetaLine, PAGE, PageTop, ReadState, RefusalAlert, UncertainNotice } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { EMPTY_AUTHOR_DRAFT } from './staffResearchModel.js';
import { useResearchAuthors } from './useStaffResearchReads.js';
import { useResearchActions } from './useStaffResearchWrites.js';
import { AUTHOR_TYPES } from '../../utils/staffResearchContract.js';
import { canUseStaffResearch } from '../../utils/staffResearchPermissions.js';

export const AUTHORS_HEADING_ID = 'staff-research-authors-heading';

/**
 * Penulis riset: the authors the server lists (there is no author search: the list is the whole list) and the form to add one. An author is chosen BY ID for a version; a free-text name is never used in its place. One POST per press, never repeated by
 * the app; the form and its draft stay after a refusal or an outcome that can not be established.
 * @param {{ user: object | null }} props
 */
export function AuthorsScreen({ user }) {
  const t = useT(RESEARCH_MESSAGES);
  const allowed = canUseStaffResearch(user);
  const read = useResearchAuthors({ enabled: allowed });
  const act = useResearchActions({ onApplied: () => read.retry() });
  const [draft, setDraft] = useState(EMPTY_AUTHOR_DRAFT);
  const busy = act.running !== null;
  const submit = async () => {
    const { outcome } = await act.createAuthor(draft);
    if (outcome === 'success') setDraft(EMPTY_AUTHOR_DRAFT);
  };
  const patch = (change) => { act.clearRefusal(); setDraft((now) => ({ ...now, ...change })); };
  const input = (name) => ({ invalid, ...control }) => <input {...control} value={draft[name]} onChange={(event) => patch({ [name]: event.target.value })} disabled={busy} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={FIELD} />;
  return (
    <div className={PAGE}>
      <PageTop headingId={AUTHORS_HEADING_ID} title={t('people.title')} back={{ to: '/staff/riset', label: t('back') }} read={read.status === 'ready' ? read : null} />
      {act.notice?.kind === 'success' ? <InlineNotice tone="success" onDismiss={act.clearNotice}>{t('done.author')}</InlineNotice> : null}
      {act.notice?.kind === 'uncertain' ? <UncertainNotice onRefresh={read.retry} refreshing={read.refreshing} onDismiss={act.clearNotice}>{t('uncertain.author')}</UncertainNotice> : null}
      <RefusalAlert refusal={act.refusal?.kind === 'author' ? act.refusal : null} />
      <ReadState read={read} loadingLabel={t('authors.loading')} title={t('authors.error')} rows={3} />
      <div className={GOLDEN}>
        {read.status === 'ready' ? (
          <section aria-labelledby="authors-list" className={`${CARD} flex flex-col gap-3`}>
            <CardHead icon="group" id="authors-list" title={t('people.list', { count: read.data.data.length })} />
            <ul className="mo-rows flex flex-col divide-y divide-line">
              {read.data.data.map((author) => (
                <li key={author.authorId} className="flex min-w-0 flex-col gap-1 py-3 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="min-w-0 break-words text-body font-bold text-ink">{author.displayName} <span className="text-label font-normal text-ink-2">{t('people.id', { id: author.authorId })}</span></p>
                    <StatusBadge tone={author.status === 'ACTIVE' ? 'aktif' : 'netral'}>{t(author.status === 'ACTIVE' ? 'people.ACTIVE' : 'people.INACTIVE')}</StatusBadge>
                  </div>
                  <MetaLine
                    items={[
                      { icon: 'person', label: t('people.type'), value: t(`authorType.${author.authorType}`) },
                      author.organization ? { icon: 'group', label: t('people.organization'), value: author.organization } : null,
                      author.credentialReference ? { icon: 'check-circle', label: t('people.credential'), value: t(author.credentialVerifiedAt ? 'people.verified' : 'people.unverified', { text: author.credentialReference }) } : null,
                    ]}
                  />
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <section aria-labelledby="authors-new" className={`${CARD} flex flex-col gap-4`}>
          <CardHead icon="add" id="authors-new" title={t('people.add')} />
          {allowed ? (
            <form noValidate className="flex flex-col gap-4" aria-label={t('people.add')} onSubmit={(event) => { event.preventDefault(); submit(); }}>
              <FormField label={t('people.name')} required error={act.problems.displayName}>{input('displayName')}</FormField>
              <FormField label={t('people.type')} required error={act.problems.authorType}>
                {({ invalid, ...control }) => (
                  <select {...control} value={draft.authorType ?? ''} onChange={(event) => patch({ authorType: event.target.value === '' ? null : event.target.value })} disabled={busy} aria-invalid={invalid ? 'true' : undefined} className={FIELD}>
                    <option value="">{t('people.typeChoose')}</option>
                    {AUTHOR_TYPES.map((type) => <option key={type} value={type}>{t(`authorType.${type}`)}</option>)}
                  </select>
                )}
              </FormField>
              <FormField label={t('people.organizationOptional')} error={act.problems.organization}>{input('organization')}</FormField>
              <FormField label={t('people.credentialOptional')} error={act.problems.credentialReference}>{input('credentialReference')}</FormField>
              <Button type="submit" fullWidth loading={act.running === 'author'} loadingLabel={t('saving')} disabled={busy}>{t('people.add')}</Button>
            </form>
          ) : <p className="text-body text-ink-2">{t('people.noRole')}</p>}
        </section>
      </div>
    </div>
  );
}
