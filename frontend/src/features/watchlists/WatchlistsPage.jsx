import { Button, EmptyState, ErrorState, InlineNotice, LoadingState, Reveal, StaleNotice } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { WATCHLIST_MESSAGES } from './messages.js';
import { Card } from './Card.jsx';
import { WatchlistCard } from './WatchlistCard.jsx';

/**
 * The customer "Kelola pantauan" page (FigCraft s43), as presentation: the title and sentence, the notice about the last write, and one card per list. A watchlist belongs to the USER
 * (not to an account or run), so there is no account box here. It draws the state of the read it is given and fetches nothing: every button only calls a callback of the controller.
 * With no list at all the user is offered "Buat daftar Pantauan Utama" (a deliberate action; nothing is created by opening this page).
 *
 * @param {{ view: ReturnType<typeof import('./useWatchlistsPage.js').useWatchlistsPage> }} props
 */
export function WatchlistsPage({ view }) {
  const { lists, picker, notice, busy } = view;
  const writing = busy !== null;
  const t = useT(WATCHLIST_MESSAGES);
  return (
    <div className="flex flex-col gap-6">
      <header className="mt-2">
        <h1 className="text-page font-bold text-ink">{t('title')}</h1>
        <p className="mt-1 text-body text-ink-2">{t('lead')}</p>
      </header>

      {notice ? (
        <InlineNotice tone={notice.tone} onDismiss={view.onDismissNotice} action={notice.recheck ? { label: t('recheck'), onClick: view.onRecheck } : undefined}>{notice.text}</InlineNotice>
      ) : null}
      {writing ? <p role="status" className="text-label text-ink-2">{t(busy.kind === 'remove' ? 'busy.remove' : busy.kind === 'create' ? 'busy.create' : 'busy.add')}</p> : null}

      <Reveal status={lists.status} className="flex flex-col gap-6">
        {lists.status === 'loading' ? <LoadingState label={t('loading')} /> : null}
        {lists.status === 'error' ? <ErrorState title={t('loadError')} message={lists.errorMessage} requestId={lists.error?.requestId ?? null} onRetry={lists.retry} retrying={lists.retrying} /> : null}
        {lists.status === 'empty' ? (
          <Card label={t('empty.label')}>
            <EmptyState embedded title={t('empty.title')} description={t('empty.text')} action={<Button onClick={view.onCreateDefault} disabled={writing} loading={busy?.kind === 'create'} loadingLabel={t('empty.creating')}>{t('empty.create')}</Button>} />
          </Card>
        ) : null}
        {lists.status === 'ready' ? (
          <>
            {lists.stale ? <StaleNotice onRefresh={lists.retry} refreshing={lists.retrying} /> : null}
            {lists.cards.map((card) => (
              <WatchlistCard
                key={card.watchlistId}
                card={card}
                busy={writing}
                picker={picker !== null && picker.watchlistId === card.watchlistId ? picker : null}
                onOpenPicker={() => view.onOpenPicker(card.watchlistId)}
                onClosePicker={view.onClosePicker}
                onPickerPage={view.onPickerPage}
                onAdd={(instrument) => view.onAdd(card.watchlistId, instrument)}
                onRemove={(item) => view.onRemove(card.watchlistId, item)}
              />
            ))}
          </>
        ) : null}
      </Reveal>
    </div>
  );
}
