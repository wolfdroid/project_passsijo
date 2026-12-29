/**
 * The research notes of the real app (npm run seed:research puts them in the database).
 *
 * Every price comes from the database through `c`, `points`, `turnover` and `vol`, so a note cannot state another price than the
 * app shows. The words around them were written for the price path of 24 December 2026: read them again when that path changes.
 * The new notes use only the stocks that `npm run seed:market` adds (their path is the same on every database filled that day);
 * the six stocks of the template appear only up to 2 March 2026, where the template fixes their prices.
 *
 * What the companies sell, earn and owe is made up here. BIONS gives no recommendations: a note has a view of the business and
 * its risks, and no target price. The one exception is the trading idea of the template, whose prices are rows of the database.
 */
import {
  ORANGE, PURPLE, TEAL, box, bridge, change, columns, en, english, figure, gains, h, lines, list, longDate, num, p, quote, ranges, rp, share, signed, size, sources, table, tiles, timeline, versus, view,
} from './layout.js';
import { HOLIDAY_NEW_YEAR, orderLimitV1, orderLimitV2, settlement } from './learn.js';

const NONE = 'Tidak memiliki saham yang dibahas.';
const DESK = { displayName: 'Tim Riset BIONS (SIM)', organization: 'BIONS (simulasi)', authorType: 'EDITORIAL', conflictDisclosure: 'Tidak ada kepentingan yang perlu diungkapkan.' };
const GALUH = { displayName: 'Galuh Paramita (SIM)', organization: 'BIONS (simulasi)', authorType: 'INTERNAL_ANALYST', conflictDisclosure: NONE };
const YUDHA = { displayName: 'Yudha Kertajaya (SIM)', organization: 'BIONS (simulasi)', authorType: 'INTERNAL_ANALYST', conflictDisclosure: NONE };
const NILAM = { displayName: 'Nilam Sekarwati (SIM)', organization: 'BIONS (simulasi)', authorType: 'INTERNAL_ANALYST', conflictDisclosure: NONE };
/** The authors the database template already has. */
const ANALYST = { displayName: 'Analis BNS (SIM)', organization: 'BNS Riset (SIM)', authorType: 'INTERNAL_ANALYST' };
const PARTNER = { displayName: 'Riset Mitra (SIM)', organization: 'Mitra Riset Simulasi', authorType: 'EXTERNAL_ANALYST', conflictDisclosure: 'Mitra tidak memiliki hubungan dengan emiten (simulasi).' };
const EDITORS = { displayName: 'Redaksi BNS (SIM)', organization: 'BNS Riset (SIM)', authorType: 'EDITORIAL', conflictDisclosure: 'Tidak ada konflik (simulasi).' };

const prices = (until) => `Harga: data harian simulasi BIONS sampai penutupan ${longDate(until)}.`;
const trillion = (value) => `Rp${num(value / 1e12, 1)} T`;

// ───────────── 24 December: LGMR ─────────────
const lgmr = ({ c, points, turnover }) => {
  const day = '2026-12-24';
  const low = c('LGMR', '2026-05-27');
  const now = c('LGMR', day);
  const shares = 24e9;
  const ounces = 4.4e6;
  const perOunce = (price) => `Rp${num((price * shares) / ounces / 1e6, 1)} juta`;
  return {
    lead: `Dari titik terendahnya pada 27 Mei, saham LGMR sudah naik ${size(change(low, now), 0)}. Cadangan bijihnya, tentu saja, tidak ikut berlipat.`,
    body: [
      p(
        `Akhir Mei lalu saham PT Logam Mulia Rimba ditutup di ${rp(low)} dan hampir tidak ada yang membicarakannya. Bulan ini lain cerita. Hampir setiap pertanyaan yang masuk ke meja riset menyebut empat huruf itu, dan bunyinya kurang lebih sama: masih bisa naik?`,
        'Kami tidak punya jawabannya, dan agak curiga pada siapa pun yang mengaku punya. Yang bisa kami lakukan adalah memisahkan kenaikan yang ada alasannya dari kenaikan yang hanya mengekor kenaikan.',
      ),
      tiles([
        { label: 'Penutupan 24 Desember', value: rp(now), note: `${signed(change(c('LGMR', '2026-12-23'), now))} dari sehari sebelumnya`, tone: 'up' },
        { label: 'Sejak 27 Mei', value: signed(change(low, now), 0), note: `dari ${rp(low)}` },
        { label: 'Nilai pasar', value: trillion(now * shares), note: '24 miliar saham' },
      ]),
      figure('Harga penutupan LGMR sepanjang 2026, rupiah', lines([{ name: '', color: TEAL, points: points('LGMR', '2026-01-02', day) }], { marks: [{ d: '2026-05-27', label: `27 Mei, ${num(low)}`, below: true }, { d: '2026-11-27', label: `27 Nov, ${num(c('LGMR', '2026-11-27'))}`, below: true, anchor: 'start' }], height: 136 })),
      h('Bagian pertama kenaikan ada dasarnya'),
      p(
        `Dari Mei sampai akhir November harga naik ${size(change(low, c('LGMR', '2026-11-27')), 0)}. Di periode yang sama pabrik pengolahan kedua mulai jalan, dan produksi kuartal III melonjak. Biaya tunai per ons turun, karena pabrik baru memakai listrik jaringan sementara yang lama masih mengandalkan solar.`,
      ),
      figure('Produksi emas per kuartal, ribu ons', columns([{ label: 'Kuartal IV 2025', value: 30, muted: true }, { label: 'Kuartal I', value: 31, muted: true }, { label: 'Kuartal II', value: 34, muted: true }, { label: 'Kuartal III', value: 47 }], { height: 94 }), 'Angka usaha rekaan untuk simulasi.'),
      p('Produksi naik 38% dalam satu kuartal bukan hal kecil untuk tambang seukuran ini. Kalau ada yang bilang seluruh reli LGMR cuma spekulasi, kami tidak sependapat.'),
      h('Bagian keduanya lebih sulit dijelaskan'),
      p(
        `Sejak 27 November harga bertambah lagi ${size(change(c('LGMR', '2026-11-27'), now), 0)}. Selama empat minggu itu perusahaan tidak mengumumkan apa pun yang berarti. Yang bertambah hanya keramaiannya. Nilai transaksi harian rata-rata pada Juli sekitar Rp${num(turnover('LGMR', '2026-07') / 1e9)} miliar; bulan ini Rp${num(turnover('LGMR', '2026-12', day) / 1e9)} miliar.`,
        'Harga boleh saja mendahului kabar. Hanya, siapa pun yang membeli sekarang sedang membayar untuk sesuatu yang belum tertulis di laporan mana pun.',
      ),
      table(['Yang dibayar pasar', '27 Mei', '24 Desember'], [['Harga saham', rp(low), rp(now)], ['Nilai pasar', trillion(low * shares), trillion(now * shares)], ['Cadangan, juta ons', num(ounces / 1e6, 1), num(ounces / 1e6, 1)], ['Nilai pasar per ons cadangan', perOunce(low), perOunce(now)]]),
      p('Baris terakhir itu yang kami tempel di dinding. Emas di dalam tanah belum tentu keluar, dan mengeluarkannya butuh biaya. Pembeli hari ini membayar dua kali lipat untuk setiap ons yang masih terkubur dibanding pembeli bulan Mei.'),
      view(1, '<b>Netral.</b> Usahanya membaik dan kami senang melihatnya. Harganya berlari lebih cepat. Kami menunggu angka produksi kuartal IV sebelum mengubah pandangan.'),
      h('Tanggal yang kami lingkari'),
      timeline([['Akhir Januari', 'Laporan produksi kuartal IV. Di bawah 45 ribu ons, cerita pabrik kedua mulai goyah.'], ['Maret', 'Laporan tahunan, termasuk hitungan ulang umur tambang.'], ['Semester I', 'Keputusan izin perluasan lubang timur. Tanpa izin ini, cadangan habis sekitar 2040.']]),
      box('Yang bisa membuat kami keliru', p('Kadar bijih di lubang timur bisa lebih baik dari perkiraan, dan reli ini ternyata hanya terlalu cepat beberapa bulan. Sebaliknya, satu kuartal hujan lebat cukup untuk memangkas produksi seperti awal 2025.'), 'peach'),
      sources(prices(day), 'Produksi, cadangan, dan jadwal: angka rekaan dari berkas emiten simulasi.'),
      english(`LGMR has risen ${en(size(change(low, now), 0))} since 27 May. The first part had a reason: a second plant lifted quarterly output from 34,000 to 47,000 ounces. The last four weeks added ${size(change(c('LGMR', '2026-11-27'), now), 0)} without any news, only heavier trading. Our view of the business is neutral until the fourth-quarter output report in late January.`),
    ],
  };
};

// ───────────── 22 December: GRYA and SMNC ─────────────
const property = ({ c, points, logo }) => {
  const [from, day] = ['2026-06-17', '2026-12-22'];
  const index = (symbol) => points(symbol, from, day).map(({ d, v }, _, all) => ({ d, v: (v / all[0].v) * 100 }));
  return {
    lead: `Saham GRYA naik ${size(change(c('GRYA', from), c('GRYA', day)), 0)} dalam enam bulan. Kalau rumah benar-benar sedang dibangun, kami berharap melihatnya di volume semen. Sejauh ini belum.`,
    body: [
      p(
        'Ada kebiasaan lama di meja riset kami: jangan tanya pengembang apakah penjualannya bagus, tanya sopir truk semennya.',
        'Jadi ketika saham PT Griya Kencana Properti bangkit dari titik terendahnya pada pertengahan Juni, kami membuka angka PT Semen Cakra Nusa. Logikanya sederhana. Rumah butuh fondasi, fondasi butuh semen, dan semen dikirim beberapa minggu setelah kontrak diteken.',
      ),
      figure('Harga saham sejak 17 Juni 2026, awal = 100', lines([{ name: 'GRYA', color: TEAL, points: index('GRYA') }, { name: 'SMNC', color: ORANGE, points: index('SMNC') }], { height: 152 }), `Pada 22 Desember GRYA ditutup di ${rp(c('GRYA', day))} dan SMNC di ${rp(c('SMNC', day))}.`),
      p(`Dua garis itu berpisah jalan. GRYA naik ${size(change(c('GRYA', from), c('GRYA', day)), 0)}, SMNC turun ${size(change(c('SMNC', from), c('SMNC', day)), 0)}. Pasar seolah percaya orang akan membeli rumah yang dibangun tanpa semen.`),
      figure('Penjualan semen SMNC, ribu ton per bulan', columns([['Jun', 512], ['Jul', 534], ['Agu', 541], ['Sep', 528], ['Okt', 537], ['Nov', 531]].map(([label, value]) => ({ label, value })), { height: 104, color: ORANGE })),
      h('Jawabannya ada di jenis yang dijual'),
      p('Penjualan GRYA memang melonjak: dari Rp465 miliar di kuartal II menjadi Rp742 miliar di kuartal III. Tetapi lihat isinya.'),
      figure('Pra-penjualan GRYA kuartal III 2026, Rp742 miliar', share([{ label: 'Kaveling tanah', value: 58, color: ORANGE }, { label: 'Rumah tapak', value: 31, color: TEAL }, { label: 'Ruko', value: 11, color: PURPLE }])),
      p(
        'Lebih dari separuhnya kaveling. Pembeli membayar tanah, memagarinya, lalu menunggu. Tidak ada truk semen yang berangkat ke tanah kosong.',
        'Uangnya tetap nyata, dan margin kaveling justru lebih tebal dari margin rumah. Yang mengganggu kami adalah umurnya. Kaveling hanya bisa dijual sekali, dan bank tanah GRYA di koridor barat tinggal 214 hektare. Dengan laju kuartal lalu, itu cukup untuk sekitar tiga tahun.',
      ),
      versus([
        { title: 'GRYA', logo: logo('GRYA'), text: 'Netral. Kasnya membaik, tetapi mesinnya belum tentu berulang.', rows: [['Harga', rp(c('GRYA', day))], ['Sejak awal tahun', signed(change(c('GRYA', '2025-12-30'), c('GRYA', day)))], ['Kaveling di penjualan', '58%'], ['Utang bersih / ekuitas', '41%']] },
        { title: 'SMNC', logo: logo('SMNC'), text: 'Netral. Murah karena memang belum ada pemicunya.', rows: [['Harga', rp(c('SMNC', day))], ['Sejak awal tahun', signed(change(c('SMNC', '2025-12-30'), c('SMNC', day)))], ['Pabrik terpakai', '63%'], ['Kas bersih', 'Rp1,2 T']] },
      ]),
      p('Kami akan berubah pikiran kalau porsi rumah tapak GRYA melewati 45%, atau kalau penjualan semen menembus 560 ribu ton dua bulan berturut-turut. Salah satu saja sudah cukup.'),
      box('Risiko', list('Bunga kredit pemilikan rumah naik lagi, dan pembeli kaveling yang mencicil mulai mundur.', 'Proyek pemerintah bisa mengangkat volume semen tanpa ada hubungannya dengan rumah. Kalau itu terjadi, indikator kami menyesatkan.'), 'peach'),
      sources(prices(day), 'Penjualan, volume semen, dan neraca: angka rekaan dari berkas emiten simulasi.'),
      english(`Property stock GRYA is up ${size(change(c('GRYA', from), c('GRYA', day)), 0)} since mid-June while cement maker SMNC fell ${size(change(c('SMNC', from), c('SMNC', day)), 0)}. The gap makes sense once you see what GRYA sold: 58% of third-quarter presales were empty plots, which need no cement and can be sold only once. We are neutral on both until more houses are actually built.`),
    ],
  };
};

// ───────────── 21 December: BSYN and BDGC ─────────────
const banks = ({ c, logo }) => {
  const day = '2026-12-21';
  const months = (cost, active, income) => cost / active / income;
  return {
    lead: 'BDGC menarik jutaan nasabah baru setahun ini, BSYN hampir tidak. Kami tetap lebih tenang membaca laporan BSYN.',
    body: [
      p('Berapa lama seorang nasabah harus bertahan supaya biaya menariknya kembali? Di PT Bank Digital Cakrawala jawabannya hampir delapan tahun. Di PT Bank Syariah Amanah Nusa, enam bulan.'),
      figure('Bulan yang dibutuhkan sampai biaya menarik nasabah tertutup', gains([{ label: 'BDGC', value: months(186_000, 0.38, 5200), logo: logo('BDGC') }, { label: 'BSYN', value: months(74_000, 0.57, 21_500), logo: logo('BSYN') }], { format: (v) => `${num(v)}`, rowHeight: 21 }), 'Biaya menarik satu nasabah dibagi porsi nasabah aktif, lalu dibagi pendapatan bersih per nasabah aktif per bulan.'),
      p('Hitungan itu kasar dan kami tahu kelemahannya. Pendapatan per nasabah digital bisa naik cepat kalau mereka mulai meminjam. Tetapi sampai hari itu tiba, setiap promo tabungan berhadiah adalah uang yang keluar lebih dulu.'),
      h('Dua bank, dua kebiasaan'),
      p(
        'Lihat saldo rata-ratanya. Orang membuka rekening BDGC untuk mengambil bonusnya, memakai kartunya dua kali, lalu gajinya tetap masuk ke bank lama. Enam dari sepuluh nasabahnya tidak membuka aplikasi sama sekali bulan lalu.',
        'BSYN kebalikannya. Pertumbuhannya membosankan dan cabangnya terlalu banyak. Namun tabungan haji dan gaji guru sekolah tidak pindah gara-gara voucer kopi.',
      ),
      table(
        ['Kuartal III 2026', 'BDGC', 'BSYN'],
        [
          ['Nasabah', '4,1 juta', '11,6 juta'],
          ['Pertumbuhan setahun', '+62%', '+6%'],
          ['Aktif tiap bulan', '38%', '57%'],
          ['Saldo rata-rata', 'Rp410 ribu', 'Rp7,8 juta'],
          ['Biaya menarik satu nasabah', 'Rp186 ribu', 'Rp74 ribu'],
          ['Pembiayaan bermasalah', '4,6%', '2,1%'],
          ['Laba bersih', 'Rp21 miliar', 'Rp1,9 triliun'],
        ],
        { note: 'Angka usaha rekaan untuk simulasi.' },
      ),
      h('Pasar sudah mulai menghitung juga'),
      figure('Rentang harga penutupan 2026 dan posisi 21 Desember, rupiah', ranges([{ label: 'BDGC', logo: logo('BDGC'), low: c('BDGC', '2026-03-12'), high: c('BDGC', '2026-11-20'), now: c('BDGC', day) }, { label: 'BSYN', logo: logo('BSYN'), low: c('BSYN', '2026-03-31'), high: c('BSYN', '2026-12-15'), now: c('BSYN', day) }])),
      p(`Saham BDGC masih ${size(change(c('BDGC', '2025-12-30'), c('BDGC', day)), 0)} di atas penutupan tahun lalu, tetapi sudah turun ${size(change(c('BDGC', '2026-11-20'), c('BDGC', day)), 0)} dari puncaknya sebulan silam. BSYN hanya berjarak ${size(change(c('BSYN', '2026-12-15'), c('BSYN', day)), 0)} dari puncaknya, yang disentuh dua kali pekan lalu.`),
      view(0, '<b>BDGC: hati-hati.</b> Pembiayaan bermasalahnya sudah 4,6% padahal pinjamannya masih muda. Biasanya angka itu naik dulu sebelum turun.'),
      view(2, '<b>BSYN: positif.</b> Dana murah 61% dari simpanan memberi ruang bernapas kalau suku bunga bergerak ke arah yang salah.'),
      p('Pembaca boleh bertanya, bukankah bank digital memang harus rugi dulu? Boleh. Kami hanya ingin melihat tanda bahwa nasabahnya menetap. Porsi aktif di atas 50% akan membuat kami menulis ulang catatan ini dengan nada yang jauh lebih ramah.'),
      sources(prices(day), 'Data nasabah dan laba: angka rekaan dari berkas emiten simulasi.'),
      english('Digital bank BDGC grew its customers by 62% in a year, yet only 38% are active and each costs so much to win that the money returns after almost eight years. Islamic bank BSYN grows slowly, but its customers stay and pay back their cost in six months. We are cautious on BDGC and positive on BSYN.'),
    ],
  };
};

// ───────────── 18 December: the week ─────────────
const WATCHED = ['BDGC', 'BSYN', 'FRMA', 'GRYA', 'HTWN', 'JLTN', 'KPSB', 'KRGO', 'LGMR', 'LMNS', 'MPLS', 'OTKB', 'RTLM', 'SEHT', 'SMNC', 'TMBG'];
const week = ({ c, logo }) => {
  const [from, day] = ['2026-12-11', '2026-12-18'];
  const rows = WATCHED.map((symbol) => ({ label: symbol, logo: logo(symbol), value: change(c(symbol, from), c(symbol, day)), strong: ['KRGO', 'MPLS'].includes(symbol) })).sort((a, b) => b.value - a.value);
  const days = ['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18'];
  const up = rows.filter((row) => row.value > 0).length;
  return {
    lead: `Dari 16 saham di daftar pantauan kami, ${up} naik dan ${16 - up} turun. Dua di antaranya mengambil hampir semua perhatian.`,
    body: [
      figure('Perubahan harga sepekan, penutupan 11 ke 18 Desember', gains(rows, { rowHeight: 12.3 })),
      h('KRGO: gudang penuh, kapal juga'),
      p(
        `Kargo Lintas Samudra naik ${size(rows.find((r) => r.label === 'KRGO').value)} ke ${rp(c('KRGO', day))}, hanya sekali tergelincir pada hari Kamis. Pemicunya pengumuman Senin pagi: tarif peti kemas rute timur naik 9% mulai Januari, dan 80% kapasitasnya sudah dipesan.`,
        'Kami senang, dengan satu catatan. Desember selalu ramai untuk perusahaan logistik. Ujian sebenarnya datang bulan Februari, saat toko menghabiskan stok dan kapal pulang setengah kosong.',
      ),
      h('MPLS: lima hari, lima kali turun'),
      p(`Sepekan lalu harganya masih ${rp(c('MPLS', from))}. Jumat ini ${rp(c('MPLS', day))}. Tidak ada kabar buruk baru, dan itu yang membuat kami waspada: penurunan tanpa kabar sering berarti ada pemegang besar yang sedang keluar. Mengapa labanya rapuh, sudah kami bahas pada catatan 10 Desember.`),
      table(['Penutupan', ...['Sen', 'Sel', 'Rab', 'Kam', 'Jum']], ['KRGO', 'LGMR', 'MPLS'].map((symbol) => [symbol, ...days.map((d) => num(c(symbol, d)))])),
      p(`LGMR menambah ${size(change(c('LGMR', from), c('LGMR', day)))} dan mulai membuat kami gelisah; kami sedang menyiapkan tulisan tersendiri. TMBG kehilangan ${size(change(c('TMBG', from), c('TMBG', day)))}, sebagian besar pada hari Senin, setelah harga jual batu baranya untuk Januari ditetapkan lebih rendah. OTKB ditutup di ${rp(c('OTKB', '2026-12-14'))} empat hari berturut-turut; kami sempat mengira datanya macet.`),
      box('Pekan depan pendek', list('Jumat libur. Transaksi hari Rabu selesai Senin, 28 Desember; transaksi hari Kamis baru selesai Selasa, 29 Desember.', 'Butuh kas sebelum Natal? Selasa adalah hari terakhir untuk menjual.'), 'butter'),
      sources(prices(day), 'Tarif dan pesanan KRGO: angka rekaan dari berkas emiten simulasi.'),
      english(`Of the 16 stocks we follow, ${up} rose this week and ${16 - up} fell. Shipping company KRGO gained ${en(size(rows.find((r) => r.label === 'KRGO').value))} on higher container rates; MPLS lost ${en(size(rows.find((r) => r.label === 'MPLS').value))} without any news. Trades of Thursday 24 December settle on Tuesday 29 December.`),
    ],
  };
};

// ───────────── 16 December: SEHT ─────────────
const hospital = ({ c, points }) => {
  const day = '2026-12-16';
  const [before, after] = [{ beds: 3410, full: 0.68, rate: 2.91 }, { beds: 3870, full: 0.71, rate: 2.88 }];
  const nights = (x) => x.beds * x.full * 92;
  const income = (x) => (nights(x) * x.rate) / 1000; // rupiah in billions
  const volume = ((nights(after) - nights(before)) * before.rate) / 1000;
  return {
    lead: 'Tiga rumah sakit baru, dan ranjangnya cepat terisi. Tinggal satu yang belum bergerak: harga yang boleh ditagihkan.',
    body: [
      p(
        'Tujuh puluh satu dari setiap seratus ranjang PT Sehat Nusantara Medika terisi pada kuartal III. Untuk jaringan yang membuka tiga rumah sakit dalam setahun, itu angka yang bagus sekali.',
        'Rumah sakit baru biasanya sepi. Dokternya belum dikenal, kerja sama dengan penjamin belum lengkap, dan warga masih ragu. Pengalaman kami mengikuti sektor ini, butuh sekitar dua tahun sampai sebuah gedung baru ramai. Rumah sakit SEHT di Teluk Sagara melakukannya dalam delapan bulan.',
      ),
      table(['Rumah sakit baru', 'Dibuka', 'Ranjang', 'Terisi'], [['Kota Arunika', 'Januari', '160', '58%'], ['Teluk Sagara', 'Februari', '140', '73%'], ['Bukit Lestari', 'Juli', '160', '41%']], { note: 'Nama tempat dan angkanya rekaan. Terisi: rata-rata September 2026.' }),
      figure('Ranjang terisi di seluruh jaringan', columns([['Kuartal III 2025', 68], ['Kuartal IV', 66], ['Kuartal I 2026', 67], ['Kuartal II', 69], ['Kuartal III', 71]].map(([label, value], i) => ({ label, value, muted: i < 4 })), { height: 92, format: (v) => `${v}%` })),
      h('Semua pertumbuhan datang dari jumlah pasien'),
      p(`Pendapatan rawat inap naik ${size(change(income(before), income(after)), 0)} menjadi Rp${num(income(after))} miliar. Kalau dipecah, ceritanya jadi lebih jelas: pasien bertambah banyak, sementara tagihan per hari malah turun tipis dari Rp2,91 juta ke Rp2,88 juta.`),
      figure('Pendapatan rawat inap kuartal III, miliar rupiah', bridge([{ label: '2025', value: income(before), total: true }, { label: 'Hari rawat|bertambah', value: volume }, { label: 'Tagihan|per hari', value: income(after) - income(before) - volume }, { label: '2026', value: income(after), total: true }], { from: 500, format: (v) => num(v), height: 136 }), 'Sumbu dimulai dari Rp500 miliar supaya perubahannya terlihat.'),
      p('Penyebabnya bauran pasien. Porsi pasien program jaminan naik dari 41% ke 46%, dan tarif program itu tidak berubah sejak awal 2025. SEHT bekerja lebih keras untuk uang yang sama per orang.'),
      view(2, '<b>Positif.</b> Kami menyukai usahanya, lebih daripada kami menyukai laporan kuartal terakhirnya. Ranjang yang terisi sulit ditiru pesaing. Tarif bisa ditinjau kapan saja.'),
      figure('Harga penutupan SEHT 2026, rupiah', lines([{ name: '', color: TEAL, points: points('SEHT', '2026-01-02', day) }], { height: 132, marks: [{ d: '2026-06-15', label: `15 Jun, ${num(c('SEHT', '2026-06-15'))}` }] })),
      p(`Sahamnya naik ${size(change(c('SEHT', '2025-12-30'), c('SEHT', day)), 0)} sejak awal tahun, tetapi belum pernah kembali ke puncak bulan Juni. Pasar sepertinya menunggu hal yang sama dengan kami.`),
      h('Kalau tarif tidak juga naik'),
      p('Gaji perawat naik 7% bulan depan. Dengan tagihan per hari yang diam di tempat, kami menghitung margin usaha turun sekitar satu setengah poin pada semester I. Tidak menyenangkan, juga tidak mengubah alasan kami menyukai perusahaan ini. Yang akan mengubahnya adalah kalau Bukit Lestari masih di bawah 50% pada pertengahan tahun depan.'),
      sources(prices(day), 'Ranjang, tarif, dan pendapatan: angka rekaan dari berkas emiten simulasi.'),
      english(`Hospital group SEHT filled 71% of its beds in the third quarter, even after opening three new hospitals. Inpatient revenue grew ${size(change(income(before), income(after)), 0)}, all of it from more patients: the bill per day slipped slightly because the share of public-insurance patients rose. We are positive on the business and are waiting for a tariff review.`),
    ],
  };
};

// ───────────── 10 December: MPLS ─────────────
const listed = ({ c, points, vol }) => {
  const [first, day] = ['2026-02-10', '2026-12-10'];
  return {
    lead: 'Pendapatannya dari pulsa, labanya dari iklan, harapannya dari kreator. Tiga usaha dalam satu kode saham.',
    body: [
      figure('Harga penutupan MPLS sejak hari pertama, rupiah', lines([{ name: '', color: TEAL, points: points('MPLS', first, day) }], { height: 146, marks: [{ d: first, label: num(c('MPLS', first)), anchor: 'start' }, { d: '2026-11-24', label: `24 Nov, ${num(c('MPLS', '2026-11-24'))}`, anchor: 'end' }] })),
      p(
        `Saham PT Media Pulsa Kreatif mulai diperdagangkan 10 Februari dan ditutup di ${rp(c('MPLS', first))} pada hari pertama. Sepuluh bulan kemudian harganya ${rp(c('MPLS', day))}. Naik ${size(change(c('MPLS', first), c('MPLS', day)), 0)}, dengan perjalanan yang tidak cocok untuk orang yang mudah cemas: rata-rata bergerak ${size(vol('MPLS', first, day))} sehari.`,
        'Ulang tahun pertama sudah dekat, jadi ini waktu yang baik untuk bertanya apa sebenarnya yang dibeli pemegang sahamnya.',
      ),
      h('Dari mana uangnya, dari mana labanya'),
      figure('Pendapatan sembilan bulan 2026', share([{ label: 'Pulsa dan paket data', value: 71, color: TEAL }, { label: 'Iklan', value: 18, color: ORANGE }, { label: 'Langganan kreator', value: 11, color: PURPLE }])),
      figure('Laba kotor pada periode yang sama', share([{ label: 'Pulsa dan paket data', value: 12, color: TEAL }, { label: 'Iklan', value: 48, color: ORANGE }, { label: 'Langganan kreator', value: 40, color: PURPLE }])),
      p('Menjual pulsa memberi untung tiga rupiah dari setiap seratus rupiah. Usaha ini besar, ramai, dan hampir tidak menghasilkan apa-apa selain lalu lintas pengguna. Yang membayar gaji karyawan adalah iklan yang mereka lihat sambil mengisi pulsa.', 'Itu model yang masuk akal selama orang masih mengisi pulsa di aplikasi MPLS. Bank dan dompet digital menjual pulsa yang sama persis, sering kali tanpa biaya admin.'),
      quote('Kami khawatir pada hari ketika pengguna tidak lagi punya alasan mampir.'),
      h('Uang penawaran perdana'),
      p('Dari Rp810 miliar yang terkumpul, Rp300 miliar sudah terpakai sampai September. Separuhnya untuk menarik kreator lewat jaminan penghasilan minimum. Jaminan itu habis bulan Maret, dan saat itulah kita akan tahu berapa kreator yang bertahan karena menyukai tempatnya.'),
      timeline([['10 Feb 2026', 'Hari pertama di bursa simulasi.'], ['Agustus', 'Langganan kreator diluncurkan.'], ['10 Feb 2027', 'Masa tahan saham para pendiri berakhir, 62% dari seluruh saham.'], ['Maret 2027', 'Jaminan penghasilan kreator selesai.']]),
      view(0, '<b>Hati-hati.</b> Dua tanggal penting jatuh berdekatan awal tahun depan, dan keduanya bisa menambah penjual. Usahanya menarik diikuti. Kami belum melihat alasan untuk terburu-buru.'),
      sources(prices(day), 'Pendapatan, laba kotor, dan pemakaian dana: angka rekaan dari berkas emiten simulasi.'),
      english(`MPLS closed at ${en(rp(c('MPLS', day)))}, ${size(change(c('MPLS', first), c('MPLS', day)), 0)} above its first day in February. Phone credit brings 71% of revenue but only 12% of gross profit; advertising and creator subscriptions earn the rest. The founders’ lock-up ends in February 2027 and creator guarantees end in March. We are cautious.`),
    ],
  };
};

// ───────────── 9 December: TMBG and LMNS ─────────────
const energy = ({ c, points, vol, logo }) => {
  const day = '2026-12-09';
  const base = '2025-12-30';
  const index = (symbol) => points(symbol, base, day).map(({ d, v }, _, all) => ({ d, v: (v / all[0].v) * 100 }));
  return {
    lead: 'TMBG menjual batu bara, LMNS membakarnya. Harga yang sama menyakiti yang satu dan melegakan yang lain.',
    body: [
      p(
        'Dua perusahaan ini sering ditaruh di keranjang yang sama karena keduanya bersektor energi. Menurut kami itu keliru. Mereka lebih mirip pembeli dan penjual di dua sisi meja.',
      ),
      figure('Harga saham sepanjang 2026, 30 Desember 2025 = 100', lines([{ name: 'TMBG', color: ORANGE, points: index('TMBG') }, { name: 'LMNS', color: TEAL, points: index('LMNS') }], { height: 132 }), `Penutupan 9 Desember: TMBG ${rp(c('TMBG', day))}, LMNS ${rp(c('LMNS', day))}.`),
      versus([
        { title: 'TMBG', logo: logo('TMBG'), text: 'Tambang. Untung kalau harga batu bara naik.', rows: [['Sejak awal tahun', signed(change(c('TMBG', base), c('TMBG', day)))], ['Gerak harian', size(vol('TMBG', base, day))], ['Volume 9 bulan', '21,4 juta ton'], ['Umur cadangan', '13 tahun']] },
        { title: 'LMNS', logo: logo('LMNS'), text: 'Pembangkit. Untung kalau harga batu bara turun.', rows: [['Sejak awal tahun', signed(change(c('LMNS', base), c('LMNS', day)))], ['Gerak harian', size(vol('LMNS', base, day))], ['Kapasitas', '5.160 MW'], ['Kontrak jual listrik', '19 tahun']] },
      ]),
      h('Hampir sembilan puluh dolar, sebentar saja'),
      p('Harga jual rata-rata TMBG sempat menyentuh US$88 per ton di kuartal III, lalu mundur ke kisaran US$77 pada Oktober dan November. Sahamnya mengikuti dengan setia: puncak September, setelah itu turun.'),
      figure('Harga jual rata-rata TMBG, dolar AS per ton', columns([['Kuartal IV 2025', 74], ['Kuartal I', 69], ['Kuartal II', 76], ['Kuartal III', 88], ['Okt–Nov', 77]].map(([label, value], i) => ({ label, value, muted: i !== 4 })), { height: 102, color: ORANGE })),
      p('LMNS menikmati sebaliknya, meski tidak sepenuhnya. Lebih dari separuh biayanya memang batu bara, tetapi sebagian penurunan harga harus dikembalikan ke pembeli listrik lewat rumus tarif. Yang tersisa untuk perusahaan sekitar sepertiganya.'),
      figure('Ke mana biaya LMNS pergi', share([{ label: 'Batu bara', value: 54, color: ORANGE }, { label: 'Pemeliharaan', value: 17, color: TEAL }, { label: 'Bunga', value: 16, color: PURPLE }, { label: 'Lain-lain', value: 13, color: '#6b7580' }])),
      h('Mana yang lebih enak dipelajari dulu?'),
      p(
        'LMNS. Alasannya sepele: Anda bisa memahami laporannya dalam satu sore. Listrik terjual, bahan bakar terpakai, utang terbayar. TMBG menuntut Anda punya pendapat tentang harga batu bara, dan pendapat kami soal itu tidak lebih baik dari lemparan koin.',
        `Harga ketenangan itu ada. Kalau batu bara tiba-tiba kembali ke US$88, pemegang LMNS hanya akan menonton. Tetapi ingat paruh kedua ceritanya: TMBG naik dari ${rp(c('TMBG', '2026-06-30'))} pada akhir Juni ke ${rp(c('TMBG', '2026-09-10'))} pada 10 September, lalu mengembalikan semuanya sebelum November habis.`,
      ),
      box('Risiko yang mudah terlupa', list('TMBG: kewajiban memasok dalam negeri di harga tetap bisa dinaikkan dari 25% volume.', 'LMNS: dua unit tertuanya berusia 27 tahun. Satu kerusakan panjang menghapus laba sekuartal.'), 'peach'),
      sources(prices(day), 'Volume, harga jual, dan susunan biaya: angka rekaan dari berkas emiten simulasi.'),
      english(`Coal miner TMBG and power producer LMNS sit on opposite sides of the same price. Coal fell from US$88 to about US$77 a ton, and TMBG shares are down ${en(size(change(c('TMBG', base), c('TMBG', day))))} for the year while LMNS is up ${en(size(change(c('LMNS', base), c('LMNS', day))))}. If you are new to the sector, start with LMNS: its accounts are easier to follow.`),
    ],
  };
};

// ───────────── 2 December: JLTN ─────────────
const toll = ({ c, points, vol }) => {
  const day = '2026-12-01';
  const debt = 9.4;
  return {
    lead: 'Tiga ruas tol, pendapatan yang bisa ditebak, dan utang yang perlu dibaca dua kali.',
    body: [
      p(
        'Kami jarang menerima pertanyaan tentang PT Jalan Tol Lintas Nusa. Wajar. Tidak ada peluncuran produk, tidak ada direktur yang rajin tampil di acara bincang-bincang. Mobil lewat, kartu ditempel, uang masuk.',
      ),
      tiles([
        { label: 'Penutupan 1 Desember', value: rp(c('JLTN', day)), note: `${signed(change(c('JLTN', '2025-12-30'), c('JLTN', day)))} sejak awal tahun`, tone: 'up' },
        { label: 'Gerak harian rata-rata', value: size(vol('JLTN', '2025-12-30', day)), note: 'termasuk yang paling tenang di bursa simulasi' },
        { label: 'Kendaraan per hari', value: '412 ribu', note: 'Oktober 2026, tiga ruas' },
        { label: 'Utang berbunga', value: `Rp${num(debt, 1)} T`, note: '66% berbunga mengambang' },
      ]),
      table(['Ruas', 'Panjang', 'Kendaraan/hari', 'Tarif naik', 'Konsesi'], [['Lingkar Barat', '34 km', '221 ribu', 'Mar 2027', '2051'], ['Pesisir Selatan', '58 km', '127 ribu', 'Agu 2027', '2054'], ['Bukit Kembar', '41 km', '64 ribu', 'Mar 2028', '2059']], { note: 'Nama ruas dan angkanya rekaan.' }),
      figure('Harga penutupan JLTN 2026, rupiah', lines([{ name: '', color: TEAL, points: points('JLTN', '2026-01-02', day) }], { height: 128, marks: [{ d: '2026-10-19', label: `19 Okt, ${num(c('JLTN', '2026-10-19'))}`, below: true }] })),
      p(`Ketenangan itu sempat terusik. Antara Maret dan Oktober sahamnya turun dari ${rp(c('JLTN', '2026-03-20'))} ke ${rp(c('JLTN', '2026-10-19'))}, padahal lalu lintasnya justru bertambah. Yang berubah adalah bunga.`),
      h('Satu poin, enam puluh dua miliar'),
      p(
        'Dua pertiga utang JLTN mengikuti suku bunga pasar. Setiap kenaikan satu poin persentase menambah beban bunga sekitar Rp62 miliar setahun. Bandingkan dengan laba bersih sembilan bulan pertama, Rp910 miliar. Tidak mematikan, cukup untuk terasa.',
        'Karena itu kami membaca JLTN lebih seperti obligasi yang kebetulan punya gerbang tol. Kalau bunga turun, sahamnya cenderung membaik tanpa satu mobil pun bertambah.',
      ),
      view(1, '<b>Netral.</b> Kami tidak punya keluhan tentang jalannya. Kami menunggu perusahaan mengunci bunga untuk separuh utangnya, seperti yang dijanjikan pada paparan Agustus.'),
      p('Bagi pemula, saham seperti ini guru yang baik. Anda belajar bahwa harga bisa turun walau usahanya baik-baik saja, dan sebabnya kadang tertulis di halaman catatan utang, tempat yang jarang dikunjungi orang.'),
      sources(prices(day), 'Lalu lintas, utang, dan jadwal tarif: angka rekaan dari berkas emiten simulasi.'),
      english(`Toll-road operator JLTN is one of the calmest stocks in the simulation, moving about ${en(size(vol('JLTN', '2025-12-30', day)))} a day. Traffic keeps growing; the risk is debt. Two thirds of its Rp9.4 trillion follows market rates, so one extra percentage point costs about Rp62 billion a year. We are neutral until half of the debt is fixed.`),
    ],
  };
};

// ───────────── the documents of the database template ─────────────
const bnsa = (corrected) => ({ c, points }) => {
  const day = corrected ? '2026-02-26' : '2026-02-24';
  const [profit, growth] = corrected ? [14.1, 11.0] : [14.2, 11.8];
  return {
    lead: `Laba bersih sembilan bulan Rp${num(profit, 1)} triliun, naik ${num(growth, 1)}%. Kredit bermasalahnya turun, dan itu yang lebih kami perhatikan.`,
    body: [
      ...(corrected ? [box('Koreksi, 27 Februari 2026', p('Versi pertama catatan ini menulis laba bersih Rp14,2 triliun dan kenaikan 11,8%. Angka itu diambil dari paparan awal, sebelum penyesuaian pajak. Yang benar Rp14,1 triliun dan 11,0%. Kesimpulan kami tidak berubah. Kami minta maaf.'), 'butter')] : []),
      p('PT Bank Nusa Sentosa menutup sembilan bulan pertama 2025 dengan rapi. Tidak ada kejutan besar, dan untuk bank sebesar ini itu pujian.'),
      tiles([
        { label: 'Laba bersih 9 bulan', value: `Rp${num(profit, 1)} T`, note: `+${num(growth, 1)}% dari 2024`, tone: 'up' },
        { label: 'Kredit bermasalah (NPL)', value: '2,1%', note: 'tahun lalu 2,4%', tone: 'up' },
        { label: 'Margin bunga (NIM)', value: '4,6%' },
        { label: 'Kecukupan modal (CAR)', value: '21,4%' },
      ]),
      figure('Laba bersih sembilan bulan, triliun rupiah', columns([{ label: '2023', value: 11.2, muted: true }, { label: '2024', value: 12.7, muted: true }, { label: '2025', value: profit }], { height: 106, format: (v) => num(v, 1), thick: 24 })),
      h('Kredit yang sehat, itu kabar terbaiknya'),
      p('Laba bank bisa naik karena banyak hal, termasuk karena cadangan kerugiannya dikurangi. Penurunan NPL dari 2,4% ke 2,1% lebih sulit dipoles. Artinya lebih banyak debitur membayar tepat waktu, terutama di kredit usaha menengah yang dua tahun lalu membuat kami pusing.'),
      figure('Harga penutupan BNSA, rupiah', lines([{ name: '', color: TEAL, points: points('BNSA', '2025-10-01', day) }], { height: 112 }), `Penutupan ${longDate(day)}: ${rp(c('BNSA', day))}.`),
      p(`Sahamnya sendiri belum merayakan apa-apa. Pada akhir September BNSA masih di ${rp(c('BNSA', '2025-09-30'))}; penutupan terakhir ${rp(c('BNSA', day))}. Pasar tampaknya lebih sibuk memikirkan suku bunga 2026 ketimbang laporan yang sudah lewat.`),
      view(2, '<b>Positif.</b> Modal tebal dan kredit yang membaik memberi bantalan kalau margin bunga menyempit tahun ini.'),
      box('Yang bisa salah', p('Kalau suku bunga acuan turun cepat, bunga kredit ikut turun lebih dulu sebelum bunga deposito menyusul. Margin 4,6% itu akan terasa lebih kecil dalam dua kuartal.'), 'peach'),
      sources(prices(day), 'Laporan keuangan BNSA kuartal III 2025 (simulasi), halaman 2 dan 3.'),
      english(`${corrected ? 'Corrected version. ' : ''}BNSA earned Rp${profit.toFixed(1)} trillion in the first nine months of 2025, up ${growth.toFixed(1)}%. More important to us, bad loans fell to 2.1% from 2.4%. With a capital ratio of 21.4%, the bank has room to absorb a narrower interest margin in 2026.`),
    ],
  };
};

const idea = ({ c, points }) => {
  const day = '2026-02-27';
  const [low, high, target, stop] = [8600, 8750, 9400, 8300];
  const lots = Math.floor(1_000_000 / ((high - stop) * 100));
  return {
    lead: 'Skenario latihan sampai 31 Maret 2026. Menentukan jalan keluar sebelum masuk adalah inti latihannya.',
    body: [
      p(`Saham Pangan Nusantara ditutup di ${rp(c('PNGN', day))} Jumat lalu. Sebulan ini ia bolak-balik antara ${rp(c('PNGN', '2026-02-05'))} dan ${rp(c('PNGN', '2026-02-25'))}. Kisaran seperti itu tempat yang baik untuk belajar menyusun rencana, karena batasnya jelas dan kesalahannya murah.`),
      figure('Harga penutupan PNGN, rupiah', lines([{ name: '', color: TEAL, points: points('PNGN', '2025-12-01', day) }], { height: 134 })),
      table(['Rencana', 'Harga', 'Jarak dari 8.750'], [['Batas untung', rp(target), signed(change(high, target))], ['Area masuk', `${rp(low)}–${num(high)}`, ''], ['Batas rugi', rp(stop), signed(change(high, stop))]], { note: 'Berlaku 2–31 Maret 2026, hanya di simulator. Ini bahan latihan, bukan rekomendasi.' }),
      h('Mengapa kisaran ini'),
      p('Kontrak gandum PNGN untuk semester I sudah dikunci di harga lama, sementara harga jual mi instannya naik 3% sejak pertengahan Januari. Selisih itu baru akan tampak di laporan kuartal I. Kami ingin melihat apakah pasar mulai menghitungnya sebelum laporan terbit.'),
      h('Berapa lot?'),
      p(
        `Mulailah dari kerugian yang sanggup Anda terima. Misalkan modal simulasi Rp100 juta dan Anda rela kehilangan 1%, yaitu Rp1 juta. Membeli di ${rp(high)} dan keluar di ${rp(stop)} berarti rugi ${rp((high - stop) * 100)} per lot, belum termasuk biaya. Rp1 juta dibagi angka itu memberi ${lots} lot, senilai ${rp(lots * 100 * high)}.`,
        'Perhatikan urutannya. Jumlah lot keluar dari batas rugi. Banyak orang melakukannya terbalik: memilih jumlah lot dulu, lalu baru mencari alasan kenapa batas ruginya boleh digeser.',
      ),
      box('Kapan rencana ini gugur', list(`Harga ditutup di bawah ${rp(stop)}. Tidak ada tawar-menawar.`, 'Nilai tukar melemah tajam sebelum Maret habis, karena sebagian bahan bakunya dibeli dengan dolar.', '31 Maret lewat tanpa kejadian. Rencana yang kedaluwarsa tidak perlu diperpanjang demi gengsi.'), 'peach'),
      sources(prices(day), 'Kontrak gandum dan harga jual: angka rekaan dari berkas emiten simulasi.'),
      english(`A practice plan for PNGN, valid 2–31 March 2026 in the simulator only: enter at Rp8,600–8,750, take profit at Rp9,400, stop at Rp8,300. Start from the loss you accept: risking Rp1 million at Rp45,000 per lot gives ${lots} lots. It is an exercise, not a recommendation.`),
    ],
  };
};

const daily = ({ c, logo }) => {
  const [before, day] = ['2026-02-27', '2026-03-02'];
  const moved = ['BMDK', 'BNSA', 'BSYN', 'GRYA', 'PNGN', 'SEHT', 'SURY', 'TLNK', 'TMBG', 'BDGC'].map((symbol) => ({ label: symbol, logo: logo(symbol), value: change(c(symbol, before), c(symbol, day)) })).sort((a, b) => b.value - a.value);
  return {
    lead: 'Indeks turun tipis di awal Maret. Bank besar naik, tambang batu bara membawa pasar ke arah sebaliknya.',
    body: [
      p(`Hari pertama Maret dibuka sepi dan berakhir merah tipis. TMBG kehilangan ${size(change(c('TMBG', before), c('TMBG', day)), 0)} setelah pembeli terbesarnya menunda dua pengapalan, dan bobotnya cukup untuk menarik indeks komposit turun. Di sisi lain, tiga bank besar naik bersama-sama.`),
      figure('Perubahan harga sehari, saham pilihan', gains(moved, { rowHeight: 15 })),
      p(
        `BNSA naik ke ${rp(c('BNSA', day))}, satu hari bursa setelah kami menerbitkan ulang catatan kuartal III-nya. Kebetulan, kami rasa. BMDK dan BSYN naik di hari yang sama, jadi ini lebih mungkin urusan sektor.`,
        'Perdagangan DGTL dihentikan sementara hari ini sampai ada pemberitahuan lagi. Pemegang sahamnya belum bisa menjual, dan order baru akan ditolak.',
      ),
      h('Dua skenario latihan untuk dua pekan'),
      table(['', 'BNSA', 'TLNK'], [['Arah', 'naik', 'turun'], ['Area masuk', '5.250–5.325', '3.150–3.200'], ['Batas untung', '5.600', '2.950'], ['Batas rugi', '5.100', '3.300']], { note: 'Berlaku sampai 16 Maret 2026, hanya di simulator. Bahan latihan, bukan rekomendasi.' }),
      p('Alasan BNSA sederhana: kreditnya membaik. Untuk TLNK, perang harga paket data belum selesai, dan yang membayar perang selalu pemegang saham.'),
      box('Besok', p('Tidak ada laporan emiten yang dijadwalkan. Kami akan melihat apakah pembeli bank kembali, atau hari ini hanya orang merapikan posisi awal bulan.'), 'sky'),
      sources(prices(day)),
      english(`The composite index slipped on the first trading day of March. Coal miner TMBG fell ${size(change(c('TMBG', before), c('TMBG', day)), 0)}, while the three large banks rose together; BNSA closed at ${en(rp(c('BNSA', day)))}. Trading in DGTL is suspended until further notice.`),
    ],
  };
};

const solar = ({ c, points }) => {
  const day = '2026-03-02';
  return {
    lead: 'Draf untuk ditinjau. Belum untuk pelanggan.',
    body: [
      p('Pertanyaan yang ingin dijawab catatan ini: mengapa saham panel surya turun justru ketika pesanan panelnya naik? Contohnya SURY, satu-satunya emiten energi terbarukan murni di bursa simulasi.'),
      figure('Harga penutupan SURY, rupiah', lines([{ name: '', color: TEAL, points: points('SURY', '2025-09-01', day) }], { height: 112 }), `Penutupan 2 Maret 2026: ${rp(c('SURY', day))}.`),
      p(`Dugaan sementara: harga jual per watt turun lebih cepat dari biayanya. Sejak akhir September sahamnya turun ${size(change(c('SURY', '2025-09-30'), c('SURY', day)), 0)}, sedangkan kapasitas terpasang bertambah dari 310 ke 420 megawatt.`),
      figure('Harga jual panel SURY, rupiah per watt', columns([['Kuartal I 2025', 3150], ['Kuartal II', 2980], ['Kuartal III', 2710], ['Kuartal IV', 2440]].map(([label, value]) => ({ label, value })), { height: 104 })),
      box('Catatan untuk peninjau', list('Angka kuartal IV masih dari paparan, belum dari laporan keuangan.', 'Perlu pembanding. Apakah LMNS, yang mulai membangun ladang surya, layak masuk?', 'Judul terlalu umum. Usul: “Pesanan naik, harga turun”.'), 'butter'),
      sources(prices(day), 'Kapasitas dan harga jual: angka rekaan dari berkas emiten simulasi.'),
      english('Draft for review. Why does solar-panel maker SURY fall while its orders grow? Our first guess: selling prices per watt drop faster than costs.'),
    ],
  };
};

const version = (versionNo, publishedAt, authors, note, extra = {}) => ({ versionNo, publishedAt, authors, note, reportingPeriod: null, ...extra });

/** `template: true`: the document is a row of the database template already; only its file is replaced. The first author is the lead. */
export const NOTES = [
  { key: 'lgmr', title: 'LGMR sudah naik dua kali lipat, saatnya menghitung risikonya', documentType: 'COMPANY', symbols: ['LGMR'], versions: [version(1, '2026-12-24T10:05:00Z', [GALUH], lgmr)] },
  { key: 'properti-semen', title: 'Saham properti sudah ramai, truk semennya belum', documentType: 'SECTOR', symbols: ['GRYA', 'SMNC'], versions: [version(1, '2026-12-22T10:20:00Z', [YUDHA, GALUH], property)] },
  { key: 'bsyn-bdgc', title: 'Dua bank dan harga seorang nasabah', documentType: 'SECTOR', symbols: ['BSYN', 'BDGC'], versions: [version(1, '2026-12-21T09:50:00Z', [NILAM], banks, { reportingPeriod: 'Kuartal III 2026' })] },
  { key: 'pekan-51', title: 'Pekan 14–18 Desember: kargo ramai lagi, MPLS kehilangan pembeli', documentType: 'MARKET_BRIEF', symbols: ['KRGO', 'MPLS', 'LGMR', 'TMBG'], versions: [version(1, '2026-12-18T10:40:00Z', [DESK], week)] },
  { key: 'seht', title: 'SEHT: ranjang baru terisi, tarifnya belum ikut', documentType: 'COMPANY', symbols: ['SEHT'], versions: [version(1, '2026-12-16T09:45:00Z', [NILAM, DESK], hospital, { reportingPeriod: 'Kuartal III 2026' })] },
  { key: 'mpls', title: 'Sepuluh bulan setelah melantai, MPLS masih mencari bentuk', documentType: 'COMPANY', symbols: ['MPLS'], versions: [version(1, '2026-12-10T09:50:00Z', [YUDHA], listed)] },
  { key: 'tmbg-lmns', title: 'Batu bara, listrik, dan dua sisi meja', documentType: 'SECTOR', symbols: ['TMBG', 'LMNS'], versions: [version(1, '2026-12-09T10:10:00Z', [GALUH, YUDHA], energy)] },
  {
    key: 'order-limit', title: 'Membaca order limit: kapan order Anda terisi', documentType: 'EDUCATION', symbols: [],
    versions: [version(2, '2026-12-08T03:00:00Z', [DESK], orderLimitV2), version(1, '2026-12-01T03:00:00Z', [DESK], orderLimitV1)],
  },
  { key: 'jltn', title: 'JLTN itu membosankan, dan memang begitu seharusnya', documentType: 'COMPANY', symbols: ['JLTN'], versions: [version(1, '2026-12-02T01:20:00Z', [YUDHA], toll)] },

  {
    key: 'bnsa-q3-2025', template: true, title: 'BNSA — Laporan Kuartal III 2025 (SIM)', documentType: 'COMPANY', symbols: ['BNSA'],
    versions: [2, 1].map((no) => version(no, no === 2 ? '2026-02-27T03:00:00Z' : '2026-02-25T03:00:00Z', [{ ...ANALYST, conflictDisclosure: 'Tidak ada kepemilikan saham BNSA (simulasi).' }], bnsa(no === 2), { reportingPeriod: '9M 2025' })),
  },
  { key: 'ide-pngn', template: true, title: 'Ide trading PNGN (SIM)', documentType: 'TRADING_IDEA', symbols: ['PNGN'], versions: [version(1, '2026-03-02T01:00:00Z', [{ ...ANALYST, conflictDisclosure: 'Tidak ada kepemilikan saham PNGN (simulasi).' }, PARTNER], idea)] },
  { key: 'harian-2-maret', template: true, title: 'Ringkasan pasar harian 2 Maret 2026 (SIM)', documentType: 'MARKET_BRIEF', symbols: ['BNSA'], versions: [version(1, '2026-03-02T10:00:00Z', [EDITORS], daily)] },
  { key: 'settlement', template: true, title: 'Apa itu settlement T+2? (SIM)', documentType: 'EDUCATION', symbols: [], versions: [version(1, '2026-01-10T03:00:00Z', [EDITORS], () => settlement(HOLIDAY_NEW_YEAR))] },
  { key: 'surya-draf', template: true, title: 'Sektor energi terbarukan (SIM)', documentType: 'SECTOR', symbols: ['SURY'], versions: [version(1, null, [{ ...ANALYST, conflictDisclosure: 'Belum diisi (draf).' }], solar)] },
];
