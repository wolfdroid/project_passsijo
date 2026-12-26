import { formatInstant } from '../../utils/dates.js';

/** The words of Staff Research (Batch 21f), in Indonesian. A code this file does not know is shown as the code in plain text, never as a guess, and never as something safe. */

export const DOCUMENT_STATUS_WORDS = Object.freeze({ DRAFT: 'Draf', APPROVED: 'Tayang (ada versi terbit)', WITHDRAWN: 'Ditarik' });
export const DOCUMENT_STATUS_TONES = Object.freeze({ DRAFT: 'menunggu', APPROVED: 'aktif', WITHDRAWN: 'netral' });
export const docStatusWord = (status) => DOCUMENT_STATUS_WORDS[status] ?? `Status tidak dikenal (${status})`;

export const VERSION_STATUS_WORDS = Object.freeze({ DRAFT: 'Draf', IN_REVIEW: 'Menunggu tinjauan', CHANGES_REQUESTED: 'Perlu perubahan', APPROVED: 'Disetujui, belum terbit', PUBLISHED: 'Terbit', SUPERSEDED: 'Digantikan', WITHDRAWN: 'Ditarik' });
export const VERSION_STATUS_TONES = Object.freeze({ DRAFT: 'menunggu', IN_REVIEW: 'menunggu', CHANGES_REQUESTED: 'turun', APPROVED: 'aktif', PUBLISHED: 'naik', SUPERSEDED: 'netral', WITHDRAWN: 'netral' });
export const versionStatusWord = (status) => VERSION_STATUS_WORDS[status] ?? `Status tidak dikenal (${status})`;

export const TYPE_WORDS = Object.freeze({ TRADING_IDEA: 'Ide trading', MARKET_BRIEF: 'Ringkasan pasar', COMPANY: 'Emiten', SECTOR: 'Sektor', DISCLOSURE: 'Keterbukaan informasi', EDUCATION: 'Edukasi' });
export const typeWord = (type) => TYPE_WORDS[type] ?? type;
export const ACCESS_WORDS = Object.freeze({
  PUBLIC: { label: 'Publik', about: 'Semua nasabah yang masuk dapat membacanya begitu ada versi terbit.' },
  ENTITLED: { label: 'Hanya yang diberi izin baca', about: 'Hanya nasabah yang Anda beri izin baca yang dapat membacanya.' },
  INTERNAL: { label: 'Internal (hanya staf)', about: 'Hanya staf yang dapat membacanya; nasabah tidak.' },
});
export const accessWord = (access) => ACCESS_WORDS[access]?.label ?? access;

export const FILE_STATUS_WORDS = Object.freeze({ PENDING: 'Menunggu pemindaian (belum dinyatakan aman)', CLEAN: 'Lolos pemindaian', BLOCKED: 'Diblokir (ancaman ditemukan)', FAILED: 'Pemindaian gagal' });
export const fileStatusWord = (status) => FILE_STATUS_WORDS[status] ?? `Status berkas tidak dikenal (${status}); dianggap belum aman`;
export const FILE_STATUS_HELP = Object.freeze({
  PENDING: 'Berkas belum dapat diajukan, disetujui, atau diterbitkan sampai pemindaian selesai. Muat ulang status secara manual; aplikasi tidak memeriksa sendiri.',
  CLEAN: 'Berkas dapat dipakai untuk versi.',
  BLOCKED: 'Berkas tidak dapat dipakai. Unggah PDF lain.',
  FAILED: 'Berkas tidak dapat dipakai. Unggah PDF lain.',
});

/** What a scan state MEANS and whether the file can be used: only CLEAN is "Ya". A pending file is "Belum", a blocked or failed one is "Tidak", and a state this app does not know counts as not safe. */
export const FILE_MEANING = Object.freeze({
  PENDING: 'Berkas belum dinyatakan aman. Pemindaian berjalan di server.',
  CLEAN: 'Berkas lolos pemindaian virus.',
  BLOCKED: 'Pemindaian menemukan ancaman. Berkas tidak boleh dipakai.',
  FAILED: 'Pemindaian tidak selesai, jadi berkas tidak dinyatakan aman.',
});
export const fileMeaning = (status) => FILE_MEANING[status] ?? 'Status berkas tidak dikenal; dianggap belum aman.';
export const fileUsableWord = (status) => (status === 'CLEAN' ? 'Ya' : status === 'PENDING' ? 'Belum' : 'Tidak');

export const ROLE_WORDS = Object.freeze({ LEAD: 'Penulis utama', CO_AUTHOR: 'Penulis pendamping', REVIEWER: 'Peninjau' });
export const AUTHOR_TYPE_WORDS = Object.freeze({ INTERNAL_ANALYST: 'Analis internal', EXTERNAL_ANALYST: 'Analis eksternal', EDITORIAL: 'Redaksi' });
export const EVENT_WORDS = Object.freeze({ DRAFT_CREATED: 'Draf dibuat', SUBMITTED: 'Diajukan untuk ditinjau', CHANGES_REQUESTED: 'Perubahan diminta', APPROVED: 'Disetujui', PUBLISHED: 'Diterbitkan', WITHDRAWN: 'Ditarik', SUPERSEDED: 'Digantikan versi baru' });

/** What each workflow step is called, what it does, and what its confirmation says. */
export const ACTION_WORDS = Object.freeze({
  submit: { label: 'Ajukan untuk ditinjau', confirm: 'Ya, ajukan', after: 'IN_REVIEW', consequences: ['Versi masuk tinjauan dan tidak dapat diubah selama ditinjau.', 'Anda tidak dapat menyetujuinya sendiri: publisher lain harus menyetujui atau meminta perubahan (aturan empat mata).'] },
  requestChanges: { label: 'Minta perubahan', confirm: 'Ya, minta perubahan', after: 'CHANGES_REQUESTED', reason: true, consequences: ['Versi kembali dapat diubah oleh penulisnya.', 'Alasan Anda tercatat di riwayat versi.'] },
  approve: { label: 'Setujui', confirm: 'Ya, setujui', after: 'APPROVED', schedule: true, consequences: ['Versi disetujui atas nama Anda dan siap diterbitkan.', 'Versi belum terlihat oleh nasabah sampai diterbitkan.'] },
  publish: { label: 'Terbitkan', confirm: 'Ya, terbitkan', after: 'PUBLISHED', consequences: ['Nasabah yang berhak langsung dapat membaca dan mengunduh versi ini.', 'Versi yang terbit sebelumnya menjadi "Digantikan" (tetap dapat dibaca).'] },
  withdraw: { label: 'Tarik dari terbitan', confirm: 'Ya, tarik', after: 'WITHDRAWN', reason: true, destructive: true, consequences: ['Versi tidak lagi dapat dibaca nasabah.', 'Bila tidak ada versi terbit lain, dokumen menjadi "Ditarik" dan hilang dari daftar nasabah.', 'Alasan Anda tercatat di riwayat versi.'] },
});
export const WHY_WORDS = Object.freeze({
  SECOND_PERSON: 'Anda yang mengajukan versi ini, jadi publisher lain yang harus menyetujuinya atau meminta perubahan (aturan empat mata). Server menolaknya bila dicoba.',
  FILE_NOT_CLEAN: 'PDF versi ini belum lolos pemindaian, jadi langkah ini ditolak server.',
  NOT_YET_DUE: 'Versi ini dijadwalkan terbit nanti; server menolak sebelum waktunya.',
});

export const durationOf = (grant) => (grant.validUntil === null ? `sejak ${formatInstant(grant.validFrom)}, tanpa batas akhir` : `${formatInstant(grant.validFrom)} sampai ${formatInstant(grant.validUntil)}`);
export const grantState = (grant) => (grant.revokedAt !== null ? 'Dicabut' : grant.active ? 'Aktif' : 'Belum atau tidak berlaku');

const ACCESS = {
  MFA_REQUIRED: 'Langkah verifikasi kode belum selesai untuk sesi ini. Masuk lagi untuk melanjutkan. Tidak ada yang diubah.',
  ROLE_REQUIRED: 'Peran Anda tidak mengizinkan tindakan ini: riset memerlukan peran Penerbit riset (peran Admin saja tidak cukup, atau peran Anda baru berubah). Tidak ada yang diubah.',
  STAFF_ONLY: 'Akun ini tidak dapat memakai alat staf. Tidak ada yang diubah.',
  SECOND_PERSON_REQUIRED: 'Server menolak: publisher lain harus meninjau versi yang Anda ajukan (aturan empat mata). Tidak ada yang diubah.',
};

/**
 * What a REFUSED write says to a person (status and code and only the numbers the contract names, never the server's text). `refreshHelps`: reading again explains it.
 * @param {unknown} error
 * @param {'upload' | 'document' | 'version' | 'workflow' | 'grant' | 'revoke' | 'author'} kind
 */
export function describeResearchRefusal(error, kind) {
  const code = error?.code;
  if (error?.status === 401) return { message: 'Sesi Anda berakhir. Masuk lagi untuk melanjutkan. Tidak ada yang diubah.' };
  if (error?.status === 403) return { message: ACCESS[code] ?? ACCESS.ROLE_REQUIRED };
  if (kind === 'upload') {
    if (error?.status === 413) return { message: 'Berkas terlalu besar menurut server. Tidak ada yang tersimpan. Pilih PDF yang lebih kecil.' };
    if (error?.status === 415) return { message: code === 'FILE_TYPE_MISMATCH' ? 'Isi berkas bukan PDF yang sebenarnya (tanda awalnya tidak cocok). Tidak ada yang tersimpan.' : 'Jenis berkas ditolak server: hanya PDF. Tidak ada yang tersimpan.' };
    if (error?.status === 429) return { message: 'Terlalu banyak unggahan dalam satu jam. Tidak ada yang tersimpan. Coba lagi nanti.' };
    if (error?.status === 503) return { message: code === 'UPLOADS_DISABLED' ? 'Unggahan dimatikan di server ini (belum ada pemindai berkas). Tidak ada yang tersimpan.' : 'Layanan unggahan sedang dijeda. Tidak ada yang tersimpan.' };
    if (error?.status === 400) return { message: code === 'EMPTY_FILE' ? 'Berkas kosong. Tidak ada yang tersimpan.' : 'Berkas tidak sampai utuh ke server. Tidak ada yang tersimpan. Unggah lagi bila Anda mau (itu unggahan baru).' };
  }
  if (error?.status === 400) {
    if (code === 'UNKNOWN_SYMBOL') return { message: 'Ada kode saham yang tidak dikenal server. Periksa kode sahamnya. Tidak ada yang diubah.' };
    if (code === 'INVALID_AUTHORS') return { message: 'Daftar penulis ditolak: tiap penulis sekali, tepat satu penulis utama, dan semuanya aktif. Tidak ada yang diubah.' };
    if (code === 'INVALID_IDEAS') return { message: 'Ide trading ditolak server. Tidak ada yang diubah.' };
    if (code === 'SCHEDULE_IN_PAST') return { message: 'Waktu terbit terjadwal sudah lewat menurut server. Pilih waktu di masa depan. Tidak ada yang diubah.' };
    if (code === 'INVALID_PERIOD') return { message: 'Periode izin baca ditolak: waktu berakhir harus setelah waktu mulai. Tidak ada yang diubah.' };
    if (code === 'INVALID_AUTHOR_USER') return { message: 'Akun yang ditautkan ke penulis harus akun staf. Tidak ada yang diubah.' };
    return { message: 'Server menolak isian ini. Periksa isiannya, lalu coba lagi. Tidak ada yang diubah.' };
  }
  if (error?.status === 404) {
    if (code === 'USER_NOT_FOUND') return { message: 'Tidak ada pengguna aktif dengan ID itu. Aplikasi tidak mencari pengguna; server yang menentukan. Tidak ada yang diubah.' };
    if (code === 'FILE_NOT_FOUND') return { message: 'Berkas itu tidak ditemukan atau bukan unggahan Anda. Unggah PDF lagi atau pakai berkas Anda sendiri. Tidak ada yang diubah.' };
    if (code === 'GRANT_NOT_FOUND') return { message: 'Izin baca itu tidak ditemukan. Tidak ada yang diubah.', refreshHelps: true };
    return { message: 'Dokumen atau versi tidak ditemukan. Tidak ada yang diubah.', refreshHelps: true };
  }
  if (error?.status === 409) {
    if (code === 'VERSION_IN_PROGRESS') return { message: 'Dokumen ini sudah punya versi yang masih disiapkan. Selesaikan itu dulu; tidak ada draf kedua yang dibuat. Muat ulang untuk melihat keadaan terbaru.', refreshHelps: true };
    if (code === 'FILE_ALREADY_USED') return { message: 'Berkas itu sudah dipakai versi lain. Unggah PDF baru. Tidak ada yang diubah.' };
    if (code === 'FILE_NOT_USABLE') return { message: 'Berkas itu diblokir, gagal dipindai, atau sudah dihapus, jadi tidak dapat dipakai. Unggah PDF lain. Tidak ada yang diubah.' };
    if (code === 'FILE_WRONG_PURPOSE') return { message: 'Berkas itu diunggah untuk keperluan lain. Unggah PDF riset. Tidak ada yang diubah.' };
    if (code === 'INVALID_WORKFLOW_STATE') return { message: 'Langkah ini tidak cocok dengan keadaan versi sekarang (mungkin publisher lain baru mengubahnya). Tidak ada yang diubah. Muat ulang untuk melihat keadaan terbaru.', refreshHelps: true };
    if (code === 'FILE_NOT_CLEAN') return { message: 'PDF versi ini belum lolos pemindaian, jadi langkah ini ditolak. Tidak ada yang diubah. Muat ulang status berkas.', refreshHelps: true };
    if (code === 'NOT_YET_DUE') return { message: 'Versi ini dijadwalkan terbit nanti; belum waktunya. Tidak ada yang diubah.', refreshHelps: true };
    if (code === 'NOT_ENTITLED_DOCUMENT') return { message: 'Izin baca hanya untuk dokumen yang diatur "Hanya yang diberi izin baca". Dokumen ini diatur lain. Tidak ada yang diubah.', refreshHelps: true };
    if (code === 'GRANT_EXISTS') return { message: 'Pengguna ini sudah punya izin baca yang berlaku atau akan berlaku untuk dokumen ini. Tidak ada yang diubah. Muat ulang daftar izin baca.', refreshHelps: true };
    if (code === 'GRANT_ALREADY_REVOKED') return { message: 'Izin baca ini sudah dicabut (mungkin oleh publisher lain). Tidak ada yang Anda ubah. Muat ulang untuk melihat keadaan terbaru.', refreshHelps: true };
    return { message: 'Keadaan sudah berubah sehingga permintaan ini ditolak. Tidak ada yang diubah. Muat ulang untuk melihat keadaan terbaru.', refreshHelps: true };
  }
  return { message: 'Server menolak permintaan ini. Tidak ada yang diubah.' };
}

/** The words of an outcome that could not be established (never worded as done, never as failed). */
export const UNCERTAIN_WORDS = Object.freeze({
  upload: 'Hasil unggahan belum pasti: jawaban server tidak diterima atau tidak dapat dibaca, jadi tidak diketahui apakah berkas tersimpan dan berapa ID-nya. Aplikasi tidak mengunggah ulang dan berkas pilihan Anda tetap ada. Mengunggah lagi adalah unggahan baru dan dapat meninggalkan berkas ganda. Server tidak punya daftar unggahan yang dapat dibaca aplikasi ini; bila Anda mengetahui ID berkasnya, tempel di kolom ID berkas.',
  document: 'Hasil pembuatan atau perubahan dokumen belum pasti: jawaban server tidak diterima atau tidak dapat dibaca. Aplikasi tidak mengirim ulang dan isian Anda tetap ada. Periksa daftar dokumen (hanya baca). Dokumen berjudul sama di sana adalah petunjuk, bukan bukti bahwa permintaan ini penyebabnya. Mengirim lagi dapat membuat dokumen ganda.',
  version: 'Hasil penyimpanan versi belum pasti: jawaban server tidak diterima atau tidak dapat dibaca. Aplikasi tidak mengirim ulang dan isian Anda tetap ada. Muat ulang dokumen (hanya baca). Draf yang tampak di sana adalah petunjuk, bukan bukti bahwa permintaan ini penyebabnya (publisher lain bisa saja membuatnya).',
  workflow: 'Hasil langkah alur kerja belum pasti: jawaban server tidak diterima atau tidak dapat dibaca. Aplikasi tidak mengirim ulang. Muat ulang dokumen (hanya baca). Status yang tampak sama di sana adalah petunjuk, bukan bukti bahwa Anda penyebabnya (publisher lain bisa saja mengambil langkah yang sama). Mengulang langkah adalah keputusan baru yang memerlukan konfirmasi baru.',
  grant: 'Hasil pemberian izin baca belum pasti: jawaban server tidak diterima atau tidak dapat dibaca. Aplikasi tidak mengirim ulang dan isian Anda tetap ada. Muat ulang daftar izin baca (hanya baca). Izin baca yang sudah ada di sana tidak membuktikan permintaan mana yang membuatnya.',
  revoke: 'Hasil pencabutan izin baca belum pasti: jawaban server tidak diterima atau tidak dapat dibaca. Aplikasi tidak mengirim ulang dan alasan Anda tetap ada. Muat ulang daftar izin baca (hanya baca). Izin baca yang tampak dicabut adalah petunjuk, bukan bukti bahwa permintaan ini penyebabnya.',
  author: 'Hasil penambahan penulis belum pasti: jawaban server tidak diterima atau tidak dapat dibaca. Aplikasi tidak mengirim ulang dan isian Anda tetap ada. Muat ulang daftar penulis (hanya baca). Penulis bernama sama di sana adalah petunjuk, bukan bukti. Mengirim lagi dapat membuat penulis ganda.',
});

export const SUCCESS_WORDS = Object.freeze({
  upload: 'Berkas diterima server dan menunggu pemindaian (dikonfirmasi server). Berkas belum dapat dipakai sampai statusnya "Lolos pemindaian".',
  document: 'Dokumen tersimpan (dikonfirmasi server).',
  version: 'Versi tersimpan (dikonfirmasi server).',
  workflow: 'Langkah alur kerja tercatat (dikonfirmasi server).',
  grant: 'Izin baca tercatat (dikonfirmasi server).',
  revoke: 'Izin baca dicabut (dikonfirmasi server). Berlaku seketika.',
  author: 'Penulis ditambahkan (dikonfirmasi server).',
});

/** What a failed read of the scan state or a failed download says. */
export function describeDownloadError(error) {
  if (error?.status === 401) return { text: 'Sesi Anda berakhir. Masuk lagi untuk mengunduh.' };
  if (error?.status === 403) return { text: 'Peran Anda tidak mengizinkan mengunduh berkas ini.' };
  if (error?.status === 404) return { text: 'Versi tidak ditemukan.', reload: true };
  if (error?.status === 409) return { text: 'Berkas belum dapat diunduh (belum lolos pemindaian atau tidak ada).', reload: true };
  if (error?.status === 503) return { text: 'Berkas tersimpan tidak tersedia di server saat ini.' };
  if (error?.code === 'INVALID_RESPONSE') return { text: 'Berkas yang diterima tidak sesuai (bukan PDF, atau sidik jarinya tidak cocok) dan tidak disimpan.' };
  return { text: 'Berkas tidak dapat diunduh. Coba lagi sebentar lagi.' };
}

export const EMPTY_DOCUMENT_DRAFT = Object.freeze({ title: '', publisher: '', accessClass: null, licenseReference: '', documentType: null, canonicalUrl: '', symbols: '' });
export const EMPTY_VERSION_DRAFT = Object.freeze({ fileId: '', reportingPeriod: '', authors: [] });
export const EMPTY_GRANT_DRAFT = Object.freeze({ userId: '', validFrom: '', validUntil: '' });
export const EMPTY_AUTHOR_DRAFT = Object.freeze({ displayName: '', authorType: null, organization: '', credentialReference: '' });

/** The draft of the document form from a document the server sent. */
export const draftOfDocument = (document) => ({ title: document.title, publisher: document.publisher, accessClass: document.accessClass, licenseReference: document.licenseReference, documentType: document.documentType, canonicalUrl: document.canonicalUrl ?? '', symbols: document.symbols.join(', ') });
/** Which fields of the form differ from the document (what a PATCH sends). */
export function changedFields(draft, document) {
  const was = draftOfDocument(document);
  return Object.keys(was).filter((key) => String(draft[key] ?? '').trim() !== String(was[key] ?? '').trim());
}
/** The draft of the version form from a version the server sent. */
export const draftOfVersion = (version) => ({ fileId: version.file ? String(version.file.fileId) : '', reportingPeriod: version.reportingPeriod ?? '', authors: version.authors.map((author) => ({ authorId: author.authorId, role: author.role, conflictDisclosure: author.conflictDisclosure })) });

/** A short text that changes when what the publisher looked at changes (the statuses, the file states, the events and the grants): a confirmation opened on another stamp can not send. */
export const documentStamp = (document) => JSON.stringify([document.documentId, document.status, document.accessClass, document.versions.map((version) => [version.versionNo, version.status, version.file?.fileId ?? null, version.file?.status ?? null, version.events.length])]);

/** The tabs of a document page, in order. The key is what the address carries (`?tab=versi`); anything else is the first tab. */
export const DOCUMENT_TABS = Object.freeze([
  { key: 'ringkasan', label: 'Ringkasan' },
  { key: 'versi', label: 'Versi' },
  { key: 'akses', label: 'Akses baca' },
  { key: 'riwayat', label: 'Riwayat' },
]);
export const tabKeyOf = (value) => (DOCUMENT_TABS.some((tab) => tab.key === value) ? value : DOCUMENT_TABS[0].key);

export const STAGE_STATE_WORDS = Object.freeze({ done: 'Selesai', now: 'Sekarang', next: 'Belum', wait: 'Menunggu', blocked: 'Bermasalah' });

/** Every workflow event of every version of a document, newest first (the server's own events; the document's creation is not an event the contract carries). */
export function historyOf(document) {
  return document.versions
    .flatMap((version) => version.events.map((event, index) => ({ ...event, versionNo: version.versionNo, order: index })))
    .sort((a, b) => (Date.parse(b.occurredAt) - Date.parse(a.occurredAt)) || (b.versionNo - a.versionNo) || (b.order - a.order));
}

/**
 * Where ONE version stands on its way to the customers, in plain words, drawn only from what the server sent (the state, the file, who submitted it, the schedule) and from the same rule the buttons use (`workflowStepsFor`).
 * It is a guide, never a decision: a stage shown as "Belum" does not mean it will happen, and nothing here sends anything. Submitting is not approving, and approving is not publishing.
 * @param {object} version
 * @param {{ userId?: number } | null} user
 * @param {{ steps: { action: string, available: boolean, why: string | null }[], submitter?: string | null }} extra
 * @returns {{ stages: { key: string, label: string, state: string }[], now: string, next: string, who: string, needs: string, after: string } | null}
 */
export function stageGuideOf(version, user, { steps, submitter = null }) {
  const stage = (key, label, state) => ({ key, label, state });
  const file = version.file;
  const fileState = version.fileIsClean ? 'done' : !file ? 'next' : file.status === 'PENDING' ? 'wait' : 'blocked';
  const needsFile = version.fileIsClean ? 'Berkas lolos pemindaian (sudah terpenuhi).' : !file ? 'Satu berkas PDF yang lolos pemindaian (belum ada).' : `Berkas harus lolos pemindaian. Sekarang: ${fileStatusWord(file.status)}.`;
  const me = typeof user?.userId === 'number' ? user.userId : null;
  const mine = version.submittedByUserId !== null && version.submittedByUserId === me;
  switch (version.status) {
    case 'DRAFT':
    case 'CHANGES_REQUESTED':
      return {
        stages: [stage('draft', 'Draf', 'now'), stage('file', 'Pemeriksaan berkas', fileState), stage('review', 'Peninjauan', 'next'), stage('approval', 'Persetujuan', 'next'), stage('published', 'Terbit', 'next')],
        now: version.status === 'DRAFT' ? `Versi ${version.versionNo} masih draf.` : `Versi ${version.versionNo} dikembalikan untuk diubah.`,
        next: version.fileIsClean ? 'Ajukan versi ini untuk ditinjau.' : 'Tunggu berkas lolos pemindaian, lalu ajukan untuk ditinjau.',
        who: 'Penerbit riset yang menyiapkan versi ini.',
        needs: needsFile,
        after: 'Versi masuk tinjauan dan tidak dapat diubah selama ditinjau. Anda tidak dapat menyetujuinya sendiri.',
      };
    case 'IN_REVIEW':
      return {
        stages: [stage('draft', 'Draf', 'done'), stage('file', 'Pemeriksaan berkas', version.fileIsClean ? 'done' : fileState), stage('review', 'Peninjauan', 'now'), stage('approval', 'Persetujuan', 'next'), stage('published', 'Terbit', 'next')],
        now: `Versi ${version.versionNo} menunggu tinjauan${submitter ? `. Diajukan oleh ${submitter}` : ''}.`,
        next: 'Setujui versi ini, atau minta perubahan.',
        who: mine ? 'Anda yang mengajukan versi ini, jadi publisher lain yang harus menanggapinya (aturan empat mata).' : 'Anda dapat menanggapi karena bukan yang mengajukan.',
        needs: needsFile,
        after: 'Disetujui berarti siap terbit; belum terlihat nasabah. Menerbitkan adalah langkah terpisah.',
      };
    case 'APPROVED': {
      const due = steps.find((step) => step.action === 'publish')?.why === 'NOT_YET_DUE';
      return {
        stages: [stage('draft', 'Draf', 'done'), stage('file', 'Pemeriksaan berkas', 'done'), stage('review', 'Peninjauan', 'done'), stage('approval', 'Persetujuan', 'done'), stage('published', 'Terbit', 'now')],
        now: `Versi ${version.versionNo} disetujui, belum terbit.`,
        next: due ? 'Menunggu waktu terbit terjadwal; tombol Terbitkan aktif setelah waktunya.' : 'Terbitkan versi ini bila sudah waktunya.',
        who: 'Penerbit riset menekan Terbitkan. Aplikasi tidak menerbitkan sendiri.',
        needs: needsFile,
        after: 'Nasabah yang berhak dapat membaca dan mengunduh versi ini.',
      };
    }
    case 'PUBLISHED':
      return {
        stages: [stage('draft', 'Draf', 'done'), stage('file', 'Pemeriksaan berkas', 'done'), stage('review', 'Peninjauan', 'done'), stage('approval', 'Persetujuan', 'done'), stage('published', 'Terbit', 'done')],
        now: `Versi ${version.versionNo} sudah terbit.`,
        next: 'Tidak ada langkah berikutnya, kecuali menarik versi ini dari terbitan.',
        who: 'Penerbit riset.',
        needs: 'Alasan penarikan (wajib).',
        after: 'Versi tidak lagi dapat dibaca nasabah.',
      };
    default:
      return null;
  }
}
