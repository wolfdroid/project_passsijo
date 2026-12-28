import { StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import { PASSWORD_MIN, passwordRules } from '../../utils/onboarding';
import AppText from '../atoms/AppText';
import Appear from '../atoms/Appear';
import Icon from '../atoms/Icon';

/**
 * Daftar syarat kata sandi di pendaftaran; tiap syarat dicentang saat terpenuhi, seperti di web.
 *
 * @param {{ password: string }} props
 * @returns {JSX.Element}
 */
export default function PasswordRules({ password }) {
  const { colors, styles } = useTheme(makeStyles);
  return (
    <View style={styles.list}>
      {passwordRules(password).map(({ id, isMet }) => {
        const label = texts.registerRules[id](PASSWORD_MIN);
        return (
          <View
            key={id}
            style={styles.rule}
            accessible
            accessibilityLabel={`${label}, ${isMet ? texts.registerRuleMet : texts.registerRuleNotMet}`}
          >
            {isMet ? (
              <Appear way="fade">
                <Icon name="check" size={16} color={colors.gain} />
              </Appear>
            ) : (
              <View style={styles.ring} />
            )}
            <AppText variant="small" color={isMet ? colors.ink : colors.ink2}>
              {label}
            </AppText>
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    list: {
      gap: space.s4,
    },
    rule: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: space.s8,
    },
    ring: {
      width: 12,
      height: 12,
      margin: 2,
      borderWidth: 1.5,
      borderRadius: radius.pill,
      borderColor: colors.ink3,
    },
  });
