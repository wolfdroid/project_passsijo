import { useId } from 'react';
import { Button, ModalFrame } from '../../components/index.js';
import { useT } from '../../i18n/index.js';
import { SETTINGS_MESSAGES } from './messages.js';

/**
 * The confirmation before a device is removed (FigCraft s31 "Keluarkan perangkat", decision K4): it names the device, says what happens, and sends nothing itself: "Keluarkan perangkat" only calls `onConfirm`. Escape and "Batal" call `onClose`.
 * @param {{ device: { id: number, name: string, typeLabel: string }, onConfirm: () => void, onClose: () => void, returnFocusId?: string }} props
 */
export function RevokeDeviceDialog({ device, onConfirm, onClose, returnFocusId }) {
  const titleId = useId();
  const descriptionId = useId();
  const t = useT(SETTINGS_MESSAGES);
  return (
    <ModalFrame labelledBy={titleId} describedBy={descriptionId} returnFocusId={returnFocusId} onClose={onClose}>
      <h2 id={titleId} tabIndex={-1} className="text-section text-ink">{t('dialog.title')}</h2>
      <p id={descriptionId} className="text-body text-ink-2">
        <span className="font-bold text-ink">{device.name}</span>{t('dialog.text', { type: device.typeLabel })}
      </p>
      <div className="flex flex-wrap justify-end gap-3">
        <Button variant="secondary" onClick={onClose}>{t('dialog.cancel')}</Button>
        <Button onClick={onConfirm}>{t('dialog.confirm')}</Button>
      </div>
    </ModalFrame>
  );
}
