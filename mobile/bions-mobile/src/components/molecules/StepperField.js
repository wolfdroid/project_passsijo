import { useState } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { colors, fontFamily, minTouchSize, radius, space, typeScale } from '../../theme';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';
import PresetChips from './PresetChips';

/** Tinggi kotak isian angka. */
const BOX_HEIGHT = 68;
/** Diameter tombol kurang/tambah; area tekan diperluas ke 48 lewat hitSlop. */
const STEP_SIZE = 40;

/**
 * Isian angka dengan tombol kurang/tambah dan pilihan cepat (frame I5, S6; Status=Normal/Fokus/Galat).
 * Nilai tetap string; parsing dan validasi ada di utils/orderValidation.
 *
 * @param {object} props
 * @param {string} props.label
 * @param {string|null} [props.aside] Keterangan kecil di kanan label, mis. "= 100 lembar".
 * @param {string} props.value Teks yang ditampilkan (sudah diformat, mis. "5.500").
 * @param {(text: string) => void} props.onChangeText
 * @param {() => void} props.onDecrease
 * @param {() => void} props.onIncrease
 * @param {string} props.unit Satuan di bawah angka, mis. "per lembar" atau "lot".
 * @param {Array<{ key: string, label: string, isActive: boolean, onPress: () => void }>} [props.presets]
 * @param {string} [props.presetsLabel] Label kelompok pilihan cepat untuk pembaca layar.
 * @param {string|null} [props.help] Teks bantuan saat tidak ada error.
 * @param {string} [props.helpColor=colors.textSubtle] Mis. amber bila bantuan berisi peringatan (dana belum cukup).
 * @param {string|null} [props.error] Pesan error (role alert, ikon + teks, tidak hanya warna).
 * @param {boolean} [props.editable=true]
 * @returns {JSX.Element}
 */
export default function StepperField({
  label,
  aside = null,
  value,
  onChangeText,
  onDecrease,
  onIncrease,
  unit,
  presets = [],
  presetsLabel,
  help,
  helpColor = colors.textSubtle,
  error,
  editable = true,
}) {
  const [isFocused, setFocused] = useState(false);
  const borderColor = error ? colors.loss : isFocused ? colors.tealLine : colors.canvas;

  return (
    <View style={styles.wrapper}>
      <View style={styles.labelRow}>
        <AppText variant="label" color={colors.text}>
          {label}
        </AppText>
        {aside ? (
          <AppText variant="caption" color={colors.textSubtle} align="right">
            {aside}
          </AppText>
        ) : null}
      </View>

      <View style={[styles.box, { borderColor }]}>
        <StepButton icon="minus" label={texts.decrease(label)} onPress={onDecrease} disabled={!editable} />
        <View style={styles.center}>
          <TextInput
            value={value}
            onChangeText={onChangeText}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            keyboardType="number-pad"
            editable={editable}
            selectTextOnFocus
            placeholder="0"
            placeholderTextColor={colors.textSubtle}
            accessibilityLabel={`${label}, ${unit}`}
            accessibilityHint={error ?? help ?? undefined}
            style={styles.input}
          />
          <AppText variant="caption" color={colors.textSubtle} align="center">
            {unit}
          </AppText>
        </View>
        <StepButton icon="plus" label={texts.increase(label)} onPress={onIncrease} disabled={!editable} />
      </View>

      <PresetChips label={presetsLabel} items={presets} disabled={!editable} />

      {error ? (
        <View style={styles.message} accessibilityRole="alert" accessibilityLiveRegion="polite">
          <Icon name="warning-circle" size={16} color={colors.loss} />
          <View style={styles.messageText}>
            <AppText variant="caption" color={colors.loss}>
              {error}
            </AppText>
          </View>
        </View>
      ) : help ? (
        <AppText variant="caption" color={helpColor}>
          {help}
        </AppText>
      ) : null}
    </View>
  );
}

/** Tombol bulat 40 dp berlatar teal muda; area tekan 48 dp lewat hitSlop. */
function StepButton({ icon, label, onPress, disabled }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      hitSlop={(minTouchSize - STEP_SIZE) / 2}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: Boolean(disabled) }}
      style={({ pressed }) => [styles.stepButton, (pressed || disabled) && styles.pressed]}
    >
      <Icon name={icon} size={20} color={colors.tealDark} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: space.s8,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: space.s12,
  },
  box: {
    minHeight: BOX_HEIGHT,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: space.s12,
    borderWidth: 1.5,
    borderRadius: radius.r12,
    backgroundColor: colors.canvas,
  },
  center: {
    flex: 1,
    alignItems: 'center',
  },
  input: {
    alignSelf: 'stretch',
    padding: 0,
    textAlign: 'center',
    color: colors.text,
    fontFamily,
    fontSize: typeScale.title.fontSize + 2,
    lineHeight: typeScale.figure.lineHeight - 4,
    fontWeight: typeScale.title.fontWeight,
  },
  stepButton: {
    width: STEP_SIZE,
    height: STEP_SIZE,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.pill,
    backgroundColor: colors.tealTint,
  },
  pressed: {
    opacity: 0.5,
  },
  message: {
    flexDirection: 'row',
    gap: space.s8,
  },
  messageText: {
    flex: 1,
  },
});
