import { deepFreeze } from './freeze.js';

/**
 * The community dataset: public profiles (schema PublicProfile), topics, published top-level posts, newest first, and their replies, oldest first (schema CommunityPost). Fictional people and invented posts; the
 * two newest posts have the words of the FigCraft "Beranda" frame. Plain text only (textFormat PLAIN). What the customer writes, and who follows, blocks and reacts, is kept in src/mocks/communityState.js.
 *
 * ASUMSI: handles, badges, times and follows are invented; every post is PUBLISHED. Raka (userId 1) is the customer of the dataset.
 */

// The people behind the follower numbers: they write nothing. 25 first names and 26 letters share no factor, so the pairs repeat only after 650 people; a second round gets a number.
const FIRST_NAMES = ['Ayu', 'Bagus', 'Citra', 'Dewi', 'Eko', 'Fajar', 'Gita', 'Hana', 'Indra', 'Joko', 'Kartika', 'Lestari', 'Made', 'Nina', 'Oki', 'Putri', 'Rizky', 'Sari', 'Tono', 'Utami', 'Vina', 'Wahyu', 'Yanti', 'Zaki', 'Bayu'];
const crowd = Array.from({ length: 1284 }, (_, index) => {
  const name = FIRST_NAMES[index % 25];
  const letter = String.fromCharCode(65 + ((index * 7) % 26));
  return { userId: 10_001 + index, handle: `${name}_${letter}${index < 650 ? '' : 2}`.toLowerCase(), displayName: `${name} ${letter}.`, bio: null, badge: 'NONE', createdAt: '2026-09-01T02:00:00Z' };
});

export const profiles = deepFreeze([
  { userId: 1, handle: 'raka_demo', displayName: 'Raka D.', bio: 'Belajar investasi sedikit demi sedikit. Suka mencatat alasan di balik setiap order latihan.', badge: 'NONE', createdAt: '2026-09-14T02:00:00Z' },
  { userId: 101, handle: 'nadia_p', displayName: 'Nadia P.', bio: 'Pemula yang rajin bertanya. Fokus ke saham bank dan cara memasang limit.', badge: 'NONE', createdAt: '2026-08-03T04:30:00Z' },
  { userId: 102, handle: 'arif_s', displayName: 'Arif S.', bio: null, badge: 'NONE', createdAt: '2026-10-21T08:15:00Z' },
  { userId: 103, handle: 'dimas_analis', displayName: 'Dimas W.', bio: 'Analis yang disetujui BIONS. Menulis cara membaca laporan keuangan, bukan rekomendasi pribadi.', badge: 'APPROVED_ANALYST', createdAt: '2026-06-01T03:00:00Z' },
  ...crowd,
]);

/** [userId, how many of the crowd follow them, how many of the crowd they follow] */
const CROWD_FOLLOWS = [[1, 12, 7], [101, 48, 31], [102, 9, 14], [103, 1284, 22]];

/** Who follows whom, [follower, followed] by user id, oldest first. */
export const follows = deepFreeze([
  ...CROWD_FOLLOWS.flatMap(([userId, followers, following]) => [
    ...crowd.slice(0, followers).map((person) => [person.userId, userId]),
    ...crowd.slice(-following).map((person) => [userId, person.userId]),
  ]),
  [1, 103],
  [101, 1],
]);

const handleOf = new Map(profiles.map((profile) => [profile.handle, profile]));

function post({ postId, handle, publishedAt, parentPostId = null, body, reactions = { LIKE: 0, USEFUL: 0 }, revisionNo = 1, updatedAt = publishedAt, content = {}, sponsorName = null, ...extras }) {
  const author = handleOf.get(handle);
  return {
    postId,
    parentPostId,
    status: 'PUBLISHED',
    author: { handle, displayName: author.displayName, badge: author.badge },
    isMine: false, // decided per viewer (communityState.js)
    revisionNo,
    edited: revisionNo > 1,
    publishedAt,
    updatedAt,
    textFormat: 'PLAIN',
    content: { title: null, body, thesis: null, riskStatement: null, evidenceText: null, investmentHorizon: null, conflictDisclosure: '', ...content },
    sponsorship: { sponsored: sponsorName !== null, sponsorName },
    topics: [],
    symbols: [],
    attachments: [],
    researchLinks: [],
    ...extras,
    replyCount: 0, // counted from the replies (below, and in communityState.js)
    reactions,
    myReaction: null,
  };
}

const ORDER_TOPIC = { slug: 'jenis-order', name: 'Jenis order' };
const PLAN_TOPIC = { slug: 'rencana-latihan', name: 'Rencana latihan' };
const REPORTS_TOPIC = { slug: 'laporan-keuangan', name: 'Laporan keuangan' };

export const topics = deepFreeze([
  { ...ORDER_TOPIC, description: 'Order pasar, order limit, dan kapan memakainya.' },
  { ...REPORTS_TOPIC, description: 'Membaca neraca, laba rugi, dan arus kas.' },
  { ...PLAN_TOPIC, description: null },
]);

/** [postId, parentPostId, handle, publishedAt, body, likes] */
const REPLIES = [
  [301, 201, 'dimas_analis', '2026-12-10T05:14:00Z', 'Saya biasanya lihat dulu jarak bid dan ask. Limit yang terlalu jauh di bawah bid jarang terisi di hari yang sama.', 6],
  [302, 201, 'arif_s', '2026-12-10T05:21:00Z', 'Satu atau dua langkah harga di bawah harga terakhir. Kalau tidak terisi, saya anggap memang belum waktunya.', 3],
  [303, 201, 'raka_demo', '2026-12-10T05:30:00Z', 'Punya saya juga kedaluwarsa kemarin. Sekarang saya tulis dulu batas harga yang masih masuk akal sebelum memasang.', 2],
  [304, 201, 'nadia_p', '2026-12-10T05:37:00Z', 'Terima kasih. Jadi yang dilihat bid-nya, bukan hanya harga terakhir.', 1],
  [305, 201, 'dimas_analis', '2026-12-10T05:44:00Z', 'Betul. Harga terakhir bisa sudah lama kalau sahamnya sepi.', 4],
  [306, 201, 'arif_s', '2026-12-10T05:58:00Z', 'Di sesi latihan ini order yang tidak terisi memang hangus di akhir hari, jadi besok perlu dipasang lagi.', 0],
  [307, 201, 'nadia_p', '2026-12-10T06:12:00Z', 'Oke, besok saya coba lagi dengan limit yang lebih dekat.', 0],
  [308, 201, 'raka_demo', '2026-12-10T06:20:00Z', 'Ceritakan hasilnya di sini, ya.', 1],
  [309, 202, 'nadia_p', '2026-12-09T03:20:00Z', 'Tiga order itu di harga yang sama atau berbeda?', 1],
  [310, 202, 'arif_s', '2026-12-09T03:41:00Z', 'Berbeda. Selisihnya kecil saja, supaya rata-ratanya tidak bergantung pada satu harga.', 2],
  [311, 202, 'raka_demo', '2026-12-09T04:05:00Z', 'Saya coba minggu depan. Perlu dihitung juga biayanya kalau order dipecah.', 3],
  [312, 203, 'nadia_p', '2026-12-08T04:40:00Z', 'Arus kas operasi dilihat di bagian mana laporannya?', 2],
  [313, 203, 'dimas_analis', '2026-12-08T04:52:00Z', 'Di laporan arus kas, kelompok pertama. Bandingkan dengan laba bersih pada periode yang sama.', 9],
  [314, 203, 'arif_s', '2026-12-08T05:10:00Z', 'Kalau labanya naik tetapi kasnya turun, apa selalu buruk?', 1],
  [315, 203, 'dimas_analis', '2026-12-08T05:18:00Z', 'Tidak selalu. Bisa karena persediaan ditambah atau piutang belum dibayar. Yang penting sebabnya jelas.', 7],
  [316, 203, 'raka_demo', '2026-12-08T05:45:00Z', 'Selama ini saya hanya melihat laba. Berarti perlu dua angka, bukan satu.', 4],
  [317, 203, 'nadia_p', '2026-12-08T06:02:00Z', 'Boleh minta contoh perusahaan yang piutangnya besar?', 0],
  [318, 203, 'dimas_analis', '2026-12-08T06:30:00Z', 'Biasanya kontraktor, karena pembayarannya mengikuti tahap proyek.', 5],
  [319, 203, 'arif_s', '2026-12-08T07:05:00Z', 'Catatan piutang ada di bagian catatan atas laporan keuangan. Panjang, tetapi berguna.', 2],
  [320, 203, 'raka_demo', '2026-12-08T07:40:00Z', 'Saya coba baca bagian itu untuk satu perusahaan dulu.', 1],
  [321, 203, 'nadia_p', '2026-12-08T08:15:00Z', 'Horizonnya 6 sampai 12 bulan karena menunggu laporan berikutnya?', 0],
  [322, 203, 'dimas_analis', '2026-12-08T09:12:00Z', 'Ya. Satu kuartal belum cukup, jadi saya tunggu paling tidak dua laporan lagi.', 6],
  [323, 203, 'arif_s', '2026-12-08T09:40:00Z', 'Jelas. Terima kasih sudah menulis risikonya juga.', 3],
  [324, 204, 'nadia_p', '2026-12-07T07:10:00Z', 'Ide bagus. Alasannya ditulis di mana?', 0],
  [325, 204, 'raka_demo', '2026-12-07T07:25:00Z', 'Di buku catatan biasa. Satu kalimat saja sudah cukup.', 2],
  [326, 205, 'arif_s', '2026-12-05T03:00:00Z', 'Kalau order dibatalkan, kas yang ditahan langsung kembali.', 2],
  [327, 206, 'raka_demo', '2026-12-03T07:45:00Z', 'Apakah rekamannya bisa ditonton setelahnya?', 1],
  [328, 208, 'dimas_analis', '2026-11-28T04:10:00Z', 'Tidak terisi juga pelajaran. Catat jarak limitnya.', 1],
  [329, 209, 'raka_demo', '2026-11-24T03:00:00Z', 'Saya ikut. Targetnya sederhana, tetapi sulit.', 2],
  [330, 210, 'arif_s', '2026-11-18T11:00:00Z', 'Saya catat. Di akhir bulan jumlahnya ternyata tidak kecil.', 1],
  [331, 204, 'arif_s', '2026-12-10T05:31:00Z', 'Saya tiru, ya. Order tanpa alasan memang yang paling sering saya sesali.', 0], // notification 21
];

export const replies = deepFreeze(
  REPLIES.map(([postId, parentPostId, handle, publishedAt, body, likes]) => post({ postId, parentPostId, handle, publishedAt, body, reactions: { LIKE: likes, USEFUL: 0 }, content: { conflictDisclosure: 'Tidak ada.' } })),
);

const FEED = [
  post({ postId: 201, handle: 'nadia_p', publishedAt: '2026-12-10T05:06:00Z', reactions: { LIKE: 14, USEFUL: 5 }, topics: [ORDER_TOPIC], symbols: ['BMDK'], body: 'Order beli BMDK saya kedaluwarsa karena limitnya di bawah harga. Kalian pasang limit berapa?' }),
  post({ postId: 202, handle: 'arif_s', publishedAt: '2026-12-09T03:00:00Z', reactions: { LIKE: 6, USEFUL: 11 }, topics: [PLAN_TOPIC], body: 'Catatan latihan minggu ini: coba bagi dana jadi tiga order kecil, bukan satu order besar.' }),
  post({
    postId: 203, handle: 'dimas_analis', publishedAt: '2026-12-08T04:20:00Z', updatedAt: '2026-12-08T09:10:00Z', revisionNo: 2, reactions: { LIKE: 96, USEFUL: 143 },
    topics: [REPORTS_TOPIC], symbols: ['BNSA'],
    body: 'Saya memulai dari arus kas, baru ke laba. Laba yang naik tanpa kas yang ikut naik perlu ditanya sebabnya.',
    content: {
      title: 'Tiga angka yang saya baca lebih dulu', thesis: 'Kualitas laba BNSA membaik karena arus kas operasinya ikut naik.', evidenceText: 'Laporan kuartal terakhir: arus kas operasi naik lebih cepat daripada laba bersih.',
      riskStatement: 'Satu kuartal belum menjadi pola. Penilaian ini bisa salah bila piutang naik di kuartal berikutnya.', investmentHorizon: '6 sampai 12 bulan', conflictDisclosure: 'Penulis tidak memegang saham yang disebut.',
    },
    attachments: [{ attachmentId: 31, type: 'image/png', status: 'CLEAN', sizeBytes: 3366, url: null }], // the picture is in postPictures.js
    researchLinks: [{ relationship: 'SUPPORTS', available: true, documentId: 104, versionNo: 1, title: 'Membaca laporan keuangan dua bank: BNSA dan BMDK' }, { relationship: 'DISCUSSES', available: false }],
  }),
  post({ postId: 204, handle: 'raka_demo', publishedAt: '2026-12-07T06:40:00Z', reactions: { LIKE: 4, USEFUL: 2 }, topics: [PLAN_TOPIC], body: 'Minggu ini saya menulis alasan sebelum mengirim order. Ternyata dua dari lima order tidak punya alasan yang jelas, jadi tidak saya kirim.', content: { conflictDisclosure: 'Tidak memegang saham yang disebut.' } }),
  post({ postId: 205, handle: 'nadia_p', publishedAt: '2026-12-05T02:15:00Z', reactions: { LIKE: 9, USEFUL: 3 }, researchLinks: [{ relationship: 'DISCUSSES', available: true, documentId: 101, versionNo: 2, title: 'Membaca order limit: kapan order Anda terisi' }], body: 'Baru paham bedanya kas tersedia dan kas yang ditahan order. Kalau order belum terisi, uangnya belum bisa dipakai lagi.' }),
  post({ postId: 206, handle: 'dimas_analis', publishedAt: '2026-12-03T07:00:00Z', reactions: { LIKE: 31, USEFUL: 40 }, sponsorName: 'Sekolah Pasar Demo', topics: [REPORTS_TOPIC], body: 'Sesi belajar membaca neraca, Sabtu depan. Gratis, dan materinya bisa dibaca ulang.', content: { conflictDisclosure: 'Penulis menerima honor sebagai pengajar sesi ini.' } }),
  post({ postId: 207, handle: 'nadia_p', publishedAt: '2026-12-01T09:30:00Z', reactions: { LIKE: 3, USEFUL: 0 }, symbols: ['BNSA', 'TLNK'], researchLinks: [{ relationship: 'DISCUSSES', available: true, documentId: 104, versionNo: 1, title: 'Membaca laporan keuangan dua bank: BNSA dan BMDK' }], attachments: [{ attachmentId: 32, type: 'application/pdf', status: 'CLEAN', sizeBytes: 684, url: null }], body: 'Membandingkan BNSA dan TLNK selama sebulan. Yang lebih ramai belum tentu naik lebih banyak.' }),
  post({ postId: 208, handle: 'raka_demo', publishedAt: '2026-11-28T03:00:00Z', reactions: { LIKE: 2, USEFUL: 1 }, topics: [ORDER_TOPIC], body: 'Percobaan pertama memasang order limit di bawah harga pasar. Tidak terisi, tetapi saya jadi tahu alasannya.', content: { conflictDisclosure: 'Tidak memegang saham yang disebut.' } }),
  post({ postId: 209, handle: 'nadia_p', publishedAt: '2026-11-24T01:45:00Z', reactions: { LIKE: 11, USEFUL: 7 }, topics: [PLAN_TOPIC], body: 'Target latihan saya bulan ini sederhana: tidak mengubah rencana di tengah hari.' }),
  post({ postId: 210, handle: 'nadia_p', publishedAt: '2026-11-18T10:05:00Z', reactions: { LIKE: 5, USEFUL: 4 }, body: 'Ada yang mencatat biaya beli dan jual? Nilainya kecil, tetapi terasa kalau sering keluar masuk.' }),
  post({ postId: 211, handle: 'nadia_p', publishedAt: '2026-11-11T04:00:00Z', reactions: { LIKE: 7, USEFUL: 2 }, body: 'Halo semua, saya baru mulai. Minggu pertama hanya membaca dan melihat grafik.' }),
];

export const feed = deepFreeze(FEED.map((item) => ({ ...item, replyCount: replies.filter((reply) => reply.parentPostId === item.postId).length })));
