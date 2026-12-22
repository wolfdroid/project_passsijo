import { StyleSheet, View } from 'react-native';
import { colors, space } from '../../theme';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Avatar from '../atoms/Avatar';

/**
 * Penulis satu versi riset beserta pengungkapan konflik kepentingan (data ResearchAuthor; tidak ada di frame L2,
 * ditambahkan karena pengungkapan wajib terbaca). Dipakai di dalam kartu "Tentang riset".
 *
 * @param {object} props
 * @param {import('../../services/researchService').ResearchAuthor[]} props.authors
 * @param {boolean} [props.divided=false] Ada baris lain di atasnya: garis tipis pemisah.
 * @returns {JSX.Element}
 */
export default function ResearchAuthors({ authors, divided = false }) {
  return (
    <View style={[styles.list, divided && styles.divided]}>
      {authors.map((author) => {
        const role = texts.researchAuthorRole[author.role] ?? author.role;
        return (
          <View key={`${author.authorId}-${author.role}`} style={styles.row}>
            <Avatar name={author.displayName} />
            <View style={styles.text}>
              <AppText variant="label">{author.displayName}</AppText>
              <AppText variant="caption" color={colors.textSubtle}>
                {[role, author.organization].filter(Boolean).join(', ')}
              </AppText>
              {author.conflictDisclosure ? (
                <AppText variant="caption" color={colors.textMuted}>
                  {texts.researchDisclosure(author.conflictDisclosure)}
                </AppText>
              ) : null}
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingVertical: space.s12,
    gap: space.s16,
  },
  divided: {
    marginTop: space.s4,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  row: {
    flexDirection: 'row',
    gap: space.s12,
  },
  text: {
    flex: 1,
    gap: space.s4,
  },
});
