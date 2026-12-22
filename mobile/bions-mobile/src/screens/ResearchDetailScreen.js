import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import Skeleton from '../components/atoms/Skeleton';
import AppHeader from '../components/molecules/AppHeader';
import DetailCard, { DetailRow } from '../components/molecules/DetailCard';
import InfoNote from '../components/molecules/InfoNote';
import InlineError from '../components/molecules/InlineError';
import ResearchAuthors from '../components/molecules/ResearchAuthors';
import ResearchDetailHero from '../components/molecules/ResearchDetailHero';
import ResearchStock from '../components/molecules/ResearchStock';
import Screen from '../components/molecules/Screen';
import StaleNotice from '../components/molecules/StaleNotice';
import { useFocusReload } from '../hooks/useFocusReload';
import { useInstrumentsBySymbol, useResearch } from '../hooks/useResearchData';
import { openResearchPdf } from '../services/researchFile';
import { colors, space } from '../theme';
import { errorMessage } from '../utils/errors';
import { texts } from '../utils/texts';

const NO_SYMBOLS = [];

/**
 * Detail riset (frame L2). API tidak mengirim ringkasan atau isi per bagian: isi lengkap ada di PDF, jadi
 * tombol "Buka riset (PDF)" tampil di kepala. Di bawahnya kartu saham yang dibahas, lalu kartu "Tentang riset"
 * (periode, lisensi, penulis dan pengungkapannya). Trading idea dari server sengaja tidak ditampilkan
 * (keputusan pemilik 17 Des 2026: riset untuk belajar, bukan ajakan membeli/menjual).
 *
 * Params: { documentId, title? } (title dipakai selama data dimuat).
 *
 * @returns {JSX.Element}
 */
export default function ResearchDetailScreen({ navigation, route }) {
  const { documentId } = route.params;
  const reloadKey = useFocusReload();
  const research = useResearch(documentId, reloadKey);
  const doc = research.data;
  const version = doc?.currentVersion ?? null;
  const stocks = useInstrumentsBySymbol(doc?.symbols ?? NO_SYMBOLS);
  const [isDownloading, setDownloading] = useState(false);
  const downloadingRef = useRef(false);

  const openPdf = async () => {
    if (downloadingRef.current || !version) return;
    downloadingRef.current = true;
    setDownloading(true);
    try {
      await openResearchPdf({
        documentId,
        versionNo: version.versionNo,
        sha256: version.sha256,
        dialogTitle: doc.title,
      });
    } catch (error) {
      Alert.alert(texts.researchDownloadFailed, errorMessage(error), [{ text: texts.understood }]);
    } finally {
      downloadingRef.current = false;
      setDownloading(false);
    }
  };

  const header = <AppHeader title={texts.researchTitle} onBack={() => navigation.goBack()} />;

  if (!doc) {
    return (
      <Screen header={header} fullWidth>
        <View style={styles.loading}>
          {research.error ? (
            <InlineError title={texts.researchErrorTitle} error={research.error} onRetry={research.refetch} />
          ) : (
            <>
              <Skeleton width="30%" height={20} />
              <Skeleton width="90%" height={26} />
              <Skeleton width="70%" height={18} />
              <Skeleton width="100%" height={48} />
            </>
          )}
        </View>
      </Screen>
    );
  }

  const symbols = doc.symbols ?? NO_SYMBOLS;
  const authors = version?.authors ?? [];
  const hasAbout = Boolean(version?.reportingPeriod || doc.licenseReference || authors.length);
  const openStock = (item) =>
    navigation.navigate('StockDetail', { instrumentId: item.instrumentId, symbol: item.symbol });

  return (
    <Screen header={header} fullWidth background={colors.canvas}>
      <ResearchDetailHero doc={doc} isBusy={isDownloading} onOpenPdf={openPdf} />

      <View style={styles.body}>
        {research.error ? (
          <StaleNotice updatedAt={research.updatedAt} error={research.error} onRetry={research.refetch} />
        ) : null}

        {symbols.length ? (
          <DetailCard title={texts.researchStocksTitle}>
            {stocks.error && !stocks.data ? (
              <View style={styles.inCard}>
                <InlineError title={texts.stockErrorTitle} error={stocks.error} onRetry={stocks.refetch} />
              </View>
            ) : null}
            {stocks.isLoading && !stocks.data ? (
              <View style={styles.inCard}>
                <Skeleton width="100%" height={40} />
              </View>
            ) : null}
            {stocks.data
              ? symbols.map((symbol, index) => (
                  <ResearchStock
                    key={symbol}
                    symbol={symbol}
                    instrument={stocks.data[symbol] ?? null}
                    reloadKey={reloadKey}
                    onOpen={openStock}
                    divided={index > 0}
                  />
                ))
              : null}
          </DetailCard>
        ) : null}

        {hasAbout ? (
          <DetailCard title={texts.researchAbout}>
            {version?.reportingPeriod ? (
              <DetailRow label={texts.researchPeriod} value={version.reportingPeriod} />
            ) : null}
            {doc.licenseReference ? <DetailRow label={texts.researchLicense} value={doc.licenseReference} /> : null}
            {authors.length ? (
              <ResearchAuthors authors={authors} divided={Boolean(version?.reportingPeriod || doc.licenseReference)} />
            ) : null}
          </DetailCard>
        ) : null}

        {symbols.length ? <InfoNote text={texts.researchStockNote} /> : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  loading: {
    padding: space.s20,
    gap: space.s12,
  },
  /** Latar canvas berisi kartu, sejajar margin 20 seperti Detail saham. */
  body: {
    paddingTop: space.s16,
    paddingBottom: space.s24,
    paddingHorizontal: space.s20,
    gap: space.s16,
  },
  inCard: {
    paddingVertical: space.s12,
  },
});
