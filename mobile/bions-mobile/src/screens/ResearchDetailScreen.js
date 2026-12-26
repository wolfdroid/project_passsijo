import { useRef, useState } from 'react';
import { Alert, StyleSheet, View } from 'react-native';
import AppText from '../components/atoms/AppText';
import Avatar from '../components/atoms/Avatar';
import Skeleton from '../components/atoms/Skeleton';
import AppHeader from '../components/molecules/AppHeader';
import InfoRow from '../components/molecules/InfoRow';
import InlineError from '../components/molecules/InlineError';
import ResearchAttachment from '../components/molecules/ResearchAttachment';
import ResearchAuthors from '../components/molecules/ResearchAuthors';
import ResearchCover from '../components/molecules/ResearchCover';
import ResearchStock from '../components/molecules/ResearchStock';
import Screen from '../components/molecules/Screen';
import SectionCard from '../components/molecules/SectionCard';
import Card from '../components/atoms/Card';
import StaleNotice from '../components/molecules/StaleNotice';
import { useFocusReload } from '../hooks/useFocusReload';
import { useInstrumentsBySymbol, useResearch } from '../hooks/useResearchData';
import { texts } from '../i18n/texts';
import { openResearchPdf } from '../services/researchFile';
import { cardMargin, space, useTheme } from '../theme';
import { errorMessage } from '../utils/errors';
import { researchVersionLine } from '../utils/research';

const NO_SYMBOLS = [];

/**
 * Detail riset (frame L2). API tidak mengirim ringkasan atau isi per bagian: isi lengkap ada di lampiran PDF,
 * jadi layar ini menampilkan penulis, versi, jenis, lampiran, dan saham yang dibahas. Trading idea dari server
 * sengaja tidak ditampilkan (keputusan pemilik 17 Des 2026: riset untuk belajar, bukan ajakan membeli/menjual).
 *
 * Params: { documentId, title? } (title dipakai selama data dimuat).
 *
 * @returns {JSX.Element}
 */
export default function ResearchDetailScreen({ navigation, route }) {
  const { colors } = useTheme();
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
        <View style={styles.group}>
          {research.error ? (
            <InlineError title={texts.researchErrorTitle} error={research.error} onRetry={research.refetch} />
          ) : (
            <>
              <Skeleton width="60%" height={16} />
              <Skeleton width="90%" height={26} />
              <Skeleton width="70%" height={18} />
            </>
          )}
        </View>
      </Screen>
    );
  }

  return (
    <Screen header={header} fullWidth>
      <View style={styles.sections}>
        {research.error ? (
          <StaleNotice updatedAt={research.updatedAt} error={research.error} onRetry={research.refetch} />
        ) : null}
        <ResearchCover documentType={doc.documentType} size="page" />
        <Card>
          <View style={styles.author}>
            <Avatar name={doc.publisher} />
            <View style={styles.flex}>
              <AppText variant="small">{doc.publisher}</AppText>
              <AppText variant="caption" color={colors.ink3}>
                {researchVersionLine(doc)}
              </AppText>
            </View>
          </View>
          <View accessibilityRole="header">
            <AppText variant="section">{doc.title}</AppText>
          </View>
          <View>
            {version?.reportingPeriod ? <InfoRow label={texts.researchPeriod} value={version.reportingPeriod} /> : null}
            {doc.licenseReference ? <InfoRow label={texts.researchLicense} value={doc.licenseReference} /> : null}
          </View>
        </Card>

        {version ? (
          <SectionCard title={texts.researchAttachmentTitle} inset={false}>
            <ResearchAttachment
              versionNo={version.versionNo}
              file={version.file}
              isBusy={isDownloading}
              onOpen={openPdf}
            />
            {version.file?.available ? (
              <View style={styles.pdfNote}>
                <AppText variant="small" color={colors.ink2}>
                  {texts.researchContentNote}
                </AppText>
              </View>
            ) : null}
          </SectionCard>
        ) : null}

        {version?.authors?.length ? (
          <Card flush>
            <ResearchAuthors authors={version.authors} />
          </Card>
        ) : null}

        {doc.symbols?.length ? (
          <SectionCard title={texts.researchStocksTitle} inset={false}>
            <View style={styles.stocks}>
              {stocks.error && !stocks.data ? (
                <InlineError title={texts.stockErrorTitle} error={stocks.error} onRetry={stocks.refetch} />
              ) : null}
              {stocks.data
                ? doc.symbols.map((symbol) => (
                  <ResearchStock
                    key={symbol}
                    symbol={symbol}
                    instrument={stocks.data[symbol] ?? null}
                    reloadKey={reloadKey}
                    onOpen={(item) =>
                      navigation.navigate('StockDetail', { instrumentId: item.instrumentId, symbol: item.symbol })
                    }
                  />
                ))
                : null}
              {stocks.isLoading && !stocks.data ? <Skeleton width="100%" height={84} /> : null}
              <AppText variant="caption" color={colors.ink3}>
                {texts.researchStockNote}
              </AppText>
            </View>
          </SectionCard>
        ) : null}
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: space.s12,
    paddingTop: space.s12,
    paddingHorizontal: cardMargin,
  },
  sections: {
    gap: space.s12,
    paddingTop: space.s12,
    paddingHorizontal: cardMargin,
  },
  author: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: space.s12,
  },
  flex: {
    flex: 1,
  },
  pdfNote: {
    paddingHorizontal: space.s20,
  },
  stocks: {
    paddingTop: space.s8,
    paddingHorizontal: space.s20,
    gap: space.s12,
  },
});
