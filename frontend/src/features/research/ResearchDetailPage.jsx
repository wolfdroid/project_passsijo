import { useLayoutEffect, useRef } from 'react';
import { Button, ErrorState, InlineNotice, LoadingState, StatusBadge, Timestamp } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { RESEARCH_MESSAGES } from './messages.js';
import { ResearchAuthors } from './ResearchAuthors.jsx';
import { ResearchDownload } from './ResearchDownload.jsx';
import { ResearchLink } from './ResearchLink.jsx';
import { ResearchPanel } from './ResearchPanel.jsx';
import { ResearchStocks } from './ResearchStocks.jsx';
import { ResearchVersionList } from './ResearchVersionList.jsx';

function Fact({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption text-ink-2">{label}</dt>
      <dd className="min-w-0 text-body text-ink [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/**
 * One research document (FigCraft s26; Batch 20b). METADATA FIRST: the design shows the text of the article, but the contract has none (decision D-R1), so nothing is written in its place. The title and the facts the server gives (type, publisher, access,
 * the version on screen, its day and reporting period, the licence reference), the authors, "Lampiran" (the PDF, where the content is), the stocks it names, and "Riwayat versi". A card says in words that the content is the PDF, so the page never looks like
 * an article that failed to load. A document that does not exist and one this customer may not read are the same page. Trading ideas are not shown (D-R3). It fetches nothing.
 *
 * @param {{ view: object, download: { busy: string | null, notice: object | null, download: Function, clearNotice: () => void }, versionNo: number | null }} props `view` from useResearchDetail
 */
export function ResearchDetailPage({ view, download }) {
  const headingRef = useRef(null);
  const t = useT(RESEARCH_MESSAGES);
  const status = view.status;
  // a layout effect: the heading is focused in the same commit that draws it
  useLayoutEffect(() => {
    if (status === 'ready' || status === 'missing') headingRef.current?.focus();
  }, [status]);

  const back = <ResearchLink to="/app/research">{t('back')}</ResearchLink>;

  if (status === 'missing') {
    return (
      <div className="flex flex-col gap-6">
        <div>{back}</div>
        <ResearchPanel labelledBy="riset-tidak-ditemukan">
          <h1 id="riset-tidak-ditemukan" ref={headingRef} tabIndex={-1} className="text-section font-bold text-ink">{t('missing.title')}</h1>
          <p role="status" className="mt-2 text-body text-ink-2">{t('missing.text')}</p>
        </ResearchPanel>
      </div>
    );
  }

  const data = view.data;
  const selected = data?.selected ?? null;
  return (
    <div className="flex flex-col gap-6">
      <div>{back}</div>
      {status === 'loading' || status === 'error' ? <h1 className="sr-only">{t('detail.title')}</h1> : null}
      {status === 'loading' ? <LoadingState label={t('loading')} shape="text" rows={5} className="min-h-[240px]" /> : null}
      {status === 'error' ? <ErrorState title={t('loadError')} message={view.errorMessage} requestId={view.error?.requestId ?? null} onRetry={view.retry} retrying={view.retrying} /> : null}
      {status === 'ready' ? (
        <>
          {view.stale ? <p role="status" className="rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('detail.stale')}</p> : null}
          {view.versionMissing ? <InlineNotice tone="info">{t('detail.versionMissing')}</InlineNotice> : null}
          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,3fr)]">
            <div className="flex min-w-0 flex-col gap-6">
              <ResearchPanel labelledBy="riset-title">
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label text-ink-2">
                  <StatusBadge tone="netral">{data.typeLabel}</StatusBadge>
                  <span className="[overflow-wrap:anywhere]">{data.publisher}</span>
                </p>
                <h1 id="riset-title" ref={headingRef} tabIndex={-1} className="mt-3 min-w-0 text-section font-bold text-ink [overflow-wrap:anywhere]">{data.title}</h1>
                {selected ? (
                  <p className="mt-2 text-body text-ink-2">{t('detail.version', { no: selected.versionNo })}<Timestamp kind="datetime" value={selected.publishedAt} />. {selected.statusLabel}.</p>
                ) : (
                  <p className="mt-2 text-body text-ink-2">{t(view.versionState === 'loading' ? 'detail.versionLoading' : view.versionState === 'error' ? 'detail.versionError' : 'detail.noVersion')}</p>
                )}
                {view.versionState === 'error' ? <div className="mt-3"><Button variant="secondary" onClick={view.retry}>{t('retry')}</Button></div> : null}
                <dl className="mt-6 grid gap-4 sm:grid-cols-2">
                  <Fact label={t('fact.type')}>{data.typeLabel}</Fact>
                  <Fact label={t('fact.publisher')}>{data.publisher}</Fact>
                  <Fact label={t('fact.access')}>{data.accessLabel}</Fact>
                  {selected?.reportingPeriod ? <Fact label={t('fact.period')}>{selected.reportingPeriod}</Fact> : null}
                  {data.licenseReference ? <Fact label={t('fact.license')}>{data.licenseReference}</Fact> : null}
                </dl>
              </ResearchPanel>
              {selected ? (
                <ResearchPanel labelledBy="penulis-title">
                  <h2 id="penulis-title" className="text-section text-ink">{t('detail.authors')}</h2>
                  <div className="mt-3"><ResearchAuthors authors={selected.authors} /></div>
                </ResearchPanel>
              ) : null}
            </div>
            <div className="flex min-w-0 flex-col gap-6">
              {selected ? <ResearchDownload document={data} version={selected} busy={download.busy} notice={download.notice} onDownload={download.download} onDismiss={download.clearNotice} /> : null}
              <ResearchStocks stocks={view.stocks} />
              <ResearchVersionList documentId={data.id} versions={data.versions} selectedNo={selected?.versionNo ?? null} />
            </div>
          </div>
          <p className="text-caption text-ink-2">{t('detail.learning')}</p>
          <div className="flex justify-start"><Button variant="secondary" onClick={view.retry} loading={view.retrying} loadingLabel={t('reloading')}>{t('detail.reload')}</Button></div>
        </>
      ) : null}
    </div>
  );
}
