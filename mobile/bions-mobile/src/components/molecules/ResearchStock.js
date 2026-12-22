import { Pressable, StyleSheet, View } from 'react-native';
import { useQuote } from '../../hooks/useStockData';
import { colors, space } from '../../theme';
import { formatPrice } from '../../utils/money';
import { texts } from '../../utils/texts';
import AppText from '../atoms/AppText';
import Icon from '../atoms/Icon';

/**
 * Satu saham yang disebut riset (frame L2 "Saham di tulisan ini"), dipakai di dalam DetailCard: kode, nama,
 * harga terakhir, dan panah. Seluruh baris membuka Detail saham. Tidak ada tombol beli langsung.
 *
 * @param {object} props
 * @param {string} props.symbol
 * @param {{ instrumentId: number, name: string } | null | undefined} props.instrument Null bila kode tidak ada di pasar.
 * @param {number} props.reloadKey
 * @param {(instrument: any) => void} props.onOpen
 * @param {boolean} [props.divided=false] Bukan baris pertama: garis tipis di atasnya.
 * @returns {JSX.Element}
 */
export default function ResearchStock({ symbol, instrument, reloadKey, onOpen, divided = false }) {
  if (!instrument) {
    return (
      <View style={[styles.row, divided && styles.divided]}>
        <StockText symbol={symbol} detail={texts.researchStockUnknown} />
      </View>
    );
  }
  return <KnownStock symbol={symbol} instrument={instrument} reloadKey={reloadKey} onOpen={onOpen} divided={divided} />;
}

/** Saham yang ada di pasar simulasi: harga terakhir dimuat dari /quote. */
function KnownStock({ symbol, instrument, reloadKey, onOpen, divided }) {
  const quote = useQuote(instrument.instrumentId, reloadKey);
  const last = formatPrice(quote.data?.lastPrice ?? null);
  return (
    <Pressable
      onPress={() => onOpen(instrument)}
      accessibilityRole="button"
      accessibilityLabel={[texts.researchOpenStock(symbol), instrument.name, last].filter(Boolean).join(', ')}
      style={({ pressed }) => [styles.row, divided && styles.divided, pressed && styles.pressed]}
    >
      <StockText symbol={symbol} detail={instrument.name} />
      {last ? (
        <AppText variant="bodyStrong" tabular>
          {last}
        </AppText>
      ) : null}
      <Icon name="caret-right" size={20} color={colors.textSubtle} />
    </Pressable>
  );
}

function StockText({ symbol, detail }) {
  return (
    <View style={styles.text}>
      <AppText variant="label">{symbol}</AppText>
      <AppText variant="small" color={colors.textSubtle} numberOfLines={2}>
        {detail}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
    paddingVertical: space.s12,
  },
  divided: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  text: {
    flex: 1,
    gap: space.s4,
  },
  pressed: {
    opacity: 0.6,
  },
});
