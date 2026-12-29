/** The two learning notes. The web demo and the real app both have them; the rules they explain are those of education-content/simulator-rules.md. */
import { box, english, figure, h, lines, list, p, rp, sources, table, tiles, timeline } from './layout.js';

const RULES = 'Aturan Simulator BIONS versi 2.4: jenis order, jam sesi, harga, biaya, dan settlement.';

/** One made-up day of one made-up stock, every ten minutes of the two sessions. */
const DAY = [5500, 5500, 5475, 5500, 5475, 5450, 5475, 5450, 5450, 5475, 5450, 5425, 5450, 5475, 5450, 5450, 5425, 5450, 5450, 5425, 5425, 5450, 5425, 5425, 5400, 5425, 5450, 5425, 5425, 5400, 5425, 5450, 5425];
const clock = (i) => `2026-01-01 ${String(i).padStart(2, '0')}`;

const orderDay = (note) => figure(
  'Satu hari, satu order beli di Rp5.400',
  lines([{ name: 'penutupan', color: '#00897b', points: DAY.map((v, i) => ({ d: clock(i), v })) }], {
    height: 142,
    endGap: 52,
    axis: [[0, '09.00'], [9, '10.30'], [18, '13.30'], [25, '14.40'], [32, '15.50']].map(([i, label]) => [clock(i), label]),
    reference: { value: 5400, label: 'limit Anda, Rp5.400' },
    marks: note ? [{ d: clock(24), label: 'terisi 6 lot', below: true, anchor: 'end' }, { d: clock(29), label: 'terisi 4 lot lagi', below: true, anchor: 'start' }] : [{ d: clock(24), label: 'terisi', below: true }],
  }),
  'Contoh dengan saham dan harga rekaan, bukan salah satu saham di aplikasi. Jeda siang pukul 12.00 sampai 13.30 tidak digambar.',
);

const lots = 10;
const limit = 5400;
const value = lots * 100 * limit;
const fee = value * 0.0015;

export const orderLimitV2 = () => ({
  lead: 'Order diterima dan order terisi adalah dua hal yang berbeda. Di antara keduanya ada harga, waktu, dan sedikit kesabaran.',
  body: [
    p(
      'Pukul 09.12 Anda memasang order beli di Rp5.400. Harga saat itu Rp5.500. Pukul 14.00 order itu masih menunggu, dan Anda mulai curiga ada yang rusak.',
      'Tidak ada yang rusak. Order limit adalah pesan yang sangat harfiah: <b>beli untuk saya, paling mahal segini</b>. Selama penjual masih meminta di atas angka itu, order diam. Begitu harga jual pasar turun menyentuh Rp5.400, order bergerak.',
    ),
    orderDay(true),
    h('Terisi sebagian itu wajar'),
    p(
      'Pada contoh di atas, enam lot terisi lebih dulu dan empat lot menyusul hampir satu jam kemudian. Jumlah yang ditawarkan pasar simulasi pada satu saat memang terbatas. Kalau order Anda lebih besar dari jumlah itu, sisanya menunggu giliran di harga yang sama.',
      'Bagian yang sudah terisi adalah transaksi sungguhan di dalam simulator. Membatalkan order hanya menghentikan sisanya.',
    ),
    figure(
      'Perjalanan statusnya di halaman Order',
      timeline([
        ['09.12', 'Order dikirim. Dana sebesar nilai order dan perkiraan biayanya ditahan.'],
        ['09.12', 'Menunggu di pasar. Harga jual masih Rp5.500.'],
        ['14.30', 'Terisi sebagian: 6 dari 10 lot di Rp5.400.'],
        ['15.20', 'Terisi penuh. Saham sudah tampak di portofolio.'],
      ]),
    ),
    h('Uang Anda ke mana selama menunggu?'),
    p('Ditahan, bukan hilang. Untuk 10 lot di Rp5.400 hitungannya begini:'),
    tiles([
      { label: '10 lot × 100 lembar × Rp5.400', value: rp(value) },
      { label: 'Perkiraan biaya beli 0,15%', value: rp(fee) },
      { label: 'Ditahan sampai order selesai', value: rp(value + fee), note: 'lepas lagi kalau order batal atau berakhir' },
    ]),
    p('Inilah sebabnya kas tersedia tampak berkurang padahal belum ada saham yang dibeli. Banyak pemula mengira sudah dikenai biaya di titik ini. Belum.'),
    h('Kalau sampai sore tidak terisi'),
    p('Order di BIONS berlaku satu hari bursa. Sesi kedua berakhir pukul 15.50, dan order yang tersisa berakhir bersama hari itu. Dananya dilepas dan tidak ada biaya. Besok pagi Anda bebas memasangnya lagi, di harga yang sama atau yang lebih masuk akal.'),
    h('Memilih angka limit'),
    table(
      ['Limit beli', 'Yang terjadi saat harga jual Rp5.500'],
      [
        ['Rp5.550', 'Langsung terisi, tetapi di Rp5.500. Anda membayar harga jual pasar, bukan limit Anda.'],
        ['Rp5.500', 'Langsung terisi selama ada yang menjual di harga itu.'],
        ['Rp5.400', 'Menunggu harga turun empat fraksi. Bisa terjadi hari ini, bisa juga tidak.'],
        ['Rp5.410', 'Ditolak. Di atas Rp5.000 harga bergerak per Rp25.'],
        ['Rp4.300', 'Ditolak, di luar batas harga harian.'],
      ],
    ).replace('<table>', '<table class="words">'),
    p('Kami pribadi lebih suka limit yang punya alasan ketimbang limit yang sekadar murah. “Di harga ini saya nyaman memegangnya dua tahun” adalah alasan. “Siapa tahu dapat” sebetulnya undian.'),
    box('Sebelum menekan Kirim', list('Apakah limit saya sejalan dengan rencana, atau hanya selisih kecil dari harga terakhir?', 'Kalau hanya separuhnya yang terisi, apakah saya tetap senang memilikinya?'), 'butter'),
    p('<b>Yang berubah dari versi 1:</b> bagian order terisi sebagian dan contoh dana yang ditahan. Keduanya datang dari pertanyaan pembaca di Komunitas.'),
    sources(RULES),
    english('A limit order fills only when the market’s asking price comes down to your limit (or lower), so an accepted order can wait all day. It may also fill in parts: here 6 of 10 lots first, the other 4 later. While it waits, the order value plus the 0.15% fee is held, and released if the order is cancelled or the day ends.'),
  ],
});

export const orderLimitV1 = () => ({
  lead: 'Order diterima dan order terisi adalah dua hal yang berbeda.',
  body: [
    p(
      'Order limit beli adalah pesan sederhana: beli untuk saya, paling mahal segini. Order baru terisi saat harga jual di pasar menyentuh limit Anda atau lebih rendah.',
      'Karena itu order yang diterima belum tentu terisi. Pada contoh ini limitnya Rp5.400, sementara harga dibuka di Rp5.500. Order menunggu lebih dari lima jam.',
    ),
    orderDay(false),
    h('Tiga aturan yang paling sering terlewat'),
    list(
      'Harga harus berada di fraksinya. Di atas Rp5.000, langkahnya Rp25, jadi Rp5.410 ditolak.',
      'Limit beli di atas harga pasar tidak membuat Anda membayar lebih. Order terisi di harga jual saat itu.',
      'Order berlaku satu hari bursa. Yang belum terisi berakhir setelah sesi kedua, tanpa biaya.',
    ),
    p('Kalau order Anda jarang terisi, lihat dulu jarak antara limit dan harga terakhir. Biasanya jawabannya ada di sana.'),
    sources(RULES),
    english('A limit buy order fills only when the market’s asking price touches your limit or goes below it. An accepted order is therefore not yet a trade, and it ends with the trading day if nothing happens.'),
  ],
});

/** @param {{ trade: string, steps: [string, string][], story: string }} holiday a real case around a holiday of the simulation calendar */
export const settlement = (holiday) => ({
  lead: 'Harga disepakati hari ini. Uang dan saham berpindah tangan secara resmi dua hari bursa kemudian.',
  body: [
    p(
      'Bayangkan membeli motor bekas. Anda dan penjual sepakat hari Senin, lalu urusan surat dan pelunasan beres hari Rabu. Bursa bekerja dengan cara yang mirip, hanya jauh lebih rapi. Jeda dua hari itu punya nama: settlement T+2.',
      'T adalah hari transaksi. Angka dua dihitung dalam <b>hari bursa</b>, jadi Sabtu, Minggu, dan hari libur tidak ikut.',
    ),
    figure('Transaksi hari Senin, selesai hari Rabu', timeline([
      ['Senin (T)', 'Order terisi. Harga dan jumlah sudah terkunci.'],
      ['Selasa (T+1)', 'Menunggu. Belum ada yang berpindah.'],
      ['Rabu (T+2)', 'Pukul 08.00 WIB, sebelum pasar buka, uang dan saham resmi berpindah.'],
    ])),
    h('Yang boleh dan yang harus menunggu'),
    table(
      ['', 'Hari T', 'Setelah T+2'],
      [
        ['Menjual saham yang baru dibeli', 'boleh', 'boleh'],
        ['Memakai uang hasil jual', 'belum', 'boleh'],
        ['Menarik uang hasil jual', 'belum', 'boleh'],
      ],
      { note: 'Berlaku di simulator BIONS. Perusahaan efek bisa punya aturan sendiri.' },
    ),
    p('Baris kedua adalah sumber kebingungan nomor satu. Anda menjual saham Rp10 juta, portofolio langsung berkurang, tetapi kas tersedia tidak bertambah. Uangnya ada. Ia tercatat sebagai hasil jual yang menunggu settlement.'),
    h('Kalau ada tanggal merah di tengahnya'),
    p(holiday.story),
    figure(holiday.trade, timeline(holiday.steps)),
    h('Mengapa tidak seketika saja?'),
    p(
      'Karena sebelum uang berpindah, ribuan transaksi harus dicocokkan dulu: siapa membeli apa, dari siapa, di harga berapa. Dua hari memberi waktu untuk itu dan untuk memperbaiki yang keliru.',
      'Bagi Anda, dampak praktisnya satu. Kalau butuh uang tunai hari Jumat, jual paling lambat hari Rabu.',
    ),
    sources(RULES, 'Kalender perdagangan simulasi BIONS.'),
    english('Settlement in BIONS happens at 08:00 WIB on the second trading day after a trade; weekends and holidays do not count. You may sell shares on the day you bought them, but money from a sale can be spent or withdrawn only after settlement. If you need cash on Friday, sell by Wednesday.'),
  ],
});

export const HOLIDAY_NEW_YEAR = {
  story: 'Selasa, 30 Desember 2025 adalah hari bursa terakhir tahun itu. Bursa simulasi libur pada 31 Desember dan 1 Januari. Pembelian pada hari Selasa itu baru selesai hari Senin berikutnya, enam hari kalender kemudian, meski yang dihitung tetap dua hari bursa.',
  trade: 'Beli pada 30 Desember 2025',
  steps: [['Selasa, 30 Des', 'T, order terisi'], ['Jumat, 2 Jan', 'T+1, hari bursa pertama tahun baru'], ['Senin, 5 Jan', 'T+2, settlement pukul 08.00 WIB']],
};
export const HOLIDAY_CHRISTMAS = {
  story: 'Tahun ini contohnya dekat. Bursa simulasi libur pada Jumat, 25 Desember 2026. Saham yang dibeli sehari sebelumnya baru selesai hari Selasa berikutnya, lima hari kalender kemudian, meski yang dihitung tetap dua hari bursa.',
  trade: 'Beli pada 24 Desember 2026',
  steps: [['Kamis, 24 Des', 'T, order terisi'], ['Senin, 28 Des', 'T+1, bursa buka lagi setelah libur'], ['Selasa, 29 Des', 'T+2, settlement pukul 08.00 WIB']],
};
