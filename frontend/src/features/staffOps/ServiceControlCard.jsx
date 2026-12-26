import { Button, Disclosure } from '../../components/index.js';
import { useLanguage, useT } from '../../i18n/index.js';
import { STAFF_MESSAGES } from '../staff/messages.js';
import { CARD, CardHead, FactRows, SwitchState } from '../staff/StaffParts.jsx';
import { OPS_MESSAGES } from './messages.js';
import { describeLastChange, SERVICE_ICONS, serviceWord, switchWord } from './staffOpsModel.js';

/**
 * One switch (FigCraft s60): the service, whether it is on, and the newest change the server reports (never an invented history); its reason, its code and what a change does are one press away. The action button exists ONLY when the user's
 * grants allow this service; otherwise the card says it is read only. The button names the service and the action. It only calls `onSwitch`.
 * @param {{ control: { serviceCode: string, enabled: boolean, lastChange: object | null }, canSwitch: boolean, disabled: boolean, onSwitch: (serviceCode: string, action: 'ENABLE' | 'DISABLE') => void }} props
 */
export function ServiceControlCard({ control, canSwitch, disabled, onSwitch }) {
  const t = useT(OPS_MESSAGES);
  const shared = useT(STAFF_MESSAGES);
  const language = useLanguage();
  const { serviceCode, enabled, lastChange } = control;
  const action = enabled ? 'DISABLE' : 'ENABLE';
  return (
    <li className={`${CARD} flex flex-col gap-2`}>
      <CardHead icon={SERVICE_ICONS[serviceCode]} tone={enabled ? 'calm' : 'attention'} title={serviceWord(serviceCode, language)} level="h3"><SwitchState enabled={enabled} /></CardHead>
      <p className="text-label text-ink">{t(`about.${serviceCode}`)}</p>
      <p className="text-caption text-ink-2">{describeLastChange(lastChange, language)}</p>
      <Disclosure label={shared('details')}>
        {lastChange ? <p className="min-w-0 break-words text-label text-ink-2">{t('change.reason', { reason: lastChange.reason })}</p> : null}
        <FactRows rows={[{ label: t('effect'), value: t(`effect.${serviceCode}`) }, { label: t('code'), value: <span className="break-all">{serviceCode}</span> }]} />
      </Disclosure>
      <div className="mt-auto flex min-h-11 items-center">
        {canSwitch ? <Button variant="secondary" fullWidth disabled={disabled} onClick={() => onSwitch(serviceCode, action)}>{switchWord(serviceCode, action, language)}</Button> : <p className="text-label text-ink-2">{t('readOnly')}</p>}
      </div>
    </li>
  );
}
