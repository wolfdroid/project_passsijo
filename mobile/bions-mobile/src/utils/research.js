/** Teks turunan untuk riset (frame L1, L2, H1). Tanggal dalam WIB. */
import { formatDateWib } from './datetime';
import { texts } from './texts';

const TYPE_LABELS = {
  TRADING_IDEA: 'Ide trading',
  MARKET_BRIEF: 'Ringkasan pasar',
  COMPANY: 'Perusahaan',
  SECTOR: 'Sektor',
  DISCLOSURE: 'Keterbukaan informasi',
  EDUCATION: 'Edukasi',
};

/** Jenis riset untuk chip saringan (urutan tampil), sesuai enum documentType di openapi. */
export const RESEARCH_TYPES = ['MARKET_BRIEF', 'TRADING_IDEA', 'COMPANY', 'SECTOR', 'DISCLOSURE', 'EDUCATION'];

/** Label jenis riset, mis. EDUCATION → "Edukasi". Jenis baru tampil apa adanya. */
export function researchTypeLabel(documentType) {
  return TYPE_LABELS[documentType] ?? documentType ?? '';
}

/**
 * Baris kecil di daftar (frame L1): "Tim Riset BIONS, 5 Des 2026, versi 1".
 * @param {{ publisher: string, currentVersion?: { publishedAt?: string, versionNo?: number } | null }} item
 */
export function researchByline(item) {
  const version = item.currentVersion;
  const parts = [item.publisher, version?.publishedAt ? formatDateWib(version.publishedAt) : null];
  if (version?.versionNo) parts.push(texts.researchVersion(version.versionNo));
  return parts.filter(Boolean).join(', ');
}

/**
 * Info versi di Detail (frame L2): "Terbit 8 Des 2026. Versi 2, diperbarui 9 Des 2026".
 * `versions` dari server terbaru dulu; terbit pertama = versi paling akhir di daftar.
 *
 * @param {{ currentVersion?: { versionNo: number, publishedAt: string } | null, versions?: Array<{ publishedAt: string }> }} doc
 * @returns {string}
 */
export function researchVersionLine(doc) {
  const current = doc.currentVersion;
  if (!current) return '';
  const first = doc.versions?.length ? doc.versions[doc.versions.length - 1].publishedAt : current.publishedAt;
  const published = texts.researchPublished(formatDateWib(first));
  if (current.versionNo <= 1) return `${published}. ${texts.researchVersionTitle(1)}`;
  return `${published}. ${texts.researchUpdated(current.versionNo, formatDateWib(current.publishedAt))}`;
}

/**
 * Ukuran berkas, mis. 120345 → "118 KB". Null bila tidak diketahui.
 * @param {number|null|undefined} bytes
 */
export function formatFileSize(bytes) {
  if (!Number.isInteger(bytes) || bytes < 0) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}
