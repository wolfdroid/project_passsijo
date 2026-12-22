import { StyleSheet, View } from 'react-native';
import { space } from '../../theme';
import { texts } from '../../utils/texts';
import Notice from './Notice';

/**
 * Pemberitahuan di Detail saham (frame S4, S5): saham disuspensi, perdagangan dihentikan sementara,
 * atau harga tidak bisa dimuat ulang (offline). Tidak memblokir order (MB-D13, guide §13.5).
 *
 * @param {object} props
 * @param {boolean} props.isSuspended
 * @param {boolean} props.isHalted
 * @param {boolean} props.isOffline
 * @returns {JSX.Element|null}
 */
export default function StockNotices({ isSuspended, isHalted, isOffline }) {
  if (!isSuspended && !isHalted && !isOffline) return null;
  return (
    <View style={styles.wrapper}>
      {isSuspended ? <Notice kind="warning" title={texts.suspendedTitle} body={texts.suspendedBody} /> : null}
      {!isSuspended && isHalted ? <Notice kind="warning" title={texts.haltedTitle} body={texts.haltedBody} /> : null}
      {isOffline ? <Notice kind="offline" title={texts.offlineTitle} body={texts.offlineBody} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    paddingHorizontal: space.s20,
    gap: space.s8,
  },
});
