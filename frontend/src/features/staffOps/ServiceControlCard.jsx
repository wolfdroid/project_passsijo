import { Button, StatusBadge } from '../../components/index.js';
import { ACTION_WORDS, SERVICE_INFO, describeLastChange } from './staffOpsModel.js';

/**
 * One switch (FigCraft s60): the service, whether it is on, the newest change the server reports (never an invented history) and what a change does. The action button exists ONLY when the user's grants allow this service; otherwise
 * the card says it is read only and has no button. The button names the service and the action. It only calls `onSwitch`.
 * @param {{ control: { serviceCode: string, enabled: boolean, lastChange: object | null }, canSwitch: boolean, disabled: boolean, onSwitch: (serviceCode: string, action: 'ENABLE' | 'DISABLE') => void }} props
 */
export function ServiceControlCard({ control, canSwitch, disabled, onSwitch }) {
  const info = SERVICE_INFO[control.serviceCode];
  const action = control.enabled ? 'DISABLE' : 'ENABLE';
  return (
    <li className="flex min-w-0 flex-col gap-3 rounded-card bg-panel p-5 shadow-card sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sub font-bold text-ink">{info.label}</h3>
        <StatusBadge tone={control.enabled ? 'aktif' : 'turun'}>{control.enabled ? 'Menyala' : 'Mati'}</StatusBadge>
      </div>
      <p className="break-all font-mono text-caption text-ink-2">{control.serviceCode}</p>
      <p className="text-label text-ink-2">{info.about}</p>
      <p className="text-label text-ink">{describeLastChange(control.lastChange)}</p>
      {control.lastChange ? <p className="min-w-0 break-words text-caption text-ink-2">Alasan terakhir: {control.lastChange.reason}</p> : null}
      <p className="text-caption text-ink-2">{info.effect}</p>
      {canSwitch ? (
        <div><Button variant="secondary" disabled={disabled} onClick={() => onSwitch(control.serviceCode, action)}>{`${ACTION_WORDS[action].verb} ${info.label}`}</Button></div>
      ) : (
        <p className="text-caption text-ink-2">Hanya baca: peran Anda tidak dapat mengubah layanan ini.</p>
      )}
    </li>
  );
}
