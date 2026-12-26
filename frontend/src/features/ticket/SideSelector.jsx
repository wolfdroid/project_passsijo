import { useId } from 'react';
import { cx } from '../../utils/cx.js';
import { useT } from '../../i18n/index.js';
import { TICKET_MESSAGES } from './messages.js';


const SIDES = Object.freeze(['BUY', 'SELL']);

/**
 * The Beli / Jual switch of the order ticket (molecule; FigCraft "Beli | Jual"). It is two native radio buttons in a named group, so the keyboard (arrows, Tab) and a screen reader work as everywhere:
 * the chosen side is the checked radio AND the bold word on the lifted segment (green for Beli, red for Jual; never colour alone), the focus is drawn on the segment. It is controlled: it only reports the choice. Choosing a side is
 * a LOCAL change of how the ticket looks (the labels and the third row); it sends nothing and decides nothing.
 *
 * @param {{ value: 'BUY' | 'SELL', onChange: (side: 'BUY' | 'SELL') => void }} props
 */
export function SideSelector({ value, onChange }) {
  const group = useId();
  const t = useT(TICKET_MESSAGES);
  return (
    <fieldset className="mt-6 min-w-0 border-0 p-0">
      <legend className="sr-only">{t('side.legend')}</legend>
      <div className="relative inline-flex w-full rounded-pill bg-disabled p-1">
        {/* The lifted segment: it slides to the chosen side (both are equally wide). The radio and the bold word change at once. */}
        <span aria-hidden="true" className={cx('mo-thumb absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-pill shadow-card', value === 'SELL' ? 'bg-loss-soft' : 'bg-gain-soft')} style={{ transform: value === 'SELL' ? 'translateX(100%)' : 'translateX(0)' }} />
        {SIDES.map((side) => (
          <label
            key={side}
            className={cx(
              'mo-tint focus-ring-within relative flex min-h-12 flex-1 cursor-pointer items-center justify-center rounded-pill px-4 text-body',
              value === side ? cx('font-bold', side === 'SELL' ? 'text-loss' : 'text-gain') : 'text-ink-2 hover:text-ink',
            )}
          >
            <input type="radio" name={group} value={side} checked={value === side} onChange={() => onChange(side)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
            {t(`side.${side}`)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
