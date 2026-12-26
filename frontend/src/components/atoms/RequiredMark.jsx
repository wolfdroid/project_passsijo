import { useT } from '../../i18n/index.js';
import { COMPONENT_MESSAGES } from '../messages.js';

/** The mark of a required field: an asterisk for the eye, "(wajib)" / "(required)" for a screen reader. */
export function RequiredMark() {
  const t = useT(COMPONENT_MESSAGES);
  return (
    <>
      <span className="sr-only"> {t('required')}</span>
      <span aria-hidden="true" className="ml-1 font-bold text-loss">*</span>
    </>
  );
}
