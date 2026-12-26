import { useState } from 'react';
import { EmptyState, ErrorState, LoadingState, Reveal, StaleNotice } from '../../components/index.js';
import { FollowPopup } from './FollowPopup.jsx';
import { BlockDialog, ReportDialog } from './ProfileDialogs.jsx';
import { ProfileForm } from './ProfileForm.jsx';
import { ProfileHeader } from './ProfileHeader.jsx';
import { ProfileLink } from './ProfileLink.jsx';
import { ProfilePosts } from './ProfilePosts.jsx';
import { describeReadError } from './profileModel.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { PROFILE_MESSAGES } from './profileMessages.js';


/** The page while there is no profile to show: loading, failed, nobody has this handle, or (on my own page) not made yet. */
function WithoutProfile({ profile, making, saving, onSave }) {
  const t = useT(PROFILE_MESSAGES);
  const language = useLanguage();
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-page font-bold text-ink">{t(making ? 'page.makeTitle' : 'page.title')}</h1>
        {making ? <p className="mt-1 max-w-col-major text-body text-ink-2">{t('page.makeText')}</p> : null}
      </div>
      {profile.status === 'loading' ? <LoadingState label={t('loading')} shape="figure" rows={3} /> : null}
      {profile.status === 'error' ? <ErrorState title={t('page.error')} message={describeReadError(profile.error, language)} requestId={profile.error?.requestId ?? null} onRetry={profile.retry} retrying={profile.retrying} /> : null}
      {profile.status === 'notFound' ? <EmptyState title={t('page.notFound')} description={t('page.notFoundText')} action={<ProfileLink to="/app/community">{t('page.toCommunity')}</ProfileLink>} /> : null}
      {making ? <ProfileForm profile={null} saving={saving} onSave={onSave} /> : null}
    </div>
  );
}

/**
 * A profile page, as presentation: somebody's public profile, or my own (with the form to make and change it). It draws the state of the reads it is given and fetches nothing.
 *
 * @param {object} props
 * @param {{ status: 'loading' | 'error' | 'none' | 'notFound' | 'ready', data: object | null, error: any, stale: boolean, retry: () => void, retrying: boolean }} props.profile
 * @param {object} props.posts see ProfilePosts
 * @param {object} props.follows see useProfilePage
 * @param {object} props.actions see useProfilePage
 * @param {boolean} [props.editing] my own page: the form is open
 * @param {((open: boolean) => void) | null} [props.onEditingChange] null on the public page
 * @param {(page: number) => void} props.onPageChange
 */
export function ProfilePage({ profile, posts, follows, actions, editing = false, onEditingChange = null, onPageChange }) {
  const t = useT(PROFILE_MESSAGES);
  const [dialog, setDialog] = useState(null); // { kind: 'block' } | { kind: 'report', post }
  const [saved, setSaved] = useState(false);
  const own = onEditingChange !== null;
  const saving = actions.pending.save === true;

  const closeForm = () => {
    onEditingChange(false);
    document.getElementById('profil-title')?.focus();
  };
  const save = async (body) => {
    const result = await actions.save(body);
    if (result.ok) {
      setSaved(true);
      closeForm();
    }
    return result;
  };
  if (profile.status !== 'ready') return <Reveal status={profile.status}><WithoutProfile profile={profile} making={own && profile.status === 'none'} saving={saving} onSave={save} /></Reveal>; // the same region as the profile below, so a slow profile comes in once

  const person = profile.data;
  const open = (next) => {
    actions.clearMessages(); // an old failure does not belong to the dialog that opens now
    setDialog(next);
  };
  const block = async () => {
    const result = await actions.block(true);
    if (result.ok) setDialog(null);
  };
  const formOpen = own && editing;

  return (
    <Reveal status={profile.status} className="flex flex-col gap-6">
      {profile.stale ? <StaleNotice onRefresh={profile.retry} refreshing={profile.retrying} /> : null}
      <ProfileHeader
        profile={person}
        actions={dialog === null ? actions : { ...actions, messages: {} }}
        editing={formOpen}
        onEdit={own ? () => { setSaved(false); onEditingChange(true); } : null}
        onBlock={() => open({ kind: 'block' })}
        onOpenFollows={(list) => { actions.clearMessages(); follows.open(list); }}
      />
      {saved && !formOpen ? <p role="status" className="rounded-md bg-gain-soft px-4 py-3 text-label text-gain">{t('page.saved')}</p> : null}
      {formOpen ? <ProfileForm profile={person} saving={saving} onSave={save} onCancel={closeForm} /> : null}
      <ProfilePosts section={posts} isMe={person.isMe} canReact={person.isMe || person.relation !== null} actions={actions} onPageChange={onPageChange} onReport={(post) => open({ kind: 'report', post })} />
      {follows.view ? <FollowPopup follows={follows} actions={actions} /> : null}
      {dialog?.kind === 'block' ? <BlockDialog name={person.displayName} pending={actions.pending.block === true} message={actions.messages.block} onConfirm={block} onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'report' ? <ReportDialog post={dialog.post} pending={actions.pending.report === true} message={actions.messages.report} onReport={actions.report} onClose={() => setDialog(null)} /> : null}
    </Reveal>
  );
}
