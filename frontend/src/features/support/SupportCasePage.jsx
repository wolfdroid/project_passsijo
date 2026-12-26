import { useLayoutEffect, useRef } from 'react';
import { Button, ErrorState, LoadingState, Timestamp } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { SUPPORT_MESSAGES } from './messages.js';
import { CaseStatusBadge } from './CaseStatusBadge.jsx';
import { SupportCard } from './SupportCard.jsx';
import { SupportLink } from './SupportLink.jsx';
import { SupportReplyForm } from './SupportReplyForm.jsx';
import { SupportThread } from './SupportThread.jsx';

function Fact({ label, children }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-caption text-ink-2">{label}</dt>
      <dd className="min-w-0 text-body text-ink [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

/**
 * One case of the customer (Batch 19b). DERIVED from the design system: FigCraft has no screen for it (decision D-S2). The link back, the number and the status in words, the subject, the facts the contract gives (topic,
 * when it was opened, when the team first answered, when it was finished, the order it is about) and the history. It shows NOTHING the customer is not given: no staff name, no internal note, no history of status changes,
 * no attachment, no button that closes or reopens the case. A reply form exists only while the case takes replies (OPEN, ASSIGNED). A missing case and the case of another customer are the same page, in the same words. It fetches nothing.
 *
 * @param {{ view: object }} props `view` from useSupportCase
 */
export function SupportCasePage({ view, reply }) {
  const headingRef = useRef(null);
  const t = useT(SUPPORT_MESSAGES);
  const status = view.status;
  const data = view.data;
  // a layout effect: the heading is focused in the same commit that draws it (no frame in which the page is drawn and focus is still elsewhere)
  useLayoutEffect(() => {
    if (status === 'ready' || status === 'missing') headingRef.current?.focus();
  }, [status]);

  const back = <SupportLink to="/app/support">{t('back')}</SupportLink>;

  if (status === 'missing') {
    return (
      <div className="flex flex-col gap-6">
        <div>{back}</div>
        <SupportCard labelledBy="kasus-tidak-ditemukan">
          <h1 id="kasus-tidak-ditemukan" ref={headingRef} tabIndex={-1} className="text-section font-bold text-ink">{t('missing.title')}</h1>
          <p role="status" className="mt-2 text-body text-ink-2">{t('missing.text')}</p>
        </SupportCard>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <div>{back}</div>
      {status === 'loading' || status === 'error' ? <h1 className="sr-only">{t('case.title')}</h1> : null}
      {status === 'loading' ? <LoadingState label={t('loading')} shape="text" rows={5} className="min-h-[240px]" /> : null}
      {status === 'error' ? (
        <ErrorState title={t('loadError')} message={view.errorMessage} requestId={view.error?.requestId ?? null} onRetry={view.retry} retrying={view.retrying} />
      ) : null}
      {status === 'ready' ? (
        <>
          {view.stale ? <p role="status" className="rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('case.stale')}</p> : null}
          <SupportCard labelledBy="kasus-title">
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-label text-ink-2">
              <span>{t('case.number')}<span className="break-all text-ink">{data.number}</span></span>
              <CaseStatusBadge label={data.statusLabel} tone={data.statusTone} />
            </p>
            <h1 id="kasus-title" ref={headingRef} tabIndex={-1} className="mt-3 min-w-0 text-section font-bold text-ink [overflow-wrap:anywhere]">{data.subject}</h1>
            <p className="mt-2 text-body text-ink-2">{data.statusHint}</p>
            <dl className="mt-6 grid gap-4 sm:grid-cols-2">
              <Fact label={t('fact.topic')}>{data.categoryLabel}</Fact>
              <Fact label={t('fact.opened')}><Timestamp value={data.openedAt} /></Fact>
              <Fact label={t('fact.firstReply')}><Timestamp value={data.firstRespondedAt} placeholder={t('fact.noReply')} /></Fact>
              {!data.ongoing ? <Fact label={t('fact.resolved')}><Timestamp value={data.resolvedAt} placeholder={t('fact.notRecorded')} /></Fact> : null}
              {data.orderId !== null ? <Fact label={t('fact.order')}>{t('fact.orderNo', { id: data.orderId })}</Fact> : null}
              {data.paperTransferId !== null ? <Fact label={t('fact.transfer')}>{t('fact.transferNo', { id: data.paperTransferId })}</Fact> : null}
            </dl>
          </SupportCard>
          <SupportThread messages={data.messages} ongoing={data.ongoing} />
          {data.ongoing ? <SupportReplyForm reply={reply} /> : null}
          <div className="flex justify-start"><Button variant="secondary" onClick={view.retry} loading={view.retrying} loadingLabel={t('reloading')}>{t('case.reload')}</Button></div>
        </>
      ) : null}
    </div>
  );
}
