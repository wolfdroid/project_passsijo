import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radius, space } from '../../theme';
import { formatDateWib } from '../../utils/datetime';
import { researchByline, researchTypeLabel } from '../../utils/research';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Avatar from '../atoms/Avatar';
import Icon from '../atoms/Icon';
import SymbolChip from '../atoms/SymbolChip';

/** Ikon dan warna kotak per jenis riset; jenis baru memakai baris terakhir. */
const TYPE_STYLE = {
  MARKET_BRIEF: { icon: 'chart-line-up', tone: colors.shortcutTeal },
  TRADING_IDEA: { icon: 'sparkle', tone: colors.shortcutLime },
  COMPANY: { icon: 'file-text', tone: colors.shortcutSky },
  SECTOR: { icon: 'circle-half', tone: colors.shortcutMint },
  DISCLOSURE: { icon: 'receipt', tone: colors.shortcutSky },
  EDUCATION: { icon: 'book-open-text', tone: colors.shortcutMint },
};
const DEFAULT_STYLE = { icon: 'file-text', tone: colors.tealTint };

/** @param {string} documentType */
function typeStyle(documentType) {
  return TYPE_STYLE[documentType] ?? DEFAULT_STYLE;
}

/**
 * Label jenis riset dengan ikon (kartu riset terbaru dan Detail riset).
 *
 * @param {{ documentType: string }} props
 * @returns {JSX.Element}
 */
export function ResearchTypePill({ documentType }) {
  const style = typeStyle(documentType);
  return (
    <View style={[styles.typePill, { backgroundColor: style.tone }]}>
      <Icon name={style.icon} size={14} color={colors.tealDark} />
      <AppText variant="caption" color={colors.tealDark}>
        {researchTypeLabel(documentType)}
      </AppText>
    </View>
  );
}

/**
 * Baris riset di daftar (frame L1), dipakai di dalam ListBoxRow: kotak ikon jenis, judul (maks. 2 baris),
 * jenis dan kode saham, lalu penerbit, tanggal, versi.
 *
 * @param {object} props
 * @param {import('../../services/researchService').ResearchListItem} props.item
 * @param {(item: any) => void} props.onPress
 * @returns {JSX.Element}
 */
export default function ResearchRow({ item, onPress }) {
  const style = typeStyle(item.documentType);
  const topic = [researchTypeLabel(item.documentType), item.symbols?.length ? item.symbols.join(', ') : null]
    .filter(Boolean)
    .join(', ');
  return (
    <Pressable
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={`${item.title}, ${topic}, ${researchByline(item)}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View style={[styles.tile, { backgroundColor: style.tone }]}>
        <Icon name={style.icon} size={20} color={colors.tealDark} />
      </View>
      <View style={styles.text}>
        <AppText variant="bodyStrong" numberOfLines={2}>
          {item.title}
        </AppText>
        <AppText variant="small" color={colors.textMuted} numberOfLines={1}>
          {topic}
        </AppText>
        <AppText variant="caption" color={colors.textSubtle} numberOfLines={1}>
          {researchByline(item)}
        </AppText>
      </View>
    </Pressable>
  );
}

/**
 * Kartu riset terbaru di atas daftar (frame L1): jenis, judul besar, kode saham,
 * lalu penerbit dengan tanggal terbit, versi, dan status lampiran.
 *
 * @param {object} props
 * @param {import('../../services/researchService').ResearchListItem} props.item
 * @param {(item: any) => void} props.onPress
 * @returns {JSX.Element}
 */
export function ResearchFeature({ item, onPress }) {
  const version = item.currentVersion;
  const hasFile = Boolean(version?.file?.available);
  const published = version?.publishedAt
    ? texts.researchFeaturedLine(formatDateWib(version.publishedAt), version.versionNo)
    : null;
  return (
    <Pressable
      onPress={() => onPress(item)}
      accessibilityRole="button"
      accessibilityLabel={[item.title, researchTypeLabel(item.documentType), published].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.feature, pressed && styles.pressed]}
    >
      <ResearchTypePill documentType={item.documentType} />

      <AppText variant="title">{item.title}</AppText>

      {item.symbols?.length ? (
        <View style={styles.chips}>
          {item.symbols.map((symbol) => (
            <SymbolChip key={symbol} symbol={symbol} />
          ))}
        </View>
      ) : null}

      <View style={styles.rule} />
      <View style={styles.author}>
        <Avatar name={item.publisher} />
        <View style={styles.text}>
          <AppText variant="label">{item.publisher}</AppText>
          <AppText variant="caption" color={colors.textSubtle}>
            {[published, hasFile ? texts.researchAttachments(1) : texts.researchNoAttachment]
              .filter(Boolean)
              .join('. ')}
          </AppText>
        </View>
        <Icon name="caret-right" size={20} color={colors.textSubtle} />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: space.s12,
    paddingVertical: space.s16,
    paddingHorizontal: space.s16,
  },
  tile: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.r12,
  },
  text: {
    flex: 1,
    gap: space.s4,
  },
  feature: {
    marginHorizontal: space.s20,
    padding: space.s16,
    gap: space.s12,
    borderRadius: radius.r16,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
  },
  typePill: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s4,
    paddingVertical: space.s4,
    paddingHorizontal: space.s8,
    borderRadius: radius.pill,
  },
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.s8,
  },
  rule: {
    height: 1,
    backgroundColor: colors.line,
  },
  author: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
  pressed: {
    opacity: 0.7,
  },
});
