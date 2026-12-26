import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';

/**
 * Fakta singkat dalam dua kolom, seperti kisi fakta di web pada lebar HP; satu kolom saat teks besar. Nilai kosong → "Belum tersedia".
 *
 * @param {object} props
 * @param {Array<{ label: string, value: string|null, color?: string }>} props.facts
 * @returns {JSX.Element}
 */
export default function FactGrid({ facts }) {
  const { colors, layoutScale } = useTheme();
  return (
    <View style={styles.grid}>
      {facts.map(({ label, value, color }) => (
        <View
          key={label}
          style={[styles.cell, layoutScale > 1.1 && styles.wide]}
          accessible
          accessibilityLabel={`${label}: ${value ?? texts.notAvailable}`}
        >
          <AppText variant="caption" color={colors.ink2}>
            {label}
          </AppText>
          <AppText color={value ? (color ?? colors.ink) : colors.ink3} tabular fit>
            {value ?? texts.notAvailable}
          </AppText>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    rowGap: space.s16,
  },
  cell: {
    width: '50%',
    gap: space.s4,
    paddingRight: space.s8,
  },
  wide: {
    width: '100%',
  },
});
