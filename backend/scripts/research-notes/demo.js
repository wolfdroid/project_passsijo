/**
 * The research notes of the web demo (frontend/src/mocks/data/researchDocuments.js holds their titles, dates and authors; the key
 * here is "documentId-vN"). They talk about the demo's four stocks at the demo's own closes (frontend/src/mocks/data/bars.js):
 * the demo starts on 9 November 2026, so no note looks back further. Company figures are made up.
 */
import {
  ORANGE, PURPLE, TEAL, box, bridge, change, columns, en, english, figure, gains, h, lines, list, longDate, num, p, quote, rp, share, signed, size, sources, table, tiles, timeline, versus, view,
} from './layout.js';
import { HOLIDAY_CHRISTMAS, orderLimitV1, orderLimitV2, settlement } from './learn.js';

const START = '2026-11-09';
const prices = (until) => `Harga: data demo BIONS, 9 November sampai penutupan ${longDate(until)}.`;
const MADE_UP = 'angka rekaan dari berkas emiten simulasi.';

// ───────────── 103: BNSA, three versions ─────────────
const bnsaQ2 = ({ c }) => ({
  lead: 'Pandangan pertama kami tentang semester I. Uang masuk deras, tetapi bank ini membayar lebih mahal untuk mendapatkannya.',
  body: [
    p(
      'Laporan semester I PT Bank Nusa Sentosa baru selesai kami baca ulang, dan ada dua angka yang tidak mau akur. Kas dari kegiatan operasi naik 15%. Laba bersih hanya naik 5,9%.',
      'Penjelasannya sederhana, setidaknya di atas kertas. Simpanan nasabah tumbuh lebih cepat dari kredit, jadi uang menumpuk. Uang yang menumpuk itu tidak gratis: bank membayar bunga untuk setiap rupiahnya.',
    ),
    tiles([{ label: 'Laba bersih semester I', value: 'Rp9,9 T', note: '+5,9% setahun', tone: 'up' }, { label: 'Kas dari operasi', value: 'Rp13,6 T', note: '+15% setahun', tone: 'up' }, { label: 'Margin bunga (NIM)', value: '4,4%', note: 'tahun lalu 4,6%', tone: 'down' }]),
    figure('Margin bunga bersih BNSA, persen', columns([['Kuartal III 2025', 4.6], ['Kuartal IV', 4.5], ['Kuartal I 2026', 4.5], ['Kuartal II', 4.4]].map(([label, value], i) => ({ label, value, muted: i < 3 })), { height: 108, format: (v) => num(v, 1) }), 'Angka rekaan dari berkas emiten simulasi.'),
    p(`Kami belum mau menyimpulkan banyak. Harga sahamnya bergerak tipis minggu ini, dari ${rp(c('BNSA', '2026-11-09'))} pada Senin ke ${rp(c('BNSA', '2026-11-12'))} pada Kamis. Laporan kuartal III sudah terbit dan akan kami olah minggu depan. Dari situ akan kelihatan apakah margin 4,4% itu dasar atau anak tangga.`),
    view(1, '<b>Netral, sementara.</b> Catatan ini akan kami perbarui dengan angka kuartal III.'),
    sources(prices('2026-11-12'), `Laporan semester I 2026: ${MADE_UP}`),
    english('First look at the half-year report of BNSA. Operating cash flow rose 15%, net profit only 5.9%: deposits grow faster than loans and cost the bank money. The interest margin slipped to 4.4%. We are neutral until we have worked through the third quarter.'),
  ],
});

const MARGIN = [['Kuartal III 2025', 4.6], ['Kuartal IV', 4.5], ['Kuartal I 2026', 4.5], ['Kuartal II', 4.4], ['Kuartal III', 4.3]];
const marginChart = () => figure('Margin bunga bersih BNSA, persen', columns(MARGIN.map(([label, value], i) => ({ label, value, muted: i < 4 })), { height: 108, format: (v) => num(v, 1) }), MADE_UP.replace('angka', 'Angka'));
const nineMonths = () => tiles([
  { label: 'Laba bersih 9 bulan', value: 'Rp15,0 T', note: '+6,4% dari Rp14,1 T', tone: 'up' },
  { label: 'Kas dari operasi', value: 'Rp21,7 T', note: '+19% dari Rp18,2 T', tone: 'up' },
  { label: 'Margin bunga (NIM)', value: '4,3%', note: 'tahun lalu 4,6%', tone: 'down' },
  { label: 'Kredit bermasalah (NPL)', value: '2,0%', note: 'tahun lalu 2,1%', tone: 'up' },
]);

const bnsaQ3 = ({ c }) => ({
  lead: 'Kuartal III mengulang cerita semester I dengan nada lebih keras: kas naik 19%, margin turun lagi.',
  body: [
    p('Minggu lalu kami bertanya apakah margin 4,4% itu dasar atau anak tangga. Jawabannya anak tangga. Kuartal III berhenti di 4,3%, titik terendah dalam setahun.'),
    nineMonths(),
    marginChart(),
    p('Biaya dana BNSA naik ke 3,4%, dari 2,7% setahun lalu. Itu lebih cepat dari yang kami bayangkan, dan menjelaskan hampir seluruh penurunan margin.'),
    p(`Pasar tidak terlalu peduli. Saham ditutup di ${rp(c('BNSA', '2026-11-19'))} kemarin, naik ${size(change(c('BNSA', '2026-11-12'), c('BNSA', '2026-11-19')))} dalam sepekan.`),
    view(1, '<b>Netral.</b> Kredit yang sehat menahan kami untuk bersikap lebih pesimistis.'),
    sources(prices('2026-11-19'), `Laporan kuartal III 2026: ${MADE_UP}`),
    english('Third-quarter update. BNSA’s interest margin fell again, to 4.3%, the lowest in a year, while operating cash flow rose 19%. We stay neutral.'),
  ],
});

const bnsaFinal = ({ c, points }) => ({
  lead: 'Arus kas BNSA tumbuh tiga kali lebih cepat dari labanya. Untuk bank, itu kabar yang lebih rumit daripada kedengarannya.',
  body: [
    box('Koreksi dari versi 2', p('Versi 20 November menulis biaya dana 3,4%. Angka itu keliru: kami memakai bunga deposito saja, padahal tabungan dan giro ikut dihitung. Yang benar 3,1%. Kesimpulan kami tetap, tetapi penurunan marginnya jadi lebih ringan dari yang kami gambarkan. Terima kasih kepada pembaca yang mengirim pertanyaan.'), 'butter'),
    nineMonths(),
    h('Kenapa kas bisa lari di depan laba'),
    p(
      'Di pabrik sepatu, kas operasi yang naik berarti pembeli membayar lebih cepat. Di bank artinya lain. Setiap kali nasabah menaruh uang di deposito, kas operasi bank ikut naik, walaupun uang itu utang yang harus dikembalikan.',
      'Jadi Rp21,7 triliun itu sebagian besar cermin dari simpanan yang tumbuh 11%, sementara kredit hanya 7%. Bagus untuk keamanan. Kurang bagus untuk laba, karena selisih 4 poin itu belum dipinjamkan ke siapa-siapa.',
    ),
    figure('Pertumbuhan setahun sampai September 2026', gains([{ label: 'Kas operasi', value: 19 }, { label: 'Simpanan', value: 11 }, { label: 'Kredit', value: 7 }, { label: 'Laba bersih', value: 6.4 }], { rowHeight: 17, format: (v) => signed(v, v % 1 ? 1 : 0) })),
    h('Margin turun pelan, tetapi belum berhenti'),
    marginChart(),
    p('Biaya dana naik dari 2,7% ke 3,1% dalam setahun. Bunga kredit ikut naik, hanya lebih lambat, karena sepertiga kredit BNSA adalah cicilan rumah dengan bunga tetap sampai 2028. Bagian itu tidak bisa dipercepat oleh siapa pun.'),
    figure('Harga penutupan BNSA, rupiah', lines([{ name: '', color: TEAL, points: points('BNSA', START, '2026-11-26') }], { height: 124 })),
    p(`Sahamnya naik ${size(change(c('BNSA', START), c('BNSA', '2026-11-26')))} sejak 9 November dan ditutup di ${rp(c('BNSA', '2026-11-26'))} kemarin. Dugaan kami, yang dibeli pasar adalah NPL 2,0%. BMDK masih 3,1%.`),
    view(1, '<b>Netral.</b> Bank yang sehat dengan mesin laba yang sedang kekurangan bensin. Kami akan lebih optimistis kalau kredit tumbuh di atas 9%, atau margin berhenti turun dua kuartal berturut-turut.'),
    box('Yang bisa membuat kami keliru', list('Simpanan mahal jatuh tempo Februari. Kalau tidak diperpanjang, biaya dana bisa turun lebih cepat dari dugaan kami.', 'Kredit usaha menengah melemah. Dari situlah NPL dua tahun lalu bermula.'), 'peach'),
    sources(prices('2026-11-26'), `Laporan kuartal III 2026: ${MADE_UP}`),
    english('Corrected version: BNSA’s cost of funds is 3.1%, not 3.4%. Operating cash flow rose 19% against 6.4% for profit, but at a bank that mostly means deposits grew faster than loans. The interest margin is down to 4.3%, while bad loans are low at 2.0%. We are neutral.'),
  ],
});

// ───────────── 104: two banks ─────────────
const twoBanks = ({ c, logo }) => ({
  lead: 'Laporan keuangan bank tebalnya bisa 180 halaman. Untuk membandingkan dua bank, kami biasanya mulai dari lima baris.',
  body: [
    p(
      'Tidak ada yang membaca laporan bank dari halaman pertama. Kami pun tidak. Kebiasaan di meja ini: buka laba, loncat ke arus kas, lalu cari kredit bermasalah. Kalau ketiganya bercerita hal yang sama, sisanya bisa dibaca besok.',
      'Sebagai latihan, kami taruh PT Bank Nusa Sentosa dan PT Bank Mandala Kencana berdampingan.',
    ),
    versus([
      { title: 'BNSA', logo: logo('BNSA'), text: 'Besar, hati-hati, banyak uang menganggur.', rows: [['Laba 9 bulan', 'Rp15,0 T'], ['Tumbuh', '+6,4%'], ['Harga 19 Nov', rp(c('BNSA', '2026-11-19'))]] },
      { title: 'BMDK', logo: logo('BMDK'), text: 'Lebih kecil, lebih lapar, lebih berisiko.', rows: [['Laba 9 bulan', 'Rp2,6 T'], ['Tumbuh', '+13%'], ['Harga 19 Nov', rp(c('BMDK', '2026-11-19'))]] },
    ]),
    h('Baris 1 dan 2: laba, lalu kas'),
    figure('Pertumbuhan sembilan bulan 2026 dari setahun sebelumnya', gains([{ label: 'BNSA, laba', value: 6.4 }, { label: 'BNSA, kas', value: 19 }, { label: 'BMDK, laba', value: 13 }, { label: 'BMDK, kas', value: 3 }], { rowHeight: 17, format: (v) => signed(v, v % 1 ? 1 : 0) }), 'Kas: arus kas dari kegiatan operasi.'),
    p(
      'Arus kas operasi BNSA naik lebih cepat dari laba bersihnya. Pada BMDK terbalik. Di perusahaan biasa, laba yang tidak diikuti kas adalah alasan untuk curiga.',
      'Pada bank, tanyakan satu hal lagi: apakah simpanannya tumbuh? BNSA menerima banyak deposito baru, dan itu mendorong kasnya. BMDK menyalurkan hampir semua simpanannya menjadi kredit, sehingga kasnya tipis. Keduanya wajar, risikonya berbeda.',
    ),
    h('Baris 3 sampai 5: seberapa sehat kreditnya'),
    table(['', 'BNSA', 'BMDK', 'Lebih baik kalau'], [['Kredit bermasalah (NPL)', '2,0%', '3,1%', 'rendah'], ['Margin bunga (NIM)', '4,3%', '5,4%', 'tinggi'], ['Kredit dibanding simpanan', '83%', '94%', 'sekitar 85–90%']], { note: 'Akhir September 2026. Angka rekaan untuk simulasi.' }),
    p('Lihat dua baris pertama bersama-sama. BMDK mendapat margin lebih tinggi karena meminjamkan ke usaha yang lebih kecil, dan sebagian dari mereka gagal bayar. Margin tinggi hampir selalu punya tagihan yang datang belakangan.'),
    h('Jadi, mana yang lebih bagus?'),
    p('Pertanyaan itu kurang pas, meski kami paham godaannya. BNSA cocok untuk dibandingkan dengan deposito: tenang, lambat. BMDK lebih mirip usaha yang sedang tumbuh, dengan tahun buruk di suatu tempat di depan. Yang jelas, jangan membandingkan harga per lembarnya. Saham Rp1.215 tidak lebih murah dari saham Rp4.850; jumlah lembarnya saja yang berbeda.'),
    box('Coba sendiri', p('Ambil kuartal sebelumnya dan isi tabel yang sama. Kalau NPL naik dua kuartal beruntun sementara margin ikut naik, Anda baru saja menemukan bank yang sedang menambah risiko.'), 'sky'),
    sources(prices('2026-11-19'), `Laporan kuartal III 2026 kedua bank: ${MADE_UP}`),
    english('How to compare two banks in five lines. BNSA’s operating cash flow grew faster than its profit (19% against 6.4%), because deposits poured in. BMDK earns a higher margin (5.4%) but has more bad loans (3.1%). Neither is simply better, and the price of one share says nothing about which is cheaper.'),
  ],
});

// ───────────── 98: the week ─────────────
const demoWeek = ({ c, logo }) => {
  const [from, day] = ['2026-11-27', '2026-12-04'];
  const symbols = ['BNSA', 'BMDK', 'TLNK', 'PNGN'];
  const moved = Object.fromEntries(symbols.map((symbol) => [symbol, change(c(symbol, from), c(symbol, day))]));
  const days = ['2026-11-30', '2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04'];
  return {
    lead: `Empat saham, empat kenaikan. Hanya satu yang benar-benar terasa: BNSA, ${signed(moved.BNSA)}.`,
    body: [
      figure('Perubahan harga sepekan, penutupan 27 November ke 4 Desember', gains(symbols.map((symbol) => ({ label: symbol, logo: logo(symbol), value: moved[symbol], strong: symbol === 'BNSA' })).sort((a, b) => b.value - a.value), { rowHeight: 19 })),
      p(
        `Pekan pertama Desember milik bank. BNSA menyentuh ${rp(c('BNSA', '2026-12-01'))} pada hari Selasa, diam sehari, lalu naik lagi sampai ${rp(c('BNSA', day))} pada penutupan Jumat. BMDK mengikuti dengan langkah lebih pendek.`,
        'Dugaan kami, sebagian pembeli baru saja membaca laporan kuartal III dengan saksama. Kredit bermasalah BNSA turun ke 2,0%, dan angka seperti itu biasanya butuh beberapa minggu sebelum masuk ke harga.',
      ),
      table(['Penutupan', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum'], symbols.map((symbol) => [symbol, ...days.map((d) => num(c(symbol, d)))])),
      p(
        `TLNK? Nyaris tidak ke mana-mana. Sepanjang pekan jaraknya hanya tiga langkah harga, dari ${rp(c('TLNK', '2026-12-01'))} sampai ${rp(c('TLNK', day))}. Buat yang sedang belajar, saham yang diam juga punya pelajaran: order limit yang dipasang dua puluh rupiah di bawah pasar tidak terisi sama sekali.`,
        `PNGN naik ${size(moved.PNGN)} dengan transaksi sepi. Kami tidak menemukan alasannya dan memilih tidak mengarang.`,
      ),
      box('Pekan depan', list('Selasa, 8 Desember: panduan order limit kami terbit lagi dengan bagian baru tentang order yang terisi sebagian.', 'Penjualan hari Jumat ini baru jadi uang pada Selasa pagi. Ingat jedanya kalau mau belanja lagi hari Senin.'), 'butter'),
      sources(prices(day), `Kredit bermasalah BNSA: ${MADE_UP}`),
      english(`All four demo stocks rose this week. BNSA led with ${en(signed(moved.BNSA))} and closed at ${en(rp(c('BNSA', day)))}. TLNK stayed within three price steps, so patient low bids were never filled. Money from Friday’s sales arrives on Tuesday morning.`),
    ],
  };
};

// ───────────── 97: TLNK ─────────────
const telco = ({ c, points }) => {
  const day = '2026-11-24';
  const [then, now] = [{ users: 61.2, bill: 46_300, gb: 14.2 }, { users: 64.8, bill: 43_900, gb: 17.9 }];
  const income = (x) => (x.users * x.bill * 3) / 1e6; // rupiah in trillions a quarter
  const perGb = (x) => x.bill / x.gb;
  return {
    lead: 'Tambah 3,6 juta pelanggan dalam setahun, tambah pendapatan nyaris nol. Ke mana perginya?',
    body: [
      p(
        `Kalau hanya melihat papan iklannya, PT Telenusa Indonesia sedang menang. Pelanggannya naik jadi 64,8 juta. Pemakaian data per orang naik ${size(change(then.gb, now.gb), 0)}. Tokonya ramai.`,
        `Lalu Anda buka laporan kuartal III dan menemukan pendapatan Rp${num(income(now), 2)} triliun. Setahun lalu Rp${num(income(then), 2)} triliun. Hampir sama.`,
      ),
      table(['Kuartal III', '2025', '2026', 'Berubah'], [
        ['Pelanggan', '61,2 juta', '64,8 juta', signed(change(then.users, now.users))],
        ['Tagihan rata-rata per bulan', rp(then.bill), rp(now.bill), signed(change(then.bill, now.bill))],
        ['Data per pelanggan per bulan', '14,2 GB', '17,9 GB', signed(change(then.gb, now.gb))],
        ['Pendapatan seluler', `Rp${num(income(then), 2)} T`, `Rp${num(income(now), 2)} T`, signed(change(income(then), income(now)))],
      ]),
      p(`Tagihan turun, pemakaian naik. Artinya setiap gigabita dijual makin murah: dari sekitar ${rp(Math.round(perGb(then) / 10) * 10)} menjadi ${rp(Math.round(perGb(now) / 10) * 10)}. Turun seperempat dalam setahun.`),
      figure('Pendapatan TLNK dari setiap gigabita, rupiah', columns([['Kuartal III 2025', 3260], ['Kuartal IV', 3040], ['Kuartal I 2026', 2790], ['Kuartal II', 2560], ['Kuartal III', 2450]].map(([label, value], i) => ({ label, value, muted: i < 4 })), { height: 96 })),
      h('Perang harga yang tidak mau selesai'),
      p(
        'Paket 30 GB yang tahun lalu dijual Rp75.000 sekarang ada di Rp59.000. TLNK tidak memulainya, tetapi juga tidak berani berhenti duluan. Pelanggan seluler pindah hanya untuk selisih harga dua gelas kopi, dan semua operator tahu itu.',
        'Ada satu tanda yang membuat kami tidak ikut murung. Penurunan per kuartal mengecil: 8%, lalu 8% lagi, lalu 4%. Dua kuartal seperti yang terakhir dan garisnya mendatar.',
      ),
      figure('Harga penutupan TLNK, rupiah', lines([{ name: '', color: TEAL, points: points('TLNK', START, day) }], { height: 102 })),
      p(`Harga saham TLNK naik ${size(change(c('TLNK', START), c('TLNK', day)))} sejak 9 November dan ditutup di ${rp(c('TLNK', day))} hari ini. Pasar juga sedang menunggu.`),
      view(1, '<b>Netral.</b> Pelanggan baru tidak ada artinya sampai mereka membayar lebih. Ukuran kami: tagihan rata-rata kembali di atas Rp45.000.'),
      sources(prices(day), `Pelanggan, tagihan, dan pemakaian data: ${MADE_UP}`),
      english('TLNK gained 3.6 million customers in a year, yet mobile revenue barely moved (+0.4%). People use a quarter more data and pay 5% less, so each gigabyte earns 25% less than a year ago. The decline is slowing. We are neutral until the average bill is back above Rp45,000.'),
    ],
  };
};

// ───────────── 96: PNGN ─────────────
const noodles = ({ c, points }) => {
  const day = '2026-11-18';
  const steps = [{ label: 'Kuartal I', value: 21_400, total: true }, { label: 'Gandum', value: -2900 }, { label: 'Minyak|sawit', value: -600 }, { label: 'Harga jual|naik', value: 1700 }, { label: 'Isi|dikurangi', value: 900 }, { label: 'Kuartal III', value: 20_500, total: true }];
  return {
    lead: 'Gandum naik 14% sejak Maret. Kami membongkar satu karton mi instan untuk melihat siapa yang akhirnya membayar.',
    body: [
      p(
        'Coba timbang sebungkus mi instan Pangan Nusantara di dapur Anda. Kalau bungkusnya baru, isinya 72 gram. Di awal tahun masih 75 gram.',
        'Tiga gram itu cara paling sopan untuk menaikkan harga. Hampir tidak ada yang memperhatikan, dan pada hampir satu miliar bungkus sebulan, hasilnya lumayan.',
      ),
      figure('Laba kotor per karton mi instan, rupiah', bridge(steps, { from: 14_000, format: (v) => num(v), height: 146 }), 'Satu karton berisi 40 bungkus. Sumbu dimulai dari Rp14.000 supaya perubahannya terlihat.'),
      p('Gandum dan minyak sawit menambah biaya Rp3.500 per karton. PNGN menutup sebagian besar lewat dua jalan: harga jual yang naik, dan bungkus yang sedikit lebih ringan.'),
      figure('Siapa yang menanggung kenaikan Rp3.500', share([{ label: 'Pembeli, lewat harga', value: 1700, color: TEAL }, { label: 'Pembeli, lewat isi', value: 900, color: PURPLE }, { label: 'Pemegang saham', value: 900, color: ORANGE }], { format: (v) => rp(v) })),
      p('Tiga perempatnya jatuh ke pembeli. Itu menunjukkan merek PNGN masih kuat: volume penjualan hanya turun 1,2% setelah dua kali kenaikan harga. Produsen roti kecil yang memakai gandum yang sama tidak punya kemewahan itu.'),
      h('Berapa lama gudangnya bertahan'),
      timeline([['Sampai Januari', 'Memakai gandum dari kontrak bulan Juni, sekitar US$287 per ton. Awal Maret masih US$264.'], ['Februari', 'Gandum dari kontrak baru mulai masuk pabrik, sekitar US$301 per ton.'], ['Kuartal II 2027', 'Kalau harga tidak turun, kenaikan harga jual ketiga jadi pembicaraan serius.']]),
      p('Kami ragu langkah ketiga akan semulus dua yang pertama. Ada batas untuk mi seharga Rp3.800, dan warung biasanya lebih dulu tahu letaknya daripada analis.'),
      figure('Harga penutupan PNGN, rupiah', lines([{ name: '', color: TEAL, points: points('PNGN', START, day) }], { height: 112 })),
      p(`Sahamnya ditutup di ${rp(c('PNGN', day))}, hanya ${size(change(c('PNGN', START), c('PNGN', day)))} di atas posisi 9 November.`),
      view(2, '<b>Positif, dengan mata terbuka.</b> Merek yang bisa menaikkan harga tanpa kehilangan pembeli itu langka. Ujiannya datang bulan Februari.'),
      sources(prices(day), `Biaya, volume, dan kontrak gandum: ${MADE_UP}`),
      english('Wheat is up 14% since March. We took one carton of PNGN noodles apart: costs rose by Rp3,500, of which buyers pay Rp2,600 through higher prices and slightly lighter packs, and shareholders Rp900. Sales volume fell only 1.2%, a sign of a strong brand. The test comes in February, when wheat bought at today’s higher price reaches the factory.'),
    ],
  };
};

// ───────────── 105: for staff ─────────────
const internal = () => ({
  lead: 'Untuk penulis dan penyunting riset. Berlaku hari ini.',
  body: [
    p('Dua catatan bulan ini terbit tanpa baris kepentingan penulis. Keduanya sudah diperbaiki. Supaya tidak terulang, periksa ini sebelum menekan Terbitkan.'),
    table(['Yang diperiksa', 'Siapa', 'Kapan'], [['Kepemilikan saham yang dibahas', 'penulis', 'saat draf diserahkan'], ['Sumber setiap angka usaha', 'penyunting', 'sebelum persetujuan'], ['Harga dan tanggal penutupan', 'penyunting', 'pada hari terbit']]).replace('<table>', '<table class="words">'),
    h('Memegang sahamnya, boleh menulis?'),
    p('Boleh, selama tertulis. Penulis yang membeli atau menjual saham itu dalam tujuh hari terakhir menyerahkan catatannya kepada rekan lain.'),
    quote('Kalau ragu, tulis. Baris pengungkapan yang terlalu panjang belum pernah merugikan pembaca.'),
    sources('Pedoman internal rekaan Tim Riset BIONS.'),
    english('For research staff: authors state their holdings, editors check sources and closing prices, and anyone who traded the stock in the last seven days hands the note to a colleague.'),
  ],
});

export const DEMO_NOTES = {
  '101-v2': orderLimitV2, '101-v1': orderLimitV1, '102-v1': () => settlement(HOLIDAY_CHRISTMAS), '103-v3': bnsaFinal, '103-v2': bnsaQ3, '103-v1': bnsaQ2, '104-v1': twoBanks, '105-v1': internal, '98-v1': demoWeek, '97-v1': telco, '96-v1': noodles,
};
