import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useReduceMotion } from '../../hooks/useReduceMotion';
import { texts } from '../../i18n/texts';
import { usePreferencesStore } from '../../store/usePreferencesStore';
import { minTouchSize, radius, space, useTheme } from '../../theme';
import { TIME } from '../../theme/motion';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';
import BottomSheet from './BottomSheet';
import RadioRow from './RadioRow';

/**
 * Bahasa (ID | EN) dan tema sebelum masuk, di pojok layar Masuk dan Daftar. Pilihannya diingat di HP dan disimpan ke
 * akun setelah masuk (usePreferencesStore `unsaved`).
 *
 * @returns {JSX.Element}
 */
export default function DisplaySwitcher() {
  const { colors, styles } = useTheme(makeStyles);
  const isReduced = useReduceMotion();
  const [isThemeOpen, setThemeOpen] = useState(false);
  const theme = usePreferencesStore((s) => s.theme);
  const languageCode = usePreferencesStore((s) => s.languageCode);
  const saveDisplay = usePreferencesStore((s) => s.saveDisplay);
  const languages = [
    { code: 'id', short: 'ID', name: texts.languageId },
    { code: 'en', short: 'EN', name: texts.languageEn },
  ];
  const themes = [
    { key: 'LIGHT', label: texts.themeLight },
    { key: 'DARK', label: texts.themeDark },
    { key: 'SYSTEM', label: texts.themeSystem },
  ];
  return (
    <View style={styles.row}>
      <View style={styles.languages} accessibilityRole="radiogroup" accessibilityLabel={texts.displayLanguage}>
        {languages.map((item, index) => {
          const isActive = item.code === languageCode;
          return (
            <View key={item.code} style={styles.language}>
              {index > 0 ? <View style={styles.line} /> : null}
              <Pressable
                onPress={() => saveDisplay({ languageCode: item.code })}
                disabled={isActive}
                accessibilityRole="radio"
                accessibilityLabel={item.name}
                accessibilityState={{ selected: isActive }}
                style={({ pressed }) => [styles.button, isActive && styles.active, pressed && styles.pressed]}
              >
                <AppText variant={isActive ? 'label' : 'small'} color={isActive ? colors.primaryInk : colors.ink2}>
                  {item.short}
                </AppText>
              </Pressable>
            </View>
          );
        })}
      </View>
      <Pressable
        onPress={() => setThemeOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={`${texts.displayTheme}: ${themes.find((item) => item.key === theme)?.label}`}
        style={({ pressed }) => [styles.button, pressed && styles.pressed]}
      >
        <Icon name="circle-half" size={22} color={colors.ink2} />
      </Pressable>
      <BottomSheet visible={isThemeOpen} title={texts.displayTheme} onClose={() => setThemeOpen(false)}>
        <View accessibilityRole="radiogroup" accessibilityLabel={texts.displayTheme}>
          {themes.map((item) => (
            <RadioRow
              key={item.key}
              label={item.label}
              selected={item.key === theme}
              onPress={() => {
                setThemeOpen(false);
                // Lembarnya memudar dulu; di baliknya lingkaran tema baru (ThemeCircle) tidak terlihat.
                setTimeout(() => saveDisplay({ theme: item.key }), isReduced ? 0 : TIME.panel);
              }}
            />
          ))}
        </View>
      </BottomSheet>
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s4,
    },
    languages: {
      flexDirection: 'row',
      alignItems: 'center',
      borderRadius: radius.pill,
      backgroundColor: colors.panel,
    },
    language: {
      flexDirection: 'row',
      alignItems: 'center',
    },
    line: {
      width: 1,
      height: 16,
      backgroundColor: colors.line,
    },
    button: {
      minWidth: minTouchSize,
      minHeight: minTouchSize,
      alignItems: 'center',
      justifyContent: 'center',
    },
    active: {
      borderRadius: radius.pill,
      backgroundColor: colors.primarySoft,
    },
    pressed: {
      opacity: 0.6,
    },
  });
