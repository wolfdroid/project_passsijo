import { useState } from 'react';
import { Button, EmptyState, ErrorState, InlineNotice, LoadingState, StatusBadge, Timestamp } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { SETTINGS_MESSAGES } from './messages.js';
import { RevokeDeviceDialog } from './RevokeDeviceDialog.jsx';
import { SettingsCard } from './SettingsCard.jsx';

/**
 * The "Perangkat & sesi" tab (FigCraft s31; Batch 17d, decision K4): the devices of the account, "Sesi ini" on the one the server marks as current, and "Keluarkan" ONLY on a device the list proves is another one (the rule is
 * features/settings/settingsModel.js describeDevices; it is explained next to every device that can not be removed). Removing asks for a confirmation first. "Keluar dari semua perangkat sekaligus belum tersedia" is said
 * in words, as in the design. It draws the view it is given and fetches nothing; the buttons only call callbacks.
 *
 * @param {{ view: object }} props `view` from useDeviceManagement: `list`, `busy`, `notice`, `onDismissNotice`, `onRecheck`, `onRevoke`
 */
export function DevicesPanel({ view }) {
  const { list, busy, notice } = view;
  const [target, setTarget] = useState(null);
  const t = useT(SETTINGS_MESSAGES);
  const rows = list.data?.rows ?? [];
  const confirm = () => {
    const device = target;
    setTarget(null);
    view.onRevoke(device.id);
  };

  return (
    <SettingsCard labelledBy="perangkat-title">
      <h2 id="perangkat-title" className="text-section text-ink">{t('devices.title')}</h2>
      <p className="mt-1 text-body text-ink-2">{t('devices.lead')}</p>

      {notice ? <InlineNotice className="mt-4" tone={notice.tone} onDismiss={view.onDismissNotice} action={notice.recheck ? { label: t('recheck'), onClick: view.onRecheck } : undefined}>{notice.text}</InlineNotice> : null}

      {list.status === 'loading' ? <LoadingState embedded label={t('devices.loading')} shape="text" rows={3} className="mt-6 min-h-[200px]" /> : null}
      {list.status === 'error' ? (
        <ErrorState embedded className="mt-6" title={t('devices.error')} message={list.errorMessage} requestId={list.error?.requestId ?? null} onRetry={list.retry} retrying={list.retrying} />
      ) : null}
      {list.status === 'empty' ? <EmptyState embedded className="mt-6" title={t('devices.emptyTitle')} description={t('devices.emptyText')} /> : null}

      {list.status === 'ready' ? (
        <>
          {list.stale ? <p role="status" className="mt-4 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{t('devices.stale')}</p> : null}
          {list.data.currentNotice ? <p role="status" className="mt-4 rounded-md bg-warning-soft px-4 py-3 text-label text-warning">{list.data.currentNotice}</p> : null}
          <ul aria-label={t('devices.list')} className="mo-rows mt-6 divide-y divide-line">
            {rows.map((device) => {
              const removing = busy?.deviceId === device.id;
              const hintId = `perangkat-${device.id}-alasan`;
              return (
                <li key={device.id} className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                      <h3 className="break-words text-body font-bold text-ink">{device.name}</h3>
                      {device.current ? <StatusBadge tone="aktif">{t('devices.current')}</StatusBadge> : null}
                      <StatusBadge tone={device.trusted ? 'netral' : 'menunggu'}>{device.statusLabel}</StatusBadge>
                    </div>
                    <p className="mt-1 text-label text-ink-2">
                      {device.typeLabel} · {t('devices.lastSeen')}<Timestamp value={device.lastSeenAt} placeholder={t('devices.notSeen')} />
                    </p>
                    {!device.revoke.available && device.revoke.reason && !device.current ? <p id={hintId} className="mt-1 text-caption text-ink-2">{device.revoke.reason}</p> : null}
                  </div>
                  {device.current ? (
                    <p className="text-label text-ink-2">{t('devices.useSignOut')}</p>
                  ) : (
                    <Button
                      variant="secondary"
                      disabled={device.revoke.disabled}
                      loading={removing}
                      loadingLabel={t('devices.revoking')}
                      aria-label={t('devices.revokeOf', { name: device.name })}
                      aria-describedby={!device.revoke.available && device.revoke.reason ? hintId : undefined}
                      onClick={() => setTarget(device)}
                    >
                      {t('devices.revoke')}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}

      <p className="mt-6 text-label text-ink-2">{t('devices.allSoon')}</p>

      {target ? <RevokeDeviceDialog device={target} onConfirm={confirm} onClose={() => setTarget(null)} returnFocusId="settings-title" /> : null}
    </SettingsCard>
  );
}
