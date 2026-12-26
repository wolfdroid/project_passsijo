import { View } from 'react-native';
import { texts } from '../../i18n/texts';
import { space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';
import Button from '../atoms/Button';
import Card from '../atoms/Card';

/**
 * Jalan ke Asisten belajar AI, di Beranda dan Riset.
 *
 * @param {{ onPress: () => void }} props
 * @returns {JSX.Element}
 */
export default function AssistantCard({ onPress }) {
  const { colors } = useTheme();
  return (
    <Card inset>
      <View style={{ gap: space.s12 }}>
        <View accessibilityRole="header">
          <AppText variant="headerTitle">{texts.assistantTitle}</AppText>
        </View>
        <AppText color={colors.ink2}>{texts.assistantText}</AppText>
        <Button variant="secondary" title={texts.assistantOpen} onPress={onPress} />
      </View>
    </Card>
  );
}
