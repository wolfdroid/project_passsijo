import { Button, InlineNotice, Timestamp } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { openVersionOf, workflowStepsFor } from '../../utils/staffResearchPermissions.js';
import { CARD, CardHead, FactRows, GOLDEN, PAGE, PageTop, ReadState, RefusalAlert, RoleLine, TabBar, UncertainNotice } from '../staff/StaffParts.jsx';
import { DocumentForm } from './DocumentForm.jsx';
import { GrantsSection } from './GrantsSection.jsx';
import { RESEARCH_MESSAGES } from './messages.js';
import { accessAbout, accessWord, DOCUMENT_TABS, docStatusWord, historyOf, stageGuideOf, typeWord, versionStatusWord } from './staffResearchModel.js';
import { VersionCard } from './VersionCard.jsx';
import { VersionEvents } from './VersionEvents.jsx';
import { VersionForm } from './VersionForm.jsx';
import { VersionStageGuide } from './VersionStageGuide.jsx';

export const DOCUMENT_HEADING_ID = 'staff-research-document-heading';
const TABS_ID = 'research-doc';

/** What came of the last write, next to the thing it was about. "Tercatat" only after the server confirmed; "Belum pasti" is never worded as done or as failed, and offers the one safe action: read again. */
function Notice({ notice, ...rest }) {
  const t = useT(RESEARCH_MESSAGES);
  if (!notice) return null;
  if (notice.kind === 'success') return <InlineNotice tone="success" onDismiss={rest.onDismiss}>{t(`done.${notice.action}`)}</InlineNotice>;
  return <UncertainNotice {...rest}>{t(`uncertain.${notice.action}`)}</UncertainNotice>;
}

/** The stage of the version that is in preparation (or the newest one), and the details of the document with the form to change them. */
function SummaryTab({ document, user, canWrite, act, doc, onTab }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const focus = openVersionOf(document) ?? document.versions[document.versions.length - 1] ?? null;
  const guide = focus ? stageGuideOf(focus, user, { steps: workflowStepsFor(focus, user), submitter: focus.events.find((event) => event.eventType === 'SUBMITTED')?.actorUsername ?? null }, language) : null;
  const facts = [
    { label: t('type'), value: typeWord(document.documentType, language) },
    { label: t('who'), value: accessWord(document.accessClass, language) },
    { label: t('publisher'), value: document.publisher },
    { label: t('licence'), value: document.licenseReference },
    { label: t('symbols'), value: document.symbols.length === 0 ? t('none') : document.symbols.join(', ') },
    { label: t('created'), value: <Timestamp value={document.createdAt} /> },
    ...(document.canonicalUrl ? [{ label: t('source'), value: document.canonicalUrl }] : []),
  ];
  return (
    <>
      <RoleLine area="research">{t(canWrite ? 'role' : 'roleGone')}</RoleLine>
      <div className={GOLDEN}>
        <section aria-labelledby="research-stage" className={`${CARD} flex flex-col gap-4`}>
          <CardHead icon="trending-up" id="research-stage" title={t('one.stage')} />
          {focus ? (
            <>
              {guide ? <VersionStageGuide guide={guide} /> : <p className="text-body text-ink-2">{t('now.other', { version: focus.versionNo, status: versionStatusWord(focus.status, language) })}</p>}
              <Button variant="secondary" onClick={() => onTab('versi')} className="sm:min-w-64 sm:self-start">{t('one.openVersion', { version: focus.versionNo })}</Button>
            </>
          ) : <p className="text-body text-ink-2">{t('one.none')}</p>}
        </section>
        <section aria-labelledby="research-details" className={`${CARD} flex flex-col gap-4`}>
          <CardHead icon="description" id="research-details" title={t('one.details')} />
          {canWrite && doc.open ? (
            <>
              <DocumentForm draft={doc.draft} onDraft={doc.onDraft} problems={act.problems} disabled={act.running !== null} submitting={act.running === 'document'} submitLabel={t('one.save')} onSubmit={doc.onSubmit} accessChanged={doc.accessChanged} />
              <Button variant="secondary" onClick={doc.onClose} disabled={act.running !== null} className="sm:min-w-52 sm:self-start">{t('one.close')}</Button>
            </>
          ) : <FactRows rows={facts} />}
          {canWrite && !doc.open ? <Button variant="secondary" fullWidth onClick={doc.onOpen} disabled={act.running !== null}>{t('one.edit')}</Button> : null}
        </section>
      </div>
    </>
  );
}

/** Every version, newest first, and the form of a new or changed one. */
function VersionsTab({ document, user, canWrite, act, tools, authorsRead, version, onStep }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const busy = act.running !== null;
  const open = openVersionOf(document);
  return (
    <section aria-labelledby="research-versions" className="flex min-w-0 flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <h2 id="research-versions" className="text-sub font-bold text-ink">{t('ver.list', { count: document.versions.length })}</h2>
          <p className="text-label text-ink-2">{canWrite && open && version.form === null ? t('ver.open', { version: open.versionNo, status: versionStatusWord(open.status, language) }) : t(document.versions.length === 0 ? 'ver.none' : 'ver.hint')}</p>
        </div>
        {canWrite && !open && version.form === null ? <Button variant="secondary" onClick={version.onOpenCreate} disabled={busy} className="sm:min-w-52">{t('ver.create')}</Button> : null}
      </div>
      {canWrite && version.form !== null ? (
        <div className={GOLDEN}>
          <VersionForm mode={version.form.mode} withLessons={document.documentType === 'EDUCATION'} draft={version.form.draft} onDraft={version.onDraft} problems={act.problems} authorsRead={authorsRead} upload={version.upload} disabled={busy} submitting={act.running === 'version'} onSubmit={version.onSubmit} onCancel={version.onClose} />
          <section aria-labelledby="research-version-notes" className={`${CARD} flex flex-col gap-3`}>
            <CardHead icon="info" id="research-version-notes" title={t('form.notes')} level="h3" />
            <ul className="flex list-disc flex-col gap-2 pl-5 text-label text-ink-2">{[1, 2, 3].map((line) => <li key={line}>{t(`form.note${line}`)}</li>)}</ul>
          </section>
        </div>
      ) : null}
      <ul className="flex flex-col gap-4">
        {[...document.versions].reverse().map((item) => (
          <VersionCard key={item.versionNo} version={item} user={user} onStep={(action) => onStep(item.versionNo, action)} onEdit={() => version.onOpenEdit(item)} onDownload={() => tools.download({ documentId: document.documentId, versionNo: item.versionNo, sha256: item.sha256 })} onCheckFile={() => tools.checkFile(item.file.fileId)} downloading={tools.busy === `${document.documentId}:${item.versionNo}`} checking={tools.checking === item.file?.fileId} checked={item.file ? (tools.files[item.file.fileId] ?? null) : null} disabled={!canWrite || busy} />
        ))}
      </ul>
      {tools.fileError && document.versions.some((item) => item.file?.fileId === tools.fileError.fileId) ? <InlineNotice tone="error">{tools.fileError.text}</InlineNotice> : null}
    </section>
  );
}

/** Who may read the document: its setting, and the reading permissions of an ENTITLED one (a customer's permission, never a staff role). */
function AccessTab({ document, canWrite, act, grantsRead, grant }) {
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  return (
    <>
      <section aria-labelledby="research-who" className={`${CARD} flex flex-col gap-3`}>
        <CardHead icon="lock" id="research-who" title={t('who')} />
        <p className="text-body text-ink"><span className="font-bold">{accessWord(document.accessClass, language)}.</span> {accessAbout(document.accessClass, language)}</p>
        <p className="text-label text-ink-2">{t('who.allVersions')} {t('who.two')}</p>
      </section>
      <GrantsSection accessClass={document.accessClass} read={grantsRead} draft={grant.draft} onDraft={grant.onDraft} problems={act.problems} canWrite={canWrite} disabled={act.running !== null} onReview={grant.onReview} onRevoke={grant.onRevoke} />
    </>
  );
}

/** Every workflow event of the document, newest first. */
function HistoryTab({ document }) {
  const t = useT(RESEARCH_MESSAGES);
  const history = historyOf(document);
  return (
    <section aria-labelledby="research-history" className={`${CARD} flex flex-col gap-3`}>
      <CardHead icon="history" id="research-history" title={t('history.title')} />
      <p className="text-label text-ink-2">{t('history.lead')}</p>
      {history.length === 0 ? <p className="text-body text-ink-2">{t('history.none')}</p> : <VersionEvents events={history} />}
    </section>
  );
}

const PANELS = Object.freeze({ ringkasan: SummaryTab, versi: VersionsTab, akses: AccessTab, riwayat: HistoryTab });

/**
 * Dokumen riset (FigCraft s73 and s74), drawn from what it is given: the document and its details (and the form to change them), every version with its workflow, the form of a new or changed version, and the access grants. Nothing is fetched here
 * and nothing is sent: the buttons call the functions it is given. A read that now says 404 shows NOTHING of the older answer.
 * @param {{ read: object, user: object | null, canWrite: boolean, act: object, tools: object, authorsRead: object, grantsRead: object, doc: { draft: object, onDraft: (patch: object) => void, open: boolean, onOpen: () => void, onClose: () => void, onSubmit: () => void, accessChanged: boolean }, version: { form: object | null, onDraft: (patch: object) => void, onOpenCreate: () => void, onOpenEdit: (version: object) => void, onClose: () => void, onSubmit: () => void, upload: object }, onStep: (versionNo: number, action: string) => void, grant: { draft: object, onDraft: (patch: object) => void, onReview: () => void, onRevoke: (grant: object) => void }, showRefusal: boolean, tab: string, onTab: (key: string) => void }} props
 */
export function DocumentPage({ showRefusal, tab = 'ringkasan', onTab = () => {}, ...props }) {
  const { read, act, tools } = props;
  const t = useT(RESEARCH_MESSAGES);
  const language = useLanguage();
  const gone = read.error?.status === 404;
  const ready = read.status === 'ready' && !gone;
  const document = gone ? null : read.data;
  const Panel = PANELS[tab];
  return (
    <div className={PAGE}>
      <PageTop
        headingId={DOCUMENT_HEADING_ID}
        title={document ? document.title : t('one.title')}
        lead={document ? t('one.lead', { id: document.documentId, status: docStatusWord(document.status, language), access: accessWord(document.accessClass, language) }) : null}
        back={{ to: '/staff/riset', label: t('back') }}
        read={ready ? read : null}
      />
      <ReadState read={gone ? { ...read, status: 'error' } : read} loadingLabel={t('loading')} title={t(gone ? 'one.notFound' : 'error')} message={gone ? t('one.notFoundText') : undefined} rows={5} />
      {ready ? (
        <>
          <Notice notice={act.notice} onRefresh={read.retry} refreshing={read.refreshing} onDismiss={act.clearNotice} />
          {tools.notice ? <InlineNotice tone={tools.notice.tone === 'success' ? 'success' : 'error'} onDismiss={tools.clearNotice}>{tools.notice.text}</InlineNotice> : null}
          <RefusalAlert refusal={showRefusal && act.refusal ? act.refusal : null} onRefresh={read.retry} refreshLabel={t('one.reload')} />
          <TabBar tabs={DOCUMENT_TABS.map((item) => ({ ...item, label: t(`tab.${item.key}`) }))} active={tab} onChange={onTab} idBase={TABS_ID} label={t('one.tabs')} />
          <div role="tabpanel" id={`${TABS_ID}-panel-${tab}`} aria-labelledby={`${TABS_ID}-tab-${tab}`} tabIndex={0} className="flex min-w-0 flex-col gap-5 focus:outline-none">
            <Panel {...props} document={document} onTab={onTab} />
          </div>
        </>
      ) : null}
    </div>
  );
}
