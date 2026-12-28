/** Kata yang dipakai fungsi di utils/: tanggal, satuan, status, dan jenis. Digabung ke `texts` di app.js. */
export const labelTexts = {
  /** Pemisah jam dan menit: "14.06 WIB". Bahasa Inggris memakai ":" (sama dengan web). */
  timeMark: '.',
  months: ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'],
  monthsLong: [
    'Januari',
    'Februari',
    'Maret',
    'April',
    'Mei',
    'Juni',
    'Juli',
    'Agustus',
    'September',
    'Oktober',
    'November',
    'Desember',
  ],
  /** Pemisah desimal dan ribuan untuk jumlah biasa. Harga dan uang selalu bergaya Indonesia (utils/money.js). */
  decimalMark: ',',
  thousandsMark: '.',

  lots: (n) => `${n} lot`,
  shares: (n) => `${n} lembar`,
  duration: (hours, minutes) =>
    [hours > 0 ? `${hours} jam` : null, minutes > 0 || hours === 0 ? `${minutes} menit` : null]
      .filter(Boolean)
      .join(' '),

  orderStatus: {
    QUEUED: 'Dalam antrean',
    PENDING_ACK: 'Menunggu konfirmasi',
    WORKING: 'Menunggu',
    PARTIALLY_FILLED: 'Terisi sebagian',
    FILLED: 'Terisi',
    CANCELED: 'Dibatalkan',
    REJECTED: 'Ditolak',
    EXPIRED: 'Kedaluwarsa',
    UNKNOWN: 'Hasil belum pasti',
  },
  orderStatusUnrecognized: 'Status belum dikenal',
  /** Periode grafik (frame I3). */
  chartPeriods: { '1M': '1 bln', '3M': '3 bln', '6M': '6 bln', '1Y': '1 thn', H1: '1 jam', H3: '3 jam', S1: '1 sesi' },
  tradingStatus: {
    TRADING: 'Diperdagangkan',
    HALTED: 'Dihentikan sementara',
    SUSPENDED: 'Disuspensi',
    CLOSED: 'Pasar tutup',
  },
  researchTypes: {
    TRADING_IDEA: 'Ide trading',
    MARKET_BRIEF: 'Ringkasan pasar',
    COMPANY: 'Perusahaan',
    SECTOR: 'Sektor',
    DISCLOSURE: 'Keterbukaan informasi',
    EDUCATION: 'Edukasi',
  },
  reportReasons: {
    spam: 'Spam atau iklan',
    profit: 'Menjanjikan untung pasti',
    abuse: 'Menyerang pribadi',
    privacy: 'Membagikan data pribadi',
    misleading: 'Informasi menyesatkan',
    manipulation: 'Ajakan menggoreng saham',
    insider: 'Dugaan informasi orang dalam',
    impersonation: 'Meniru orang lain',
  },
};
