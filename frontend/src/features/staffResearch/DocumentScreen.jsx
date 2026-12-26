import { useState } from 'react';
import { FormField } from '../../components/index.js';
import { formatInstant } from '../../utils/dates.js';
import { ConfirmDialog } from './ConfirmDialog.jsx';
import { DOCUMENT_HEADING_ID, DocumentPage } from './DocumentPage.jsx';
import { AREA, FIELD } from './ResearchParts.jsx';
import { ACTION_WORDS, EMPTY_GRANT_DRAFT, EMPTY_VERSION_DRAFT, accessWord, changedFields, documentStamp, draftOfDocument, draftOfVersion, durationOf, versionStatusWord } from './staffResearchModel.js';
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
    const checked = checkGrantInput(grantDraft);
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
          title={`Konfirmasi: ${ACTION_WORDS[dialog.action].label}`}
          description={`Langkah ini dicatat atas nama Anda untuk versi ${dialogVersion.versionNo} dari dokumen #${document.documentId}. Periksa sasarannya sebelum mengonfirmasi.`}
          facts={[{ label: 'Dokumen', value: `#${document.documentId} · ${document.title}` }, { label: 'Versi', value: `${dialogVersion.versionNo} (${versionStatusWord(dialogVersion.status)})` }, { label: 'Berkas', value: dialogVersion.file ? `#${dialogVersion.file.fileId} · ${dialogVersion.file.status}` : 'Tidak ada' }, { label: 'Siapa yang boleh membaca', value: accessWord(document.accessClass) }]}
          consequences={ACTION_WORDS[dialog.action].consequences}
          confirmLabel={ACTION_WORDS[dialog.action].confirm}
          destructive={ACTION_WORDS[dialog.action].destructive === true}
          allowed={allowed && same && stepStillPossible}
          notAllowedText={allowed ? 'Keadaan versi berubah sejak Anda membuka konfirmasi ini, atau langkah ini tidak lagi mungkin bagi Anda. Tutup dialog ini, tinjau keadaan terbaru, dan konfirmasi lagi.' : 'Anda tidak lagi memiliki peran Penerbit riset. Tutup dialog ini.'}
          submitting={act.running === 'workflow'}
          refusal={refusalFor('workflow')}
          onConfirm={sendStep}
          onClose={closeDialog}
          onRefresh={reload}
          returnFocusId={DOCUMENT_HEADING_ID}
        >
          {ACTION_WORDS[dialog.action].reason ? (
            <FormField label="Alasan" required error={act.problems.reason} hint="10 sampai 400 karakter dan paling banyak 400 byte. Tercatat di riwayat versi.">
              {({ invalid, ...control }) => <textarea {...control} rows={3} value={workflowDraft.reason} onChange={(event) => setWorkflowDraft((now) => ({ ...now, reason: event.target.value }))} disabled={act.running !== null} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
            </FormField>
          ) : null}
          {ACTION_WORDS[dialog.action].schedule ? (
            <FormField label="Jadwalkan terbit (opsional)" error={act.problems.schedule} hint="Kosong berarti dapat diterbitkan segera setelah disetujui. Harus di masa depan. Aplikasi tidak menerbitkan sendiri: publisher menekan Terbitkan pada waktunya.">
              {({ invalid, ...control }) => <input {...control} type="datetime-local" value={workflowDraft.schedule} onChange={(event) => setWorkflowDraft((now) => ({ ...now, schedule: event.target.value }))} disabled={act.running !== null} aria-invalid={invalid ? 'true' : undefined} className={FIELD} />}
            </FormField>
          ) : null}
        </ConfirmDialog>
      ) : null}
      {shown && dialog.type === 'access' ? (
        <ConfirmDialog
          title="Konfirmasi: ubah siapa yang boleh membaca"
          description={`Perubahan dicatat atas nama Anda untuk dokumen #${document.documentId}. Periksa sebelum mengonfirmasi.`}
          facts={[{ label: 'Dokumen', value: `#${document.documentId} · ${document.title}` }, { label: 'Sekarang', value: accessWord(document.accessClass) }, { label: 'Menjadi', value: accessWord(effectiveDocDraft.accessClass) }]}
          consequences={['Pengaturan ini berlaku untuk SEMUA versi dokumen sekaligus, termasuk yang sudah terbit.', 'Nasabah yang tidak berhak menurut pengaturan baru langsung tidak dapat membaca dokumen ini.', 'Izin baca yang sudah ada tidak dihapus, tetapi hanya berlaku selama dokumen yang diatur "Hanya yang diberi izin baca".']}
          confirmLabel="Ya, ubah siapa yang boleh membaca"
          destructive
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
          title="Konfirmasi: beri izin baca"
          description={`Izin baca dicatat atas nama Anda untuk dokumen #${document.documentId}.`}
          facts={[{ label: 'Dokumen', value: `#${document.documentId} · ${document.title}` }, { label: 'ID pengguna (persis)', value: String(dialog.body.userId) }, { label: 'Berlaku', value: `${dialog.body.validFrom ? formatInstant(dialog.body.validFrom) : 'sekarang'} ${dialog.body.validUntil ? `sampai ${formatInstant(dialog.body.validUntil)}` : 'tanpa batas akhir (sampai dicabut)'}` }]}
          consequences={['Pengguna itu dapat membaca dan mengunduh versi yang terbit selama izin baca berlaku.', 'Server memeriksa apakah pengguna itu ada dan boleh diberi akses; aplikasi tidak menampilkan profilnya.', 'Anda dapat mencabutnya kapan saja; pencabutan berlaku seketika.']}
          confirmLabel="Ya, beri izin baca"
          allowed={allowed && same && document.accessClass === 'ENTITLED'}
          notAllowedText="Keadaan dokumen berubah (misalnya siapa yang boleh membaca) atau peran Anda berubah. Tutup dialog ini dan tinjau lagi."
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
          title={`Konfirmasi: cabut izin #${dialog.grant.grantId}`}
          description="Pencabutan dicatat atas nama Anda dan berlaku seketika."
          facts={[{ label: 'Dokumen', value: `#${document.documentId} · ${document.title}` }, { label: 'Izin baca', value: `#${dialog.grant.grantId} · ${maskUsername(dialog.grant.username)} (ID ${dialog.grant.userId})` }, { label: 'Berlaku', value: durationOf(dialog.grant) }]}
          consequences={['Pengguna itu langsung tidak dapat membaca atau mengunduh dokumen ini lagi.', 'Izin baca lain tidak berubah.']}
          confirmLabel={`Ya, cabut izin #${dialog.grant.grantId}`}
          destructive
          allowed={allowed && liveGrant !== null && liveGrant !== undefined && liveGrant.revokedAt === null}
          notAllowedText="Izin baca ini sudah dicabut atau peran Anda berubah. Tutup dialog ini dan muat ulang."
          submitting={act.running === 'revoke'}
          refusal={refusalFor('revoke')}
          onConfirm={sendRevoke}
          onClose={closeDialog}
          onRefresh={reload}
          returnFocusId={DOCUMENT_HEADING_ID}
        >
          <FormField label="Alasan pencabutan" required error={act.problems.reason} hint="Paling banyak 400 karakter dan 400 byte.">
            {({ invalid, ...control }) => <textarea {...control} rows={3} value={revokeReason} onChange={(event) => setRevokeReason(event.target.value)} disabled={act.running !== null} autoComplete="off" aria-invalid={invalid ? 'true' : undefined} className={AREA} />}
          </FormField>
        </ConfirmDialog>
      ) : null}
    </>
  );
}
