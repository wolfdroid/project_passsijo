import { EmptyState, ErrorState, LoadingState, Reveal, StaleNotice } from '../../components/index.js';
import { describeSectionError } from '../dashboard/dashboardModel.js';
import { OrderDetailPage } from './OrderDetailPage.jsx';
import { OrderLink } from './OrderLink.jsx';
import { useLanguage, useT } from '../../i18n/index.js';
import { ORDERS_MESSAGES } from './messages.js';


function Back() {
  const t = useT(ORDERS_MESSAGES);
  return <OrderLink to="/app/orders">{t('detail.back')}</OrderLink>;
}

/**
 * The order detail by the state of its read (Batch 11b): loading (a heading and a loading state: nothing of another order), failed (a safe sentence and a retry), not found (an order that does
 * not exist, or that belongs to another account or run: the same words, nothing of it shown), no account or run to read for, or the order. It draws what it is given and fetches nothing.
 *
 * @param {{ cancelAction?: { onCancel: () => void, onStatus: () => void, pending: boolean, note: string | null } | null, section: { status: 'loading' | 'error' | 'notFound' | 'unavailable' | 'ready', reason?: string, error?: any, retry?: () => void, retrying?: boolean, stale?: boolean, refresh?: () => void, data?: { order: object, funds?: object | null, fills?: object[] | null, events?: object[] | null } } }} props
 */
export function OrderDetailScreen({ section, cancelAction = null }) {
  return <Reveal status={section.status}><ScreenBody section={section} cancelAction={cancelAction} /></Reveal>;
}

function ScreenBody({ section, cancelAction }) {
  const t = useT(ORDERS_MESSAGES);
  const language = useLanguage();
  if (section.status === 'ready') {
    return (
      <div className="flex flex-col gap-6">
        {/* The last update failed: the order below is the last one that was read (the same order, account and run), and it may be out of date. Nothing was changed by guessing. */}
        {section.stale ? <StaleNotice message={t('detail.stale')} onRefresh={section.refresh} /> : null}
        <OrderDetailPage order={section.data.order} cancelAction={cancelAction} funds={section.data.funds ?? null} fills={section.data.fills ?? null} events={section.data.events ?? null} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4">
      <h1 className="text-page font-bold text-ink">{t(section.status === 'notFound' ? 'detail.notFound' : 'detail.title')}</h1>
      {section.status === 'loading' ? <LoadingState label={t('detail.loading')} shape="figure" rows={6} /> : null}
      {section.status === 'error' ? (
        <>
          <ErrorState title={t('detail.error')} message={describeSectionError(section.error, language)} requestId={section.error?.requestId ?? null} onRetry={section.retry} retrying={section.retrying === true} />
          <div><Back /></div>
        </>
      ) : null}
      {section.status === 'notFound' ? <EmptyState title={t('detail.notFoundTitle')} description={t('detail.notFoundText')} action={<Back />} /> : null}
      {section.status === 'unavailable' ? <EmptyState title={t(section.reason === 'noAccount' ? 'detail.noAccount' : 'detail.noRun')} action={<Back />} /> : null}
    </div>
  );
}
