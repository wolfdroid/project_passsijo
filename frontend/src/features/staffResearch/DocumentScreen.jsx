import { useState } from 'react';
import { FormField } from '../../components/index.js';
import { formatInstant } from '../../utils/dates.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { AREA, ConfirmDialog, FIELD } from '../staff/StaffParts.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { DOCUMENT_HEADING_ID, DocumentPage } from './DocumentPage.jsx';
import { EMPTY_GRANT_DRAFT, EMPTY_VERSION_DRAFT, STEPS, accessWord, changedFields, documentStamp, draftOfDocument, draftOfVersion, durationOf, fileStatusWord, versionStatusWord } from './staffResearchModel.js';
import { useResearchAuthors, useResearchDocument, useResearchGrants } from './useStaffResearchReads.js';
import { useResearchActions } from './useStaffResearchWrites.js';
import { useResearchFileTools } from './useResearchFileTools.js';
import { maskUsername } from '../../utils/credentialMask.js';
import { checkGrantInput } from '../../utils/staffResearchContract.js';
import { canUseStaffResearch, workflowStepsFor } from '../../utils/staffResearchPermissions.js';

/**
 * Dokumen riset with its hooks: the document (one read, manual refresh), its grants, the authors (only while a version form is open), the file tools, and the writes (each an explicit action, one request, never repeated by the app). The grant is read
 * from the profile on EVERY render, so a grant that is taken away turns the forms into plain text and switches every confirmation off. Every draft (the details, a version, a workflow reason and schedule, a grant) lives here in memory only: it
 * survives a closed dialog after a refusal or an uncertain outcome and goes away with the session and with the document (the route keys this screen). A confirmation is opened on a STAMP of what the publisher looked at (the statuses, the files, the
 * events): when a re-read changes it, or the step is no longer possible for this person, the confirmation can no longer send, and a new explicit confirmation is needed. FOUR EYES is the server's rule: the interface only does not offer the step a
 * person will be refused, and the server's own refusal is worded when it comes.
 * @param {{ user: object | null, documentId: number, tab?: string, onTab?: (key: string) => void }} props (the tab is the route's: the address carries it, and a tab change never discards a draft)
 */
export function DocumentScreen({ user, documentId, tab = 'ringkasan', onTab = () => {} }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const allowed = canUseStaffResearch(user);
  const read = useResearchDocument({ enabled: allowed, documentId });
  const gone = read.error?.status === 404;
  const document = read.data && !gone ? read.data : null;
  const [versionForm, setVersionForm] = useState(null); // { mode: 'create' | 'edit', versionNo?, draft }
  const authorsRead = useResearchAuthors({ enabled: allowed && versionForm !== null });
  const grantsRead = useResearchGrants({ enabled: allowed && document?.accessClass === 'ENTITLED', documentId });
  const act = useResearchActions({ onApplied: (kind) => { read.retry(); if (kind === 'grant' || kind === 'revoke') grantsRead.retry(); } });
  const readAll = { ...read, retry: () => { read.retry(); if (document?.accessClass === 'ENTITLED') grantsRead.retry(); } }; // a manual read of the page reads the grants too (a GET, nothing else)
  const tools = useResearchFileTools({ reload: read.retry });
  const [docOpen, setDocOpen] = useState(false);
  const [docDraft, setDocDraft] = useState(null);
  const [uploaded, setUploaded] = useState(null);
  const [workflowDraft, setWorkflowDraft] = useState({ reason: '', schedule: '' });
  const [grantDraft, setGrantDraft] = useState(EMPTY_GRANT_DRAFT);
  const [revokeReason, setRevokeReason] = useState('');
  const [dialog, setDialog] = useState(null); // { type: 'workflow' | 'grant' | 'revoke' | 'access', stamp, ... }
  const stamp = document ? documentStamp(document) : '';
  const effectiveDocDraft = docDraft ?? (document ? draftOfDocument(document) : null);
  const changed = document && effectiveDocDraft ? changedFields(effectiveDocDraft, document) : [];

  const closeDialog = () => {
    if (act.running !== null) return;
    setDialog(null);
    act.clearRefusal();
  };
  const reload = () => {
    setDialog(null);
    act.clearRefusal();
    read.retry();
    if (document?.accessClass === 'ENTITLED') grantsRead.retry();
  };

  // ---- document details
  const submitDocument = async (confirmed = false) => {
    if (changed.includes('accessClass') && !confirmed) {
      act.clearNotice();
      act.clearRefusal();
      setDialog({ type: 'access', stamp });
      return;
    }
    const { outcome } = await act.updateDocument({ documentId, draft: effectiveDocDraft, changed });
    if (outcome === 'success') {
      setDialog(null);
      setDocDraft(null);
      setDocOpen(false);
    } else if (outcome === 'uncertain') setDialog(null);
  };

  // ---- versions
  const upload = {
    uploading: act.running === 'upload',
    uploaded,
    tools,
    onUpload: async (file) => {
      const result = await act.uploadPdf(file);
      if (result.outcome === 'success') {
        setUploaded(result.data);
        setVersionForm((now) => (now ? { ...now, draft: { ...now.draft, fileId: String(result.data.fileId) } } : now));
      }
      return result;
    },
  };
  const submitVersion = async () => {
    const knownAuthors = authorsRead.data?.data ?? [];
    const result = versionForm.mode === 'create'
      ? await act.createVersion({ documentId, draft: versionForm.draft, knownAuthors })
      : await act.updateVersion({ documentId, versionNo: versionForm.versionNo, draft: versionForm.draft, version: document.versions.find((item) => item.versionNo === versionForm.versionNo), knownAuthors });
    if (result.outcome === 'success') {
      setVersionForm(null);
      setUploaded(null);
    }
  };

  // ---- workflow
  const openStep = (versionNo, action) => {
    act.clearNotice();
    act.clearRefusal();
    setDialog({ type: 'workflow', versionNo, action, stamp });
  };
  const sendStep = async () => {
    const outcome = (await act.workflow({ documentId, versionNo: dialog.versionNo, action: dialog.action, reason: workflowDraft.reason, schedule: workflowDraft.schedule })).outcome;
    if (outcome === 'success') {
      setDialog(null);
      setWorkflowDraft({ reason: '', schedule: '' });
    } else if (outcome === 'uncertain') setDialog(null);
  };
  const dialogVersion = dialog?.type === 'workflow' && document ? document.versions.find((item) => item.versionNo === dialog.versionNo) : null;
  const stepStillPossible = dialogVersion ? workflowStepsFor(dialogVersion, user).some((step) => step.action === dialog.action && step.available) : false;

  // ---- grants
  const reviewGrant = () => {
    const checked = checkGrantInput(grantDraft, undefined, language);
    if (!checked.ok) {
      act.clearRefusal();
      act.clearNotice();
      setDialog(null);
      act.setProblems(checked.problems);
      return;
    }
    act.clearNotice();
    act.clearRefusal();
    setDialog({ type: 'grant', stamp, body: checked.body });
  };
  const sendGrant = async () => {
    const outcome = (await act.createGrant({ documentId, draft: grantDraft })).outcome;
    if (outcome === 'success') {
      setDialog(null);
      setGrantDraft(EMPTY_GRANT_DRAFT);
    } else if (outcome === 'uncertain') setDialog(null);
  };
  const sendRevoke = async () => {
    const outcome = (await act.revokeGrant({ documentId, grantId: dialog.grant.grantId, reason: revokeReason })).outcome;
    if (outcome === 'success') {
      setDialog(null);
      setRevokeReason('');
    } else if (outcome === 'uncertain') setDialog(null);
  };
  const liveGrant = dialog?.type === 'revoke' && grantsRead.data ? grantsRead.data.data.find((item) => item.grantId === dialog.grant.grantId) : null;
  const same = dialog !== null && document !== null && dialog.stamp === stamp;
  const refusalFor = (...kinds) => (act.refusal && kinds.includes(act.refusal.kind) ? act.refusal : null);
  const shown = dialog !== null && document;
  const lines = (key) => t(key).split('\n');
  const target = document ? { label: t('ask.document'), value: `#${document.documentId} · ${document.title}` } : null;
  const period = (body) => (body.validUntil === undefined || body.validUntil === null ? t('ask.openEnd', { from: at(body.validFrom) }) : t('grant.fromUntil', { from: at(body.validFrom), until: at(body.validUntil) }));
  const at = (value) => (value ? formatInstant(value, { language }) : t('ask.now'));

  return (
    <>
      <DocumentPage
        read={readAll}
        user={user}
        canWrite={allowed}
        act={act}
        tools={tools}
        authorsRead={authorsRead}
        grantsRead={grantsRead}
        showRefusal={dialog === null}
        tab={tab}
        onTab={onTab}
        doc={{
          draft: effectiveDocDraft ?? draftOfDocument({ title: '', publisher: '', accessClass: null, licenseReference: '', documentType: null, canonicalUrl: null, symbols: [] }),
          onDraft: (patch) => { act.clearRefusal(); setDocDraft({ ...effectiveDocDraft, ...patch }); },
          open: docOpen,
          onOpen: () => { act.clearNotice(); setDocDraft(null); setDocOpen(true); },
          onClose: () => { setDocOpen(false); setDocDraft(null); act.clearRefusal(); },
          onSubmit: () => submitDocument(false),
          accessChanged: changed.includes('accessClass'),
        }}
        version={{
          form: versionForm,
          onDraft: (patch) => setVersionForm((now) => ({ ...now, draft: { ...now.draft, ...patch } })),
          onOpenCreate: () => { act.clearNotice(); act.clearRefusal(); setUploaded(null); setVersionForm({ mode: 'create', draft: { ...EMPTY_VERSION_DRAFT, authors: [{ authorId: null, role: 'LEAD', conflictDisclosure: '' }] } }); },
          onOpenEdit: (version) => { act.clearNotice(); act.clearRefusal(); setUploaded(null); setVersionForm({ mode: 'edit', versionNo: version.versionNo, draft: draftOfVersion(version) }); },
          onClose: () => { setVersionForm(null); act.clearRefusal(); },
          onSubmit: submitVersion,
          upload,
        }}
        onStep={openStep}
        grant={{ draft: grantDraft, onDraft: (patch) => { act.clearRefusal(); setGrantDraft((now) => ({ ...now, ...patch })); }, onReview: reviewGrant, onRevoke: (grant) => { act.clearNotice(); act.clearRefusal(); setDialog({ type: 'revoke', grant, stamp }); } }}
      />
      {shown && dialog.type === 'workflow' && dialogVersion ? (
        <ConfirmDialog
          title={t('ask.title', { step: t(`step.${dialog.action}`) })}
          description={t('ask.text')}
          facts={[target, { label: t('ask.version'), value: t('ask.versionOf', { version: dialogVersion.versionNo, status: versionStatusWord(dialogVersion.status, language) }) }, { label: t('ask.file'), value: dialogVersion.file ? `#${dialogVersion.file.fileId} · ${fileStatusWord(dialogVersion.file.status, language)}` : t('none') }, { label: t('who'), value: accessWord(document.accessClass, language) }]}
          consequences={lines(`then.${dialog.action}`)}
          confirmLabel={t(`yes.${dialog.action}`)}
          warning={STEPS[dialog.action].destructive ? t('ask.warning') : null}
          allowed={allowed && same && stepStillPossible}
          notAllowedText={t(allowed ? 'ask.changed' : 'ask.noRole')}
          submitting={act.running === 'workflow'}
          refusal={refusalFor('workflow')}
          onConfirm={sendStep}
          onClose={closeDialog}
          onRefresh={reload}
          returnFocusId={DOCUMENT_HEADING_ID}
        >
          {STEPS[dialog.action].reason ? (
            <FormField label={t('ask.reason')} required error={act.problems.reason} hint={t('ask.reasonHint')}>
              {({ invalid, ...control }) => <textarea {...control} rows={3} value={workflowDraft.reason} onChange={(event) => setWorkflowDraft((now) => ({ ...now, reason: event.target.value }))} disabled={act.running !== null} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
            </FormField>
          ) : null}
          {STEPS[dialog.action].schedule ? (
            <FormField label={t('ask.schedule')} error={act.problems.schedule} hint={t('ask.scheduleHint')}>
              {({ invalid, ...control }) => <input {...control} type="datetime-local" value={workflowDraft.schedule} onChange={(event) => setWorkflowDraft((now) => ({ ...now, schedule: event.target.value }))} disabled={act.running !== null} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
            </FormField>
          ) : null}
        </ConfirmDialog>
      ) : null}
      {shown && dialog.type === 'access' ? (
        <ConfirmDialog
          title={t('ask.title', { step: t('ask.access') })}
          description={t('ask.text')}
          facts={[target, { label: t('ask.accessNow'), value: accessWord(document.accessClass, language) }, { label: t('ask.accessThen'), value: accessWord(effectiveDocDraft.accessClass, language) }]}
          consequences={lines('ask.accessConsequences')}
          confirmLabel={t('ask.accessConfirm')}
          warning={t('ask.warning')}
          allowed={allowed && same}
          submitting={act.running === 'document'}
          refusal={refusalFor('document')}
          onConfirm={() => submitDocument(true)}
          onClose={closeDialog}
          onRefresh={reload}
          returnFocusId={DOCUMENT_HEADING_ID}
        />
      ) : null}
      {shown && dialog.type === 'grant' ? (
        <ConfirmDialog
          title={t('ask.title', { step: t('ask.grant') })}
          description={t('ask.text')}
          facts={[target, { label: t('grant.userId'), value: String(dialog.body.userId) }, { label: t('ask.period'), value: period(dialog.body) }]}
          consequences={lines('ask.grantConsequences')}
          confirmLabel={t('ask.grantConfirm')}
          allowed={allowed && same && document.accessClass === 'ENTITLED'}
          notAllowedText={t('ask.grantChanged')}
          submitting={act.running === 'grant'}
          refusal={refusalFor('grant')}
          onConfirm={sendGrant}
          onClose={closeDialog}
          onRefresh={reload}
          returnFocusId={DOCUMENT_HEADING_ID}
        />
      ) : null}
      {shown && dialog.type === 'revoke' ? (
        <ConfirmDialog
          title={t('ask.title', { step: t('ask.revoke', { id: dialog.grant.grantId }) })}
          description={t('ask.text')}
          facts={[target, { label: t('grant.title'), value: t('ask.grantOf', { id: dialog.grant.grantId, name: maskUsername(dialog.grant.username), userId: dialog.grant.userId }) }, { label: t('ask.period'), value: durationOf(dialog.grant, language) }]}
          consequences={lines('ask.revokeConsequences')}
          confirmLabel={t('ask.revokeConfirm', { id: dialog.grant.grantId })}
          warning={t('ask.warning')}
          allowed={allowed && liveGrant !== null && liveGrant !== undefined && liveGrant.revokedAt === null}
          notAllowedText={t('ask.revokeChanged')}
          submitting={act.running === 'revoke'}
          refusal={refusalFor('revoke')}
          onConfirm={sendRevoke}
          onClose={closeDialog}
          onRefresh={reload}
          returnFocusId={DOCUMENT_HEADING_ID}
        >
          <FormField label={t('ask.revokeReason')} required error={act.problems.reason} hint={t('ask.revokeReasonHint')}>
            {({ invalid, ...control }) => <textarea {...control} rows={3} value={revokeReason} onChange={(event) => setRevokeReason(event.target.value)} disabled={act.running !== null} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
          </FormField>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
