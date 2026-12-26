import { StyleSheet, View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { radius, useTheme } from '../../theme';
import AppText from './AppText';
import { stockLogos } from './stockLogos';

/**
 * Logo perusahaan di balik kode saham, seperti di web; tanpa logo tampil huruf pertama kodenya.
 * Dekoratif: kodenya selalu tertulis di sebelahnya.
 *
 * @param {object} props
 * @param {string} props.symbol
 * @param {24|40|56} [props.size=40]
 * @returns {JSX.Element}
 */
export default function StockLogo({ symbol, size = 40 }) {
  const { colors } = useTheme();
  const xml = stockLogos[symbol];
  return (
    <View
      style={[
        styles.box,
        { width: size, height: size, borderRadius: size > 24 ? radius.r12 : radius.r8 },
        !xml && { backgroundColor: colors.tealDeep },
      ]}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      {xml ? (
        <SvgXml xml={xml} width={size} height={size} />
      ) : (
        <AppText variant={size > 40 ? 'heading' : 'captionStrong'} color={colors.onDeep} maxScale={1}>
          {symbol.charAt(0)}
        </AppText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  box: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
