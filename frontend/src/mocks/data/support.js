import { deepFreeze } from './freeze.js';
import { USER_ID } from './anchor.js';

/**
 * The Support cases of the DEMO customer (GET /api/v1/support/cases and /support/cases/{caseId}, schema SupportCase; Batch 19b). The two cases are the ones the two demo notifications point to (data/notifications.js: "/support/cases/2"
 * and "/support/cases/1"), so following that link does not end in a page that is not found.
 *
 * ALL OF THIS IS SYNTHETIC. ASUMSI (the contract gives the shapes only): which cases exist, their numbers, texts and times, who answered and when, and that no case has an INTERNAL note in it. The case numbers
 * follow the example of the contract (SUP-YYYYMMDD-XXXXXX) and are invented; the demo customer does not "have" these cases in any real system. A newly registered customer, and every user other than the demo customer,
 * has none (supportState.js).
 *
 *   1  RESOLVED  about the demo run reset; opened 3 Dec, answered the same day, resolved 5 Dec (7200 minutes before the snapshot, as the notification says)
 *   2  ASSIGNED  about a demo order; opened 9 Dec, the team answered 3 hours before the snapshot (as the notification says) and the customer wrote back
 */
const message = (messageId, authorType, body, createdAt) => ({ messageId, authorType, body, createdAt });

export const DEMO_SUPPORT_CASES = deepFreeze([
  {
    caseId: 1,
    caseNumber: 'SUP-20261203-4KQ2MX',
    subject: 'Saldo simulasi tidak berubah setelah ganti run',
    category: 'FUNDING',
    priority: 'NORMAL',
    status: 'RESOLVED',
    orderId: null,
    paperTransferId: null,
    openedAt: '2026-12-03T03:20:00Z',
    firstResponseDueAt: '2026-12-04T03:20:00Z',
    firstRespondedAt: '2026-12-03T08:05:00Z',
    resolvedAt: '2026-12-05T07:06:00Z',
    messages: [
      message(1, 'CUSTOMER', 'Setelah saya memulai run baru, saldo di Portofolio masih terlihat seperti run lama. Apakah ini normal?', '2026-12-03T03:20:00Z'),
      message(2, 'STAFF', 'Terima kasih sudah menulis. Kami memeriksa run Anda dan akan memberi kabar setelah selesai.', '2026-12-03T08:05:00Z'),
      message(3, 'STAFF', 'Saldo sudah sesuai dengan run aktif. Muat ulang halaman Portofolio jika tampilan lama masih terlihat. Pertanyaan ini kami tandai selesai.', '2026-12-05T07:06:00Z'),
    ],
  },
  {
    caseId: 2,
    caseNumber: 'SUP-20261209-7HZ9RT',
    subject: 'Order BNSA belum terisi semua',
    category: 'TRADING',
    priority: 'NORMAL',
    status: 'ASSIGNED',
    orderId: 3,
    paperTransferId: null,
    openedAt: '2026-12-09T03:30:00Z',
    firstResponseDueAt: '2026-12-10T03:30:00Z',
    firstRespondedAt: '2026-12-09T08:15:00Z',
    resolvedAt: null,
    messages: [
      message(4, 'CUSTOMER', 'Order saya untuk BNSA baru terisi sebagian.\nApakah sisanya masih menunggu di antrean simulasi?', '2026-12-09T03:30:00Z'),
      message(5, 'STAFF', 'Kami sedang memeriksa antrean order Anda di simulasi.', '2026-12-09T08:15:00Z'),
      message(6, 'CUSTOMER', 'Baik, saya tunggu kabarnya.', '2026-12-09T09:00:00Z'),
      message(7, 'STAFF', 'Sisa order masih menunggu harga yang sesuai. Kami kabari lagi bila ada perubahan.', '2026-12-10T04:06:00Z'),
    ],
  },
]);

/** The user the demo cases belong to: the demo customer (the user of the business dataset), nobody else. */
export const DEMO_SUPPORT_OWNER_ID = USER_ID;
