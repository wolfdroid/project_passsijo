import { useLanguage } from '../../theme';
import { orderStatusInfo } from '../../utils/orders';
import Badge from './Badge';

/** Nada status order (utils/orders) → nada Badge, sama dengan web: menunggu kuning, terisi sebagian teal. */
const TONES = {
  success: 'gain',
  process: 'warning',
  partial: 'active',
  failed: 'loss',
  neutral: 'neutral',
  confirming: 'warning',
};

/**
 * Label status order. Status selalu dengan ikon dan teks, tidak hanya warna (guide §5.3).
 *
 * @param {object} props
 * @param {string} props.status Status order dari server, mis. "PARTIALLY_FILLED".
 * @param {string} [props.changeValue=status] Yang ditandai saat berganti, bila bukan hanya statusnya.
 * @returns {JSX.Element}
 */
export default function OrderStatusBadge({ status, changeValue = status }) {
  useLanguage();
  const info = orderStatusInfo(status);
  return (
    <Badge
      label={info.label}
      tone={TONES[info.tone]}
      icon={info.icon}
      changeValue={changeValue}
      accessibilityLabel={`Status: ${info.label}`}
    />
  );
}
