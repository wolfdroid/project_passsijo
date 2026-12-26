import { deepFreeze } from './freeze.js';

/**
 * Extra data of the STAFF side of the mock Support (Batch 21d). ALL OF THIS IS SYNTHETIC.
 *
 * QUEUE_SEEDS: three OPEN cases of three synthetic customers (ids 801 to 803) that do NOT exist in the mock authentication (nobody can sign in as them), so the staff queue has something to show while a customer of the mock keeps exactly
 * the cases the customer batches gave them. The case and message ids (901 up, 9001 up) stay clear of the counters of supportState.js. The second case has a long, multi-line message and a long subject, on purpose, for the layout.
 *
 * DEMO_ASSIGNEE: the demo customer's cases 1 (RESOLVED) and 2 (ASSIGNED) were written for the customer batches with no staff name. A case that is ASSIGNED or RESOLVED has an agent in the contract, so the mock says it was `sinta_ops`
 * (user 3, SUPPORT): ASUMSI, only so that the staff view of those two cases is consistent.
 */
export const DEMO_ASSIGNEE = deepFreeze({ userId: 3, username: 'sinta_ops' });

const at = (iso) => iso;
const msg = (messageId, body, createdAt) => ({ messageId, authorType: 'CUSTOMER', visibility: 'CUSTOMER', body, createdAt });
const open = (caseId, caseNumber, subject, category, openedAt, dueAt, messages, extra = {}) => ({
  caseId, caseNumber, subject, category, priority: 'NORMAL', status: 'OPEN', orderId: null, paperTransferId: null,
  openedAt: at(openedAt), firstResponseDueAt: at(dueAt), firstRespondedAt: null, resolvedAt: null, messages, ...extra,
});

export const QUEUE_SEEDS = deepFreeze({
  801: {
    username: 'nasabah_contoh_a',
    cases: [open(901, 'SUP-20261211-3ABCDE', 'Tidak bisa melihat portofolio setelah masuk', 'TECHNICAL', '2026-12-11T02:00:00Z', '2026-12-12T02:00:00Z', [msg(9001, 'Setelah masuk, halaman Portofolio kosong terus. Mohon dibantu.', '2026-12-11T02:00:00Z')])],
  },
  802: {
    username: 'nasabah_contoh_b',
    cases: [open(902, 'SUP-20261212-4FGHJK', 'Pertanyaan tentang urutan eksekusi order limit yang saya pasang kemarin sore pada saham simulasi BMDK dan hasilnya berbeda dari penjelasan di halaman bantuan', 'TRADING', '2026-12-12T05:30:00Z', '2026-12-13T05:30:00Z', [msg(9002, 'Halo,\nsaya memasang order limit beli kemarin sore.\n\nPenjelasan di halaman bantuan mengatakan order dengan harga lebih baik dieksekusi lebih dulu, tetapi order saya yang harganya lebih tinggi justru terisi belakangan. Apakah ada yang saya lewatkan? Berikut kronologi lengkap yang saya catat: pukul 14.01 saya memasang order pertama, pukul 14.03 order kedua, lalu pukul 14.10 saya melihat hasilnya. ' + 'Mohon penjelasan terperinci. '.repeat(6), '2026-12-12T05:30:00Z')])],
  },
  803: {
    username: 'nasabah_contoh_c',
    cases: [open(903, 'SUP-20261213-5LMNPQ', 'Permintaan pembetulan nama tampilan', 'ACCOUNT', '2026-12-13T01:10:00Z', '2026-12-14T01:10:00Z', [msg(9003, 'Nama tampilan saya salah ketik. Bisa diperbaiki?', '2026-12-13T01:10:00Z')], { priority: 'HIGH' })],
  },
});
