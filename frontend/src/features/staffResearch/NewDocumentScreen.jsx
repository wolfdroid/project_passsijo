import { useState } from 'react';
import { InlineNotice } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { StaffLink } from '../staff/StaffLink.jsx';
import { CARD, CardHead, GOLDEN, PAGE, PageTop, RefusalAlert } from '../staff/StaffParts.jsx';
import { DocumentForm } from './DocumentForm.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { EMPTY_DOCUMENT_DRAFT } from './staffResearchModel.js';
import { useResearchActions } from './useStaffResearchWrites.js';
import { canUseStaffResearch } from '../../utils/staffResearchPermissions.js';

export const NEW_HEADING_ID = 'staff-research-new-heading';

/**
 * Dokumen riset baru: the form, one POST per press, never repeated by the app. The draft lives here in memory only and goes with the session. After a CONFIRMED creation the person goes to the page of the new document (`onCreated`, from the route);
 * after a refusal the form and its draft stay; after an outcome that can not be established the draft stays and the only way on is to LOOK at the list (a document with the same title there is a hint, not a proof).
 * @param {{ user: object | null, onCreated: (documentId: number) => void }} props
 */
export function NewDocumentScreen({ user, onCreated }) {
  const t = useT(RESEARCH_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  const [draft, setDraft] = useState(EMPTY_DOCUMENT_DRAFT);
  const act = useResearchActions();
  const allowed = canUseStaffResearch(user);
  const submit = async () => {
    const { outcome, data } = await act.createDocument(draft);
    if (outcome === 'success') onCreated(data.documentId);
  };
  return (
    <div className={PAGE}>
      <PageTop headingId={NEW_HEADING_ID} title={t('new.title')} lead={t('new.lead')} back={{ to: '/staff/riset', label: t('back') }} />
      {act.notice?.kind === 'uncertain' ? <InlineNotice tone="uncertain" onDismiss={act.clearNotice}>{t('uncertain.document')} <StaffLink to="/staff/riset">{t('new.openList')}</StaffLink></InlineNotice> : null}
      <RefusalAlert refusal={act.refusal?.kind === 'document' ? act.refusal : null} />
      <div className={GOLDEN}>
        <section aria-labelledby="research-new-details" className={`${CARD} flex flex-col gap-4`}>
          <CardHead icon="description" id="research-new-details" title={t('one.details')} />
          {allowed ? <DocumentForm draft={draft} onDraft={(patch) => { act.clearRefusal(); setDraft((now) => ({ ...now, ...patch })); }} problems={act.problems} disabled={act.running !== null} submitting={act.running === 'document'} submitLabel={t('new.submit')} onSubmit={submit} extraAction={<StaffLink to="/staff/riset">{shared('cancel')}</StaffLink>} /> : <p className="text-body text-ink-2">{t('new.noRole')}</p>}
        </section>
        <section aria-labelledby="research-new-after" className={`${CARD} flex flex-col gap-3`}>
          <CardHead icon="info" id="research-new-after" title={t('new.after')} />
          <ul className="flex list-disc flex-col gap-2 pl-5 text-label text-ink-2">{[1, 2, 3].map((line) => <li key={line}>{t(`new.after${line}`)}</li>)}</ul>
        </section>
      </div>
    </div>
  );
}
