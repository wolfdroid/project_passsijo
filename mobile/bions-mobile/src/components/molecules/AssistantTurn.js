import { Linking, StyleSheet, View } from 'react-native';
import { texts } from '../../i18n/texts';
import { radius, space, useTheme } from '../../theme';
import AppText from '../atoms/AppText';
import Button from '../atoms/Button';
import PendingDots from '../atoms/PendingDots';
import Disclosure from './Disclosure';
import Divider from './Divider';
import Notice from './Notice';

const PAUSED = ['SERVICE_PAUSED', 'CAPABILITY_DISABLED'];

function problemOf({ code }) {
  if (code === 'TOO_MANY_QUESTIONS') return texts.assistantLimit;
  return PAUSED.includes(code) ? texts.assistantPaused : texts.assistantFailed;
}

/**
 * Satu pertanyaan dan jawabannya. Jawaban AI selalu teks biasa, dengan sumbernya di bawah.
 *
 * @param {object} props
 * @param {{ question: string, answer?: import('../../services/educationService').EducationAnswer, error?: any }} props.turn
 * @returns {JSX.Element}
 */
export default function AssistantTurn({ turn: { question, answer, error } }) {
  const { colors, styles } = useTheme(makeStyles);
  return (
    <View style={styles.turn}>
      <View style={styles.question}>
        <AppText>{question}</AppText>
      </View>
      {error ? <Notice kind="error" title={problemOf(error)} /> : null}
      {!answer && !error ? (
        <View style={styles.waiting} accessibilityLiveRegion="polite">
          <AppText color={colors.ink2}>{texts.assistantAsking}</AppText>
          <PendingDots />
        </View>
      ) : null}
      {answer ? (
        <View style={styles.answer}>
          <View style={styles.text} accessibilityLiveRegion="polite">
            {answer.answer ? <AppText>{answer.answer}</AppText> : null}
            <AppText variant={answer.answer ? 'caption' : 'body'} color={answer.answer ? colors.ink2 : colors.ink}>
              {answer.notice}
            </AppText>
            {answer.citations.length ? (
              <View accessibilityRole="header">
                <AppText variant="label">{texts.assistantSources}</AppText>
              </View>
            ) : null}
          </View>
          {answer.citations.map((source, index) => (
            <View key={index}>
              {index > 0 ? <Divider /> : null}
              <Source source={source} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function Source({ source }) {
  const { colors } = useTheme();
  return (
    <Disclosure
      title={source.sectionTitle}
      subtitle={
        source.versionNo === null
          ? source.documentTitle
          : texts.assistantSourceVersion(source.documentTitle, source.versionNo)
      }
    >
      <AppText variant="small" color={colors.ink2}>
        {source.truncated ? `${source.excerpt}…` : source.excerpt}
      </AppText>
      {source.publisher ? (
        <AppText variant="caption" color={colors.ink2}>
          {texts.assistantPublisher(source.publisher)}
        </AppText>
      ) : null}
      {source.sourceUrl ? (
        <Button
          variant="link"
          title={texts.assistantOpenSource}
          onPress={() => Linking.openURL(source.sourceUrl).catch(() => {})}
        />
      ) : null}
    </Disclosure>
  );
}

const makeStyles = (colors) =>
  StyleSheet.create({
    turn: {
      gap: space.s12,
    },
    question: {
      alignSelf: 'flex-end',
      maxWidth: '85%',
      paddingVertical: space.s8,
      paddingHorizontal: space.s16,
      borderRadius: radius.r12,
      backgroundColor: colors.primarySoft,
    },
    waiting: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      alignItems: 'center',
      gap: space.s12,
    },
    answer: {
      paddingBottom: space.s8,
      borderRadius: radius.card,
      backgroundColor: colors.panel,
      overflow: 'hidden',
    },
    text: {
      gap: space.s12,
      paddingTop: space.s20,
      paddingBottom: space.s8,
      paddingHorizontal: space.s20,
    },
  });
