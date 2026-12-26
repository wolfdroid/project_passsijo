import { MOCK_NOW } from './anchor.js';
import { deepFreeze } from './freeze.js';

/**
 * The customer's notifications (GET /api/v1/notifications, schema Notification), newest first. A notification belongs to the USER (the contract has no account or run on it).
 *
 * ASUMSI (the contract gives the shape only): which notifications exist, their ids, titles, texts and times, which ones are unread, and which deep link each carries. The links are the ones the server may send (OpenAPI
 * POST /me/deep-links/check: /orders/{id}, /documents/{id}, ...); two of them (/accounts/{id}, /security) are valid for the server but have no page in the app, and one notification has no link, to show the three cases.
 * All names and numbers are fictional (BNSA and the mock orders). Nothing here says anything about real securities.
 */
const BASE = Date.parse(MOCK_NOW);
const ago = (minutes) => new Date(BASE - minutes * 60_000).toISOString().replace('.000Z', 'Z');

const n = (id, minutesAgo, type, category, title, body, deepLink, unread) => ({
  notificationId: id,
  type,
  category,
  title,
  body,
  deepLink,
  readAt: unread ? null : ago(Math.max(1, minutesAgo - 5)),
  createdAt: ago(minutesAgo),
});

export const notifications = deepFreeze([
  n(23, 6, 'ORDER_FILLED', 'ORDER', 'Order BNSA terisi sebagian', 'Order 7 terisi 200 lembar. Sisanya masih menunggu di antrean simulasi.', '/orders/7', true),
  n(22, 38, 'DOCUMENT_READY', 'ACCOUNT', 'Konfirmasi transaksi siap diunduh', 'Dokumen konfirmasi untuk order 3 sudah siap di halaman Dokumen.', '/documents/4', true),
  n(21, 95, 'COMMUNITY_REPLY', 'COMMUNITY', 'Ada balasan untuk postingan Anda', 'Seseorang membalas postingan Anda tentang saham simulasi.', '/posts/3', true),
  n(20, 180, 'SUPPORT_REPLY', 'SUPPORT', 'Tim bantuan membalas kasus Anda', 'Kasus bantuan Anda mendapat balasan baru.', '/support/cases/2', true),
  n(19, 310, 'ORDER_EXPIRED', 'ORDER', 'Order BMDK kedaluwarsa', 'Order 4 tidak terisi sampai akhir sesi dan kedaluwarsa.', '/orders/4', true),
  n(18, 480, 'SETTLEMENT_COMPLETED', 'CASH', 'Penyelesaian transaksi selesai', 'Saham dari order 3 sudah selesai diselesaikan (T+2) di run simulasi aktif.', '/portfolio', true),
  n(17, 700, 'ACCOUNT_APPROVED', 'ACCOUNT', 'Akun simulasi Anda siap', 'Akun simulasi utama sudah aktif. Anda dapat mulai berlatih.', '/home', true),
  n(16, 960, 'SECURITY_NEW_DEVICE', 'SECURITY', 'Masuk dari perangkat baru', 'Ada masuk dari perangkat yang belum dikenal. Jika bukan Anda, cabut perangkat itu.', '/settings/devices', true),
  n(15, 1300, 'RESEARCH_PUBLISHED', 'RESEARCH', 'Riset baru diterbitkan', 'Tim riset menerbitkan catatan baru tentang pasar simulasi.', '/research/101', true),
  n(14, 1700, 'ACCOUNT_NOTICE', 'ACCOUNT', 'Ringkasan akun', 'Ringkasan akun simulasi Anda tersedia.', '/accounts/1', true),
  n(13, 2200, 'ORDER_FILLED', 'ORDER', 'Order BNSA terisi', 'Order 3 terisi penuh 1000 lembar.', '/orders/3', false),
  n(12, 2600, 'DOCUMENT_READY', 'ACCOUNT', 'Laporan bulanan siap', 'Laporan bulanan November 2026 sudah siap diunduh.', '/documents/3', false),
  n(11, 3100, 'SECURITY_NOTICE', 'SECURITY', 'Tips keamanan akun', 'Jangan bagikan kode masuk Anda kepada siapa pun.', '/security', false),
  n(10, 3700, 'COMMUNITY_REPLY', 'COMMUNITY', 'Balasan baru di komunitas', 'Seseorang menyukai dan membalas komentar Anda.', '/posts/1', false),
  n(9, 4300, 'MARKETING_TIP', 'MARKETING', 'Belajar membaca grafik harian', 'Pelajari dasar membaca grafik harga di pasar simulasi.', null, false),
  n(8, 5100, 'ORDER_EXPIRED', 'ORDER', 'Order TLNK ditolak', 'Order 5 ditolak oleh simulasi.', '/orders/5', false),
  n(7, 6000, 'SETTLEMENT_COMPLETED', 'CASH', 'Penyelesaian selesai', 'Penyelesaian transaksi run sebelumnya selesai.', '/orders', false),
  n(6, 7200, 'SUPPORT_REPLY', 'SUPPORT', 'Kasus bantuan ditutup', 'Kasus bantuan Anda ditandai selesai.', '/support/cases/1', false),
  n(5, 8600, 'RESEARCH_PUBLISHED', 'RESEARCH', 'Riset diperbarui', 'Catatan riset yang Anda baca diperbarui.', '/research/102', false),
  n(4, 10000, 'ACCOUNT_NOTICE', 'ACCOUNT', 'Selamat datang di BIONS', 'BIONS adalah tempat latihan investasi dengan uang virtual.', '/home', false),
  n(3, 11500, 'ORDER_FILLED', 'ORDER', 'Order PNGN terisi', 'Order 2 terisi penuh di run sebelumnya.', '/orders/2', false),
  n(2, 13000, 'ORDER_FILLED', 'ORDER', 'Order PNGN terisi', 'Order 1 terisi penuh di run sebelumnya.', '/orders/1', false),
  n(1, 14400, 'ACCOUNT_NOTICE', 'ACCOUNT', 'Pembaruan aturan simulasi', 'Aturan simulasi diperbarui. Baca ringkasannya.', '/notifications', false),
]);
